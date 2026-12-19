'use strict';

// Run with node --test test/web/analyzer.test.js (Node 20+).
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const Slurm = require('../../web/analyzer');
const sample = readFileSync('examples/sample.log');
const parse = text => Slurm.readFile(new Blob([text]));
const allocation = '[2024-02-29T12:00:00.000] sched: Allocate JobId=123456 Partition=gpu-epyc';
const completion = '[2024-02-29T12:01:00.000] _job_complete: JobId=123456 done';

test('all six reports match the example', async () => {
  const data = await parse(sample);
  const r = Slurm.report(data);
  assert.equal(data.lines, 11);
  assert.equal(data.recognized, 11);
  assert.deepEqual([r.created, r.ended, r.matched, r.duration], [3, 2, 2, 6000]);
  assert.deepEqual(r.jobs.map(job => job.runtime), [2250, 3750, null]);
  assert.deepEqual(Object.fromEntries(r.errors), {'sample-user': 1, '(unattributed)': 1});
  assert.deepEqual(Object.fromEntries(r.partitions), {v100s: 2, research: 1});
  assert.deepEqual(Object.fromEntries(r.kills), {42: 1});
  assert.deepEqual(r.priorities, {count: 3, sum: 80001n, min: 0n, max: 70001n, buckets: [2, 0, 0, 0, 0, 0, 0, 1]});
});

test('single-day filters include both boundaries, preserve pairs and do not accumulate', async () => {
  const data = await parse(sample);
  const a = Slurm.report(data, data.first, data.first);
  const b = Slurm.report(data, data.last, data.last);
  assert.deepEqual([a.created, a.ended, a.matched, a.jobs.length], [1, 0, 0, 1]);
  assert.deepEqual([b.created, b.ended, b.matched, b.jobs.length, b.duration], [2, 2, 2, 3, 6000]);
  assert.deepEqual(b.partitions, new Map([['v100s', 1], ['research', 1]]));
  // Job 123456 was submitted the day before allocation.
  assert.deepEqual([a.priorities.count, b.priorities.count], [2, 1]);
  assert.equal(a.errors.size, 0);
  assert.equal(Slurm.timeline(b).length, 24);
  assert.deepEqual(a, Slurm.report(data, data.first, data.first));
  assert.equal(Slurm.timeline(Slurm.report(data)).length, 2);
});

test('matches the complete ID once and reuses it after each valid completion', async () => {
  const data = await parse([
    allocation, allocation, completion.replace('12:01', '11:53'), completion.replace('123456', '23456'),
    completion.replace('done', 'WEXITSTATUS 0'), completion, completion, allocation, completion
  ].join('\r\n'));
  const r = Slurm.report(data);
  assert.deepEqual([r.created, r.ended, r.matched, r.duration], [3, 5, 2, 120000]);
  assert.equal(r.jobs.length, 6);
  assert.equal(r.partitions.get('epyc'), 3);
});

test('duration truncation happens after subtracting nanosecond timestamps', async () => {
  const data = await parse(allocation.replace('.000', '.000900001') + '\n' +
    completion.replace('.000', '.000899999'));
  assert.equal(Slurm.report(data).duration, 59_999);
});

test('malformed dates are excluded from times but undated categories count in full range', async () => {
  const data = await parse([allocation.replace('02-29', '02-30'), completion,
    'error: sched: Allocate JobId=6 Partition=wrong', 'REQUEST_KILL_JOB JobId=9 uid 2',
    '[2024-03-02T12:00:00] error: unavailable'].join('\n'));
  const r = Slurm.report(data);
  assert.equal(r.created, 0);
  assert.equal(r.partitions.size, 1);
  assert.equal(r.kills.get('2'), 1);
  assert.equal(data.undated, 3);
  assert.equal(r.errors.get('(unattributed)'), 2);
  const day = Slurm.report(data, data.first, data.first);
  assert.equal(day.errors.size + day.partitions.size + day.kills.size, 0);
  assert.equal(Slurm.timeline(r)[1].created, 0);
});

test('priority thresholds, zero, overflows and values past the safe integer limit', async () => {
  const values = ['0', '7', '10000', '10001', '20000', '20001', '30001', '40001', '50001',
    '60001', '70000', '70001', '9223372036854775807', '9223372036854775808', 'bad'];
  const data = await parse(values.map(value => '_slurm_rpc_submit_batch_job: JobId=88 InitPrio=' + value).join('\n'));
  const p = Slurm.report(data).priorities;
  assert.equal(p.count, 13);
  assert.equal(p.max, 9223372036854775807n);
  assert.deepEqual(p.buckets, [3, 2, 1, 1, 1, 1, 2, 2]);
  assert.equal(data.first, null);
  assert.deepEqual(Slurm.timeline(Slurm.report(data)), []);
});

test('UTF-8 characters and CRLF spanning chunks are decoded once', async () => {
  const size = 256 * 1024;
  const a = 'x'.repeat(size - 1) + '\r\n';
  const b = 'x'.repeat(size - 1 - Buffer.byteLength(" error: user='") - 1) + " error: user='λ'";
  const data = await parse(a + b + '\r' + allocation + '\n' + completion);
  assert.equal(data.lines, 4);
  assert.equal(Slurm.report(data).errors.get('λ'), 1);
  assert.equal(data.jobs[0].runtime, 60_000);
});

test('empty, unsupported, binary and invalid UTF-8 inputs give distinct errors', async () => {
  await assert.rejects(parse(''), /empty/);
  await assert.rejects(parse('not a controller record'), /No supported/);
  await assert.rejects(parse('text\0file'), /plain-text/);
  await assert.rejects(parse(new Uint8Array([255, 254, 128])), /UTF-8/);
});

test('file import can be cancelled between chunks', async () => {
  const task = new AbortController();
  const file = new Blob([(allocation + '\n').repeat(9000)]);
  await assert.rejects(Slurm.readFile(file, task.signal, progress => {
    assert.ok(progress > 0 && progress < 1);
    task.abort();
  }), {name: 'AbortError'});
});

test('the demo charts and category totals reconcile', () => {
  const r = Slurm.report(Slurm.demo());
  const points = Slurm.timeline(r);
  assert.ok(r.created > 10000);
  for (const key of ['created', 'ended', 'matched', 'duration']) {
    assert.equal(points.reduce((sum, p) => sum + p[key], 0), r[key]);
  }
  assert.equal([...r.partitions.values()].reduce((a, b) => a + b), r.created);
  assert.equal(r.priorities.count, r.created);
});

test('bounded chart buckets cover every date in large ranges exactly once', async () => {
  const r = Slurm.report(await parse([allocation, completion.replace('2024-', '2028-')].join('\n')));
  const points = Slurm.timeline(r);
  assert.ok(points.length <= 45);
  assert.equal(points[0].created, 1);
  assert.equal(points.at(-1).ended, 1);
  assert.equal(points.at(-1).stop, r.last + Slurm.DAY);
  assert.ok(points.slice(1).every((p, i) => p.start === points[i].stop));
});

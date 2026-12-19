'use strict';

// Run after compiling the Java sources to out/classes. Only synthetic data is used.
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {readFileSync, writeFileSync, mkdtempSync} = require('node:fs');
const {join, delimiter} = require('node:path');
const Slurm = require('../../web/analyzer');
const folder = mkdtempSync('out/dashboard-tests-');
const java = process.argv[2] || 'java';
const cp = ['out/classes', 'jfreechart-1.0.19.jar', 'jcommon-1.0.23.jar'].join(delimiter);
const invoke = (...args) => spawnSync(java, ['-Djava.awt.headless=true', '-cp', cp, 'assignmentfop.Main', ...args],
  {encoding: 'utf8', windowsHide: true});

function build(name, input) {
  const output = join(folder, name + '.html');
  const result = invoke('--html', output, ...input);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  const document = readFileSync(output, 'utf8');
  const script = document.match(/<script>([\s\S]*?)<\/script>/)[1];
  const digest = createHash('sha256').update(script).digest('base64');
  assert.ok(document.includes("script-src 'sha256-" + digest + "'"));
  assert.doesNotMatch(document, /<script src=|<link rel="stylesheet"/);
  assert.ok(document.includes('data:font/woff2;base64,'));
  return document;
}

async function compare(name, input) {
  const document = build(name, [input]);
  const payload = document.match(/<script type="application\/json" id="snapshot">([\s\S]*?)<\/script>/)[1];
  const javaData = Slurm.fromSnapshot(JSON.parse(payload));
  const localData = await Slurm.readFile(new Blob([readFileSync(input)]));
  assert.deepEqual(javaData, localData);
  assert.deepEqual(Slurm.report(javaData), Slurm.report(localData));
  return document;
}

test('the packaged example and the Java snapshot contain identical parsed rows', async () => {
  await compare('sample', 'examples/sample.log');
});

test('job matching, undated records, unusual labels and nanoseconds agree with Java', async () => {
  const input = join(folder, 'synthetic.log');
  const records = [
    "[2024-02-29T01:20:00] error: detail-to-omit user='</script><em>demo</em>'",
    "[2024-02-29T01:21:00] error: user='unit\\test\"&α'",
    '[2024-02-29T01:21:00] sched: Allocate JobId=514 Partition=cpu-epyc',
    '[2024-02-29T01:21:01] sched: Allocate JobId=514 Partition=gpu-epyc',
    '[2024-02-29T01:20:00] _job_complete: JobId=514 done',
    '[2024-02-29T01:22:00] _job_complete: JobId=514 done',
    '[2024-02-29T01:23:00] _job_complete: JobId=514 done',
    '[2024-02-29T01:24:00.999999999] sched: Allocate JobId=514 Partition=gpu-v100s',
    '[2024-03-01T01:25:00.111111111] _job_complete: JobId=514 done',
    'REQUEST_KILL_JOB JobId=514 uid 2',
    '_slurm_rpc_submit_batch_job: JobId=514 InitPrio=9223372036854775807',
    '[2024-02-30T11:00:00] sched: Allocate JobId=9 Partition=test',
    'unrecognized line'
  ];
  writeFileSync(input, records.join('\r\n'));
  const html = await compare('edge-cases', input);
  assert.doesNotMatch(html, /detail-to-omit|<em>demo<\/em>|unrecognized line/);
});

test('large synthetic log agrees across browser and Java', async () => {
  const input = join(folder, 'many.log');
  const lines = [];
  for (let i = 0; i < 15000; i++) {
    const time = Date.UTC(2026, 0, 1) + i * 400000;
    const stamp = t => '[' + new Date(t).toISOString().slice(0, -1) + '] ';
    lines.push(stamp(time) + `_slurm_rpc_submit_batch_job: JobId=${i} InitPrio=${i * 6}`);
    lines.push(stamp(time + 50) + `sched: Allocate JobId=${i} Partition=gpu-${i % 4}`);
    if (i % 5 !== 0) lines.push(stamp(time + 12345) + `_job_complete: JobId=${i} done`);
    if (i % 6 === 0) lines.push(stamp(time + 23456) + `REQUEST_KILL_JOB JobId=${i} uid ${1000 + i % 17}`);
    if (i % 10 === 0) lines.push(stamp(time + 23457) + `error: user='sample-${i % 13}'`);
  }
  assert.equal(lines.length, 46000);
  writeFileSync(input, lines.join('\n') + '\n');
  await compare('many', input);
});

test('demo contains no input snapshot and never overwrites an existing file', () => {
  const html = build('demo', []);
  assert.doesNotMatch(html, /<script type="application\/json" id="snapshot">/);
  const out = join(folder, 'demo.html');
  assert.equal(invoke('--html', out, 'examples/sample.log').status, 1);
  assert.equal(readFileSync(out, 'utf8'), html);
  assert.equal(invoke('--html', join(folder, 'test.txt')).status, 1);
  assert.equal(invoke('--html').status, 2);
});

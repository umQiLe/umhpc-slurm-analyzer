'use strict';

// Browser equivalent of LogAnalysis.java. The CLI parity test checks the two implementations.
const Slurm = (() => {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const stamp = /(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?/;
  const event = new RegExp(stamp.source + /\]?\s+(sched:\s+Allocate|_job_complete:)\s+JobId=(\d+)(?=\s|$)(?:\s+(done)\b)?/.source);
  const groups = new Map([
    ['cpu-v100s', 'v100s'], ['gpu-v100s', 'v100s'], ['cpu-epyc', 'epyc'], ['gpu-epyc', 'epyc'],
    ['gpu-k10', 'k10'], ['gpu-titan', 'titan'], ['cpu-opteron', 'opteron'], ['gpu-k40c', 'k40c']
  ]);
  const ranges = ['0 – 10,000', '10,001 – 20,000', '20,001 – 30,000', '30,001 – 40,000',
    '40,001 – 50,000', '50,001 – 60,000', '60,001 – 70,000', 'Above 70,000'];

  // Use UTC arithmetic to preserve the wall clock in logs without a time zone.
  function timestamp(match) {
    if (!match) return null;
    const date = new Date(match[1] + 'Z');
    if (!Number.isFinite(+date) || !date.toISOString().startsWith(match[1])) return null;
    return +date + Number((match[2] || '').padEnd(3, '0').slice(0, 3));
  }

  function day(ms) {
    return Math.floor(ms / DAY) * DAY;
  }

  function addDate(data, time) {
    if (time === null) return;
    const date = day(time);
    if (data.first === null || date < data.first) data.first = date;
    if (data.last === null || date > data.last) data.last = date;
  }

  // A Java --html report contains normalized records, never executable log text.
  function fromSnapshot(snapshot) {
    const {lines, recognized, undated, jobs, attributes} = snapshot;
    const data = {lines, recognized, undated, first: null, last: null,
      jobs: [], partitions: [], errors: [], kills: [], priorities: []};
    for (const [id, partition, start, end, runtime] of jobs) {
      data.jobs.push({id, partition, start, end, runtime});
      addDate(data, start);
      addDate(data, end);
    }
    for (const [group, time, value] of attributes) {
      data[group].push([time, group === 'priorities' ? BigInt(value) : value]);
      addDate(data, time);
    }
    return data;
  }

  function parser() {
    const data = {jobs: [], partitions: [], errors: [], kills: [], priorities: [],
      first: null, last: null, lines: 0, recognized: 0, undated: 0};
    const running = new Map();

    function jobEvent(match, time, partition) {
      const id = match[4];
      const nanos = Number((match[2] || '').slice(3).padEnd(6, '0'));
      if (match[3].startsWith('sched:')) {
        const row = {id, start: time, end: null, partition, runtime: null};
        data.jobs.push(row);
        if (!running.has(id)) running.set(id, {row, nanos});
      } else {
        const open = running.get(id);
        // Java Duration.toMillis truncates after subtraction, including sub-ms input.
        const duration = open ? time - open.row.start - Number(nanos < open.nanos) : -1;
        if (duration >= 0) {
          open.row.end = time;
          open.row.runtime = duration;
          running.delete(id);
        } else {
          data.jobs.push({id, start: null, end: time, partition: null, runtime: null});
        }
      }
    }

    function accept(line) {
      data.lines++;
      const error = line.includes('error:');
      const job = !error && event.exec(line);
      const time = timestamp(job || stamp.exec(line));
      let recognized = false;
      if (error) {
        data.errors.push([time, /\buser='([^']+)'/.exec(line)?.[1] ?? '(unattributed)']);
        recognized = true;
      } else {
        const name = line.includes('sched') && /\bPartition=([^\s,]+)/.exec(line)?.[1];
        const partition = name ? groups.get(name) || name : null;
        if (partition) {
          data.partitions.push([time, partition]);
          recognized = true;
        }
        const kill = /\bREQUEST_KILL_JOB\s+JobId=\d+\s+uid\s+(\d+)\b/.exec(line);
        if (kill) {
          data.kills.push([time, kill[1]]);
          recognized = true;
        }
        const priority = /_slurm_rpc_submit_batch_job:\s+JobId=\d+\s+InitPrio=(\d+)\b/.exec(line);
        if (priority) {
          const digits = priority[1].replace(/^0+/, '') || '0';
          if (digits.length <= 19 && BigInt(digits) <= 9223372036854775807n) {
            data.priorities.push([time, BigInt(digits)]);
            recognized = true;
          }
        }
        if (job && time !== null && (job[3].startsWith('sched:') || job[5])) {
          jobEvent(job, time, partition);
          recognized = true;
        }
      }
      if (!recognized) return;
      data.recognized++;
      if (time === null) data.undated++;
      else addDate(data, time);
    }

    return {accept, data};
  }

  // Yield between chunks so imports are cancellable, even when opened via file://.
  async function readFile(file, signal, onProgress = () => {}) {
    const reader = parser();
    const decoder = new TextDecoder('utf-8', {fatal: true});
    const chunk = 256 * 1024;
    let tail = '';
    for (let offset = 0; offset < file.size; offset += chunk) {
      const end = Math.min(offset + chunk, file.size);
      const bytes = await file.slice(offset, end).arrayBuffer();
      signal?.throwIfAborted();
      let text;
      try {
        text = tail + decoder.decode(bytes, {stream: end !== file.size});
      } catch {
        throw new Error('Choose a UTF-8 text log. This file uses a different encoding.');
      }
      if (text.includes('\0')) throw new Error('Choose a plain-text Slurm log.');
      const lines = text.split(/\r\n|\n|\r(?!$)/);
      tail = lines.pop();
      if (tail.length > 4 * 1024 * 1024) throw new Error('One line exceeds 4 MB. Check the log format.');
      for (const line of lines) reader.accept(line);
      onProgress(end / file.size);
    }
    if (tail) reader.accept(tail.replace(/\r$/, ''));
    if (!reader.data.recognized) {
      throw new Error(file.size ? 'No supported Slurm records found. Choose a controller log.' : 'This file is empty.');
    }
    return reader.data;
  }

  function report(data, first = data.first, last = data.last) {
    const all = first === data.first && last === data.last;
    const within = time => time === null ? all : time >= first && time < last + DAY;
    const priorities = {count: 0, sum: 0n, min: null, max: null, buckets: ranges.map(() => 0)};
    const result = {first, last, all, created: 0, ended: 0, matched: 0, duration: 0, jobs: [],
      errors: new Map(), kills: new Map(), partitions: new Map(), priorities, activity: new Map()};
    const interval = first === last ? HOUR : DAY;
    function record(time, field, duration = null) {
      const start = Math.floor(time / interval) * interval;
      if (!result.activity.has(start)) result.activity.set(start, {created: 0, ended: 0, errors: 0, matched: 0, duration: 0});
      const point = result.activity.get(start);
      point[field]++;
      if (duration !== null) {
        point.matched++;
        point.duration += duration;
      }
    }
    for (const job of data.jobs) {
      const start = job.start !== null && within(job.start);
      const end = job.end !== null && within(job.end);
      if (start || end) result.jobs.push(job);
      if (start) {
        result.created++;
        record(job.start, 'created');
      }
      if (end) {
        result.ended++;
        record(job.end, 'ended', job.runtime);
        if (job.runtime !== null) {
          result.matched++;
          result.duration += job.runtime;
        }
      }
    }
    for (const key of ['errors', 'partitions', 'kills']) {
      for (const [time, label] of data[key]) {
        if (!within(time)) continue;
        result[key].set(label, (result[key].get(label) || 0) + 1);
        if (key === 'errors' && time !== null) record(time, 'errors');
      }
    }
    for (const [time, value] of data.priorities) {
      if (!within(time)) continue;
      priorities.count++;
      priorities.sum += value;
      if (priorities.min === null || priorities.min > value) priorities.min = value;
      if (priorities.max === null || priorities.max < value) priorities.max = value;
      priorities.buckets[value > 70000n ? 7 : Number((value - 1n) / 10000n)]++;
    }
    return result;
  }

  function timeline(result, limit = 45) {
    const {first, last, activity} = result;
    if (first === null) return [];
    const span = (last - first) / DAY + 1;
    const width = span === 1 ? HOUR : Math.ceil(span / limit) * DAY;
    const points = [];
    for (let start = first; start < last + DAY; start += width) {
      points.push({start, stop: Math.min(last + DAY, start + width), created: 0, ended: 0, errors: 0, duration: 0, matched: 0});
    }
    for (const [time, sample] of activity) {
      const point = points[Math.floor((time - first) / width)];
      for (const field of Object.keys(sample)) point[field] += sample[field];
    }
    return points;
  }

  // Deterministic example records travel through the same parser as a selected log.
  function demo() {
    let seed = 1234;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const reader = parser();
    let id = 47000;
    const loads = [548, 826, 694, 925, 843, 1220, 990, 693, 905, 801, 1126, 1363, 1082, 1168, 1350];
    const parts = ['gpu-v100s', 'cpu-epyc', 'cpu-opteron', 'gpu-titan', 'gpu-k40c', 'gpu-k10'];
    const users = ['atlas', 'orion', 'nova', 'sirius', 'luna', 'phoenix', 'lyra', 'pulsar'];
    const entries = [];
    const first = Date.UTC(2026, 5, 1);
    const stop = first + loads.length * DAY;
    const emit = (time, text) => entries.push([time, text]);
    loads.forEach((count, d) => {
      for (let i = 0; i < count; i++) {
        id++;
        const fraction = (i + random()) / count;
        const start = first + d * DAY + Math.floor((fraction + .075 * Math.sin(2 * Math.PI * fraction)) * DAY);
        const end = start + Math.floor((0.08 + random() ** 2 * (3 + 4 * random() + 2 * Math.sin(d * 2))) * HOUR);
        const pick = random();
        const part = parts[[0.36, 0.61, 0.77, 0.88, 0.96, 1].findIndex(w => pick < w)];
        const priority = Math.floor(85000 * (random() + random() + random()) / 3);
        emit(Math.max(first, start - 1000), `_slurm_rpc_submit_batch_job: JobId=${id} InitPrio=${priority}`);
        emit(start, `sched: Allocate JobId=${id} Partition=${part}`);
        if (end < stop && random() > 0.19 + 0.08 * Math.sin(d * 1.75)) emit(end, `_job_complete: JobId=${id} done`);
        if (random() < 0.008) emit(start, `REQUEST_KILL_JOB JobId=${id} uid ${1001 + Math.floor(random() ** 2 * 14)}`);
        if (random() < 0.014) emit(start, random() < 0.1 ? 'error: node unavailable' :
          `error: invalid account for user='${users[Math.floor(random() ** 2 * users.length)]}'`);
      }
    });
    entries.sort((a, b) => a[0] - b[0]);
    for (const [time, text] of entries) reader.accept(`[${new Date(time).toISOString().slice(0, -1)}] ${text}`);
    return reader.data;
  }

  return {DAY, HOUR, day, ranges, parser, readFile, fromSnapshot, report, timeline, demo};
})();

if (typeof module !== 'undefined') module.exports = Slurm;

'use strict';

const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);
const pages = {overview: 'Overview', jobs: 'Jobs', partitions: 'Partitions', priorities: 'Priorities', errors: 'Errors', kills: 'Kill requests'};
const labels = {partitions: 'Partition', errors: 'User', kills: 'User ID', priorities: 'Initial priority'};
const statuses = {complete: 'Completed', start: 'Start only', end: 'End only'};
const pageSize = 12;
const chartSettings = {type: 'line', created: true, ended: true};
let data, report, source, page, table, observer, importTask, toastTimer;
let palette = new Map();

function duration(ms, short = false) {
  if (ms === null) return '—';
  const d = Math.floor(ms / Slurm.DAY);
  const h = Math.floor(ms / Slurm.HOUR) % 24;
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  if (short) {
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${s}s`;
    if (ms < 1000) return ms + 'ms';
    return (ms / 1000).toFixed(2).replace(/\.?0+$/, '') + 's';
  }
  return (d ? d + 'd ' : '') + [h, m, s].map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0');
}

const average = r => r.matched ? Math.floor(r.duration / r.matched) : null;
const mean = p => p.count ? (Number(p.sum) / p.count).toFixed(2) : null;
const iso = time => new Date(time).toISOString().slice(0, -1);
const dayString = time => iso(time).slice(0, 10);
const moment = time => time === null ? '—' : iso(time).replace('T', ' ');
const status = job => job.start === null ? 'end' : job.end === null ? 'start' : 'complete';
const fileLabel = () => source ? source.name : 'cluster-demo.log';

function notify(text) {
  clearTimeout(toastTimer);
  $('#message').textContent = text;
  toastTimer = setTimeout(() => { $('#message').textContent = ''; }, 3500);
}

function dialog(title, content) {
  $('#dialog-title').textContent = title;
  $('#dialog-body').innerHTML = content;
  if (!$('#modal').open) $('#modal').showModal();
  $('#modal').scrollTop = 0;
}

function details(rows) {
  return `<dl class="detail">${rows.map(([key, value]) =>
    `<div><dt>${key}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl>`;
}

function info() {
  const entries = [['Source', fileLabel()], ['Data', source?.snapshot ? 'Java report' : source ? 'Local file' : 'Synthetic demo'],
    ['Period', dateRange(data.first, data.last)], ['Lines read', fmt(data.lines)],
    ['Recognized lines', fmt(data.recognized)], ['Without a valid date', fmt(data.undated)]];
  dialog('Log information', details(entries) + `<p>${source?.snapshot ?
    'This HTML file includes parsed records and identifiers. Keep it private. Reload to restore the original report.' :
    source ? 'Your file stays in this browser tab. Reload the page to clear the report.' :
    'Explore these generated records, or drop a UTF-8 Slurm controller log anywhere on the dashboard.'}</p>
    <div class="dialog-actions">${source ? '<button class="btn" id="demo">Return to demo</button>' : ''}
    <button class="btn primary" id="choose">${icon('upload')}Open log</button></div>`);
  $('#choose').onclick = () => { $('#modal').close(); $('#file').click(); };
  if (source) $('#demo').onclick = () => {
    $('#modal').close();
    setData(Slurm.demo(), null);
  };
}

function guide() {
  closeNavigation();
  dialog('User guide', `
    <h3>Open a log</h3>
    <p>Choose Open log or drop one UTF-8 Slurm controller log onto the page. The analyzer reads it in file order, entirely on this device. Select the filename to see parsing details or restore the demo.</p>
    <h3>Filter by date</h3>
    <p>The calendar applies to all reports. Both endpoints count, using the clock in the log. Undated records appear only in the full range. A single day shows hourly activity. Long ranges group days together.</p>
    <h3>Read the job counts</h3>
    <p>Created counts allocations. Ended counts done records. Each job ID's first unmatched allocation pairs with the next valid completion. Average runtime uses pairs ending in the selected dates.</p>
    <h3>Explore individual jobs</h3>
    <p>The Jobs table includes records with a start or end in range. Select a row for exact timestamps. Start only and End only mean the other event is missing from the log. A kill request does not confirm termination.</p>
    <h3>Compare categories</h3>
    <p>Partitions combine CPU and GPU variants of v100s and epyc. Errors count once per error line. Priorities use the initial submission value. Choose Export CSV to save a report, including any identifiers it contains.</p>
    <h3>Inspect charts</h3>
    <p>Toggle a series in the legend, switch chart styles, or focus the graph and use the left and right arrow keys for exact counts.</p>`);
}

function chooseDates() {
  const {first, last} = data;
  if (first === null) return;
  const limits = `min="${dayString(first)}" max="${dayString(last)}"`;
  dialog('Date range', `<form id="period-form">
    <div class="presets">
      <button type="button" class="btn" data-days="0">All dates</button>
      <button type="button" class="btn" data-days="7" ${last - first < 7 * Slurm.DAY ? 'disabled' : ''}>Last 7 days</button>
      <button type="button" class="btn" data-days="1" ${first === last ? 'disabled' : ''}>Last day</button>
    </div>
    <div class="date-fields">
      <label>Start date<input type="date" required id="first" ${limits} value="${dayString(report.first)}"></label>
      <label>End date<input type="date" required id="last" ${limits} value="${dayString(report.last)}"></label>
    </div>
    <p>Available dates span ${dateRange(first, last)}.</p>
    <p class="warning" role="alert" hidden></p>
    <div class="dialog-actions"><button type="button" id="cancel-dates" class="btn">Cancel</button>
      <button class="btn primary" type="submit">Apply dates</button></div>
  </form>`);
  const start = $('#first'), end = $('#last');
  function update() {
    const reversed = start.valueAsNumber > end.valueAsNumber;
    const warning = $('#period-form .warning');
    warning.hidden = !reversed;
    warning.textContent = reversed ? 'End date must be on or after the start date.' : '';
    $$('[data-days]').forEach(button => {
      const days = +button.dataset.days;
      const from = days ? last - (days - 1) * Slurm.DAY : first;
      button.classList.toggle('chosen', !button.disabled && start.valueAsNumber === from && end.valueAsNumber === last);
    });
  }
  $$('[data-days]').forEach(button => {
    button.onclick = () => {
      const days = +button.dataset.days;
      start.valueAsNumber = days ? last - (days - 1) * Slurm.DAY : first;
      end.valueAsNumber = last;
      update();
    };
  });
  start.oninput = end.oninput = update;
  update();
  $('#cancel-dates').onclick = () => $('#modal').close();
  $('#period-form').onsubmit = e => {
    e.preventDefault();
    if (start.valueAsNumber > end.valueAsNumber) return;
    report = Slurm.report(data, start.valueAsNumber, end.valueAsNumber);
    $('#modal').close();
    render();
  };
}

function overview() {
  const points = Slurm.timeline(report);
  const metrics = [
    metric('Jobs created', fmt(report.created), 'cube', 'green', points.map(p => p.created), 'jobs'),
    metric('Jobs ended', fmt(report.ended), 'check', 'blue', points.map(p => p.ended), 'jobs'),
    metric('Avg. runtime', duration(average(report), true), 'clock', 'violet', points.map(p => average(p) ?? 0), 'runtime'),
    metric('Errors', fmt(sum(report.errors)), 'alert', 'orange', points.map(p => p.errors), 'errors')
  ];
  const latest = [...report.jobs].sort((a, b) => latestInRange(b) - latestInRange(a)).slice(0, 6);
  $('#report').innerHTML = `<div class="metrics">${metrics.join('')}</div>
    <div class="charts">${activityPanel(points)}${partitionChart(report.partitions)}</div>
    <section class="panel"><div class="panel-head"><h2>Recent jobs</h2>
      <button class="link" data-page="jobs">View all jobs ${icon('arrow')}</button></div>
      <div id="results"></div></section>`;
  table = {rows: latest};
  $('#results').innerHTML = jobTable(latest);
  observer = bindActivity(points, chartSettings);
  bindRing(report.partitions);
}

function latestInRange(job) {
  return job.end !== null && job.end < report.last + Slurm.DAY ? job.end : job.start;
}

function runtimeDetails() {
  const times = report.jobs.filter(job => job.runtime !== null && job.end >= report.first && job.end < report.last + Slurm.DAY)
    .map(job => job.runtime).sort((a, b) => a - b);
  if (!times.length) {
    dialog('Job runtime', '<p>No paired jobs ended in this period. Try a wider date range.</p>');
    return;
  }
  const mid = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[mid] : Math.floor((times[mid] + times[mid - 1]) / 2);
  const rows = [['Matched jobs', fmt(report.matched)], ['Average', duration(average(report))],
    ['Fastest', duration(times[0])], ['Median', duration(median)],
    ['95th percentile', duration(times[Math.ceil(times.length * .95) - 1])], ['Slowest', duration(times.at(-1))]];
  dialog('Job runtime', details(rows) +
    '<p>These durations cover jobs with a paired allocation and completion that ended in the selected period. Times are shown to the millisecond.</p>');
}

function stateBadge(job) {
  const key = status(job);
  return `<span class="state ${key}">${statuses[key]}</span>`;
}

function jobTime(time) {
  return time === null ? '—' : `${shortDate(time)}, ${iso(time).slice(11, 19)}`;
}

function jobDetail(job) {
  const rows = [['Status', statuses[status(job)]], ['Partition', job.partition ?? '—'], ['Started', moment(job.start)],
    ['Ended', moment(job.end)], ['Runtime', duration(job.runtime)]];
  const note = job.runtime === null ? 'The log does not contain a matching start and completion for this record.' :
    'Runtime is the elapsed time between the allocation and its paired completion.';
  dialog('Job #' + job.id, details(rows) + `<p>${note}</p>`);
}

function column(key, label, className = '') {
  const current = table.sort === key;
  const aria = current ? `aria-sort="${table.asc ? 'ascending' : 'descending'}"` : '';
  const control = `<button data-sort="${key}">${label}${icon(current ? (table.asc ? 'up' : 'down') : 'sort')}</button>`;
  return `<th class="${className}" ${aria} scope="col">${page === 'overview' ? label : control}</th>`;
}

function jobTable(rows) {
  if (!rows.length) return noRows();
  return `<div class="table-wrap"><table aria-label="Job records"><thead><tr>
    ${column('id', 'Job ID')}${column('partition', 'Partition', 'brief')}${column('start', 'Started', 'optional')}
    ${column('end', 'Ended', 'optional')}${column('runtime', 'Runtime')}${column('status', 'Status')}
    </tr></thead><tbody>${rows.map((job, i) => `<tr data-job="${i}">
    <td class="identifier"><button aria-label="View job ${job.id}"><span><span class="id">#</span>${job.id}</span></button></td>
    <td class="identifier brief">${job.partition ? dot(palette.get(job.partition) || 'var(--muted)') + escapeHTML(job.partition) : '—'}</td>
    <td class="optional ${job.start === null ? 'missing' : ''}">${jobTime(job.start)}</td>
    <td class="optional ${job.end === null ? 'missing' : ''}">${jobTime(job.end)}</td>
    <td class="${job.runtime === null ? 'missing' : ''}" title="${duration(job.runtime)}">${duration(job.runtime, true)}</td>
    <td>${stateBadge(job)}</td></tr>`).join('')}</tbody></table></div>`;
}

function noRows() {
  return empty('No matching records', 'Try another date range or clear the filters.');
}

function selectControl(key, title, options) {
  return `<div class="select"><select id="${key}" aria-label="${title}">
    <option value="">${title}</option>${options.map(([value, text]) =>
      `<option value="${escapeHTML(value)}">${escapeHTML(text)}</option>`).join('')}
    </select>${icon('down')}</div>`;
}

function categoryTable(rows) {
  if (!rows.length) return noRows();
  const total = table.total;
  return `<div class="table-wrap breakdown"><table aria-label="${pages[page]}"><thead><tr>
    ${column('label', labels[page])}${column('value', 'Count')}<th scope="col">Share</th></tr></thead>
    <tbody>${rows.map(({label, value, color}) =>
      `<tr><td class="identifier" title="${escapeHTML(label)}">${escapeHTML(label)}</td><td>${fmt(value)}</td>
       <td><div class="share"><div class="track">${value ?
        `<div style="--tone:${color};width:${100 * value / total}%"></div>` : ''}</div>
       <b>${percent(value, total)}</b></div></td></tr>`).join('')}</tbody></table></div>`;
}

function reportPage() {
  const jobs = page === 'jobs';
  const priority = page === 'priorities';
  const p = report.priorities;
  let metrics, heading, description, filters = '';
  table = {page: 0, sort: jobs ? 'latest' : priority ? 'range' : 'value', asc: priority};
  if (jobs) {
    heading = 'Job records';
    description = 'Jobs with a start or end in the selected dates. Select a row for exact times.';
    metrics = [
      metric('Jobs created', fmt(report.created), 'cube', 'green'),
      metric('Jobs ended', fmt(report.ended), 'check', 'blue'),
      metric('Matched jobs', fmt(report.matched), 'layers', 'orange'),
      metric('Avg. runtime', duration(average(report), true), 'clock', 'violet', [], 'runtime')
    ];
    const names = [...new Set(report.jobs.map(j => j.partition).filter(Boolean))].sort();
    filters = selectControl('partition', 'All partitions', names.map(n => [n, n])) +
      selectControl('status', 'All statuses', Object.entries(statuses));
    table.source = report.jobs;
  } else if (priority) {
    heading = 'Priority distribution';
    description = 'Initial priorities on submitted batch jobs. Each interval includes both endpoints.';
    metrics = [
      metric('Submissions', fmt(p.count), 'layers', 'green'),
      metric('Minimum', p.count ? fmt(p.min) : '—', 'down', 'blue'),
      metric('Maximum', p.count ? fmt(p.max) : '—', 'up', 'orange'),
      metric('Mean priority', p.count ? Number(mean(p)).toLocaleString('en-US', {minimumFractionDigits: 2}) : '—', 'bars', 'violet')
    ];
    table.source = p.count ? p.buckets.map((value, range) => ({value, range, label: Slurm.ranges[range], color: 'var(--violet)'})) : [];
    table.total = p.count;
  } else {
    const entries = sorted(report[page]);
    const [title, subtitle, unit, groups, glyph, color] = {
      partitions: ['Jobs by partition', 'CPU and GPU variants of v100s and epyc are grouped together.', 'Jobs allocated', 'Partitions', 'pie', 'green'],
      errors: ['Errors by user', 'Each error line counts once. Missing usernames appear as (unattributed).', 'Total errors', 'Users', 'alert', 'orange'],
      kills: ['Kill requests by UID', 'A request records an attempt to stop a job. It does not confirm termination.', 'Kill requests', 'User IDs', 'stop', 'violet']
    }[page];
    heading = title;
    description = subtitle;
    table.total = sum(report[page]);
    const unattributed = report.errors.get('(unattributed)') || 0;
    const count = entries.length - Number(page === 'errors' && unattributed > 0);
    const peak = entries[0]?.[1] ?? 0;
    metrics = [
      metric(unit, fmt(table.total), glyph, color),
      metric(groups, fmt(count), page === 'partitions' ? 'layers' : 'users', 'blue'),
      page === 'errors' ? metric('Unattributed', fmt(unattributed), 'info', 'violet') :
        metric('Highest count', fmt(peak), 'up', 'orange'),
      metric('Largest share', percent(peak, table.total), 'bars', 'green')
    ];
    table.source = entries.map(([label, value], i) => ({label, value, color: page === 'partitions' ? tone(i) : `var(--${color})`}));
  }
  const placeholder = jobs ? 'Search by job ID' : 'Search by ' + labels[page].toLowerCase();
  $('#report').innerHTML = `<div class="metrics">${metrics.join('')}</div>
    <section class="panel"><div class="panel-head"><div><h2>${heading}</h2><p class="description">${description}</p></div></div>
    ${priority ? '' : `<div class="filters"><label class="search">${icon('search')}<input id="search" type="search" placeholder="${placeholder}" aria-label="${placeholder}" autocomplete="off"></label>
    ${filters}<button class="link" id="clear" hidden>Clear filters</button></div>`}
    <div id="results"></div></section>`;
  if (!priority) {
    $$('.filters input, .filters select').forEach(field => { field.oninput = refresh; });
    $('#clear').onclick = () => {
      $$('.filters input, .filters select').forEach(field => { field.value = ''; });
      refresh();
      $('#search').focus();
    };
  }
  refresh();
}

const collator = new Intl.Collator('en', {numeric: true});
function refresh() {
  table.page = 0;
  const query = $('#search')?.value.trim().toLowerCase().replace(/^#/, '') || '';
  const partition = $('#partition')?.value;
  const state = $('#status')?.value;
  if ($('#clear')) $('#clear').hidden = !($('#search').value || partition || state);
  table.filtered = table.source.filter(row => (!query || (row.id ?? row.label).toLowerCase().includes(query)) &&
    (!state || state === status(row)) && (!partition || partition === row.partition));
  const key = table.sort;
  const field = row => key === 'latest' ? latestInRange(row) : key === 'status' ? statuses[status(row)] : row[key];
  table.filtered.sort((a, b) => {
    const x = field(a), y = field(b);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return (table.asc ? 1 : -1) * (typeof x === 'number' ? x - y : collator.compare(x, y));
  });
  showRows();
}

function showRows() {
  const start = pageSize * table.page;
  const total = table.filtered.length;
  table.rows = table.filtered.slice(start, start + pageSize);
  const pages = Math.ceil(total / pageSize);
  const pager = `<div class="pagination"><span aria-live="polite">${fmt(start + 1)} – ${fmt(start + table.rows.length)} of ${fmt(total)} records</span>
    <div><button class="icon-button" data-move="-1" aria-label="Previous page" ${!start ? 'disabled' : ''}>${icon('left')}</button>
      <span>Page ${fmt(table.page + 1)} of ${fmt(pages)}</span>
      <button class="icon-button" data-move="1" aria-label="Next page" ${table.page >= pages - 1 ? 'disabled' : ''}>${icon('right')}</button></div></div>`;
  $('#results').innerHTML = (page === 'jobs' ? jobTable(table.rows) : categoryTable(table.rows)) + (pages > 1 ? pager : '');
}

function render() {
  observer?.disconnect();
  page = location.hash.slice(1);
  if (!Object.hasOwn(pages, page)) page = 'overview';
  $('h1').textContent = pages[page];
  document.title = pages[page] + ' · UMHPC Slurm Analyzer';
  $$('nav button').forEach(button => {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const period = dateRange(report.first, report.last);
  $('#period').textContent = period;
  $('#dates').setAttribute('aria-label', 'Select date range, ' + period);
  $('#dates').disabled = data.first === null;
  palette = new Map(sorted(report.partitions).map(([name], i) => [name, tone(i)]));
  if (page === 'overview') overview();
  else reportPage();
  if (data.undated) $('#report').insertAdjacentHTML('beforeend',
    `<p class="notice">${icon('info')}${fmt(data.undated)} undated records ${report.all ? 'included in totals only' : 'excluded from this date range'}.</p>`);
  $('#report').setAttribute('aria-busy', 'false');
}

function setData(next, file, resetPage = true) {
  data = next;
  source = file;
  report = Slurm.report(data);
  $('#filename').textContent = fileLabel();
  $('#demo-label').hidden = !!file;
  $('#source').setAttribute('aria-label', 'Log information, ' + fileLabel() + (file ? '' : ', demo'));
  if (resetPage && location.hash) history.replaceState(null, '', location.href.split('#')[0]);
  render();
  window.scrollTo(0, 0);
}

async function openFile(file) {
  if (!file || importTask) return;
  const task = new AbortController();
  importTask = task;
  dialog('Reading log', `<p>Analyzing ${escapeHTML(file.name)} locally…</p><progress max="1" value="0" aria-label="File progress"></progress>
    <div class="dialog-actions"><button class="btn" id="cancel-read">Cancel</button></div>`);
  $('#cancel-read').onclick = () => $('#modal').close();
  try {
    const parsed = await Slurm.readFile(file, task.signal, ratio => { $('progress').value = ratio; });
    task.signal.throwIfAborted();
    importTask = null;
    $('#modal').close();
    setData(parsed, file);
    notify(`Read ${fmt(parsed.lines)} lines from ${file.name}`);
  } catch (error) {
    if (task.signal.aborted) return;
    const text = error instanceof DOMException ? 'Could not read this file. Check its permissions and try again.' : error.message;
    dialog('Could not open log', `<p>${escapeHTML(text)} The previous report is still available.</p>
      <div class="dialog-actions"><button class="btn primary" id="retry">Choose another file</button></div>`);
    $('#retry').onclick = () => { $('#modal').close(); $('#file').click(); };
  } finally {
    if (importTask === task) importTask = null;
  }
}

function exportRows(kind) {
  if (kind === 'overview') {
    const p = report.priorities;
    return [['Metric', 'Value'], ['First day', report.first === null ? '' : dayString(report.first)],
      ['Last day', report.last === null ? '' : dayString(report.last)], ['Jobs created', report.created],
      ['Jobs ended', report.ended], ['Matched jobs', report.matched], ['Average runtime (ms)', average(report)],
      ['Errors', sum(report.errors)], ['Partition records', sum(report.partitions)], ['Kill requests', sum(report.kills)],
      ['Priority count', p.count], ['Minimum priority', p.min], ['Maximum priority', p.max], ['Mean priority', mean(p)]];
  }
  if (kind === 'jobs') {
    const rows = page === kind ? table.filtered : report.jobs;
    return [['Job ID', 'Partition', 'Started', 'Ended', 'Runtime (ms)', 'Status'], ...rows.map(job => [job.id, job.partition,
      job.start === null ? '' : moment(job.start), job.end === null ? '' : moment(job.end), job.runtime, statuses[status(job)]])];
  }
  if (kind === 'activity') {
    return [['Start', 'End (exclusive)', 'Created', 'Ended', 'Matched', 'Average runtime (ms)', 'Errors'],
      ...Slurm.timeline(report).map(p => [moment(p.start), moment(p.stop), p.created, p.ended, p.matched, average(p), p.errors])];
  }
  let values;
  if (page === kind) values = table.filtered.map(row => [row.label, row.value]);
  else if (kind === 'priorities') values = Slurm.ranges.map((label, i) => [label, report.priorities.buckets[i]]);
  else values = sorted(report[kind]);
  return [[labels[kind], 'Count'], ...values];
}

function csvField(value) {
  let text = String(value ?? '');
  // Treat spreadsheet formulas from untrusted log fields as text.
  if (/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function exportDialog() {
  const options = Object.entries({...pages, activity: 'Job activity'});
  dialog('Export CSV', `<label class="export-label">Report${selectControl('kind', 'Choose a report', options)}</label>
    <p id="selection"></p><p>Exports may include user or job IDs. Save the file in a suitable location.</p>
    <div class="dialog-actions"><button id="cancel-export" class="btn">Cancel</button>
      <button class="btn primary" id="save">${icon('download')}Download CSV</button></div>`);
  const kind = $('#kind');
  kind.options[0].remove();
  kind.value = page;
  kind.onchange = () => {
    const filtered = page === kind.value && table.filtered && table.source.length !== table.filtered.length;
    $('#selection').textContent = dateRange(report.first, report.last) + (filtered ?
      ` · ${fmt(table.filtered.length)} matching ${table.filtered.length === 1 ? 'row' : 'rows'} across all pages.` : ' · All records in this range.');
  };
  kind.onchange();
  $('#cancel-export').onclick = () => $('#modal').close();
  $('#save').onclick = () => {
    const csv = exportRows(kind.value).map(row => row.map(csvField).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv, '\r\n'], {type: 'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = `umhpc-${kind.value}${report.first === null ? '' : '-' + dayString(report.first)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    $('#modal').close();
  };
}

function closeNavigation() {
  if (!document.body.classList.contains('nav-open')) return;
  document.body.classList.remove('nav-open');
  $('.workspace').inert = false;
  $('#scrim').hidden = true;
  $('#open-nav').setAttribute('aria-expanded', 'false');
  $('#open-nav').focus();
}

$$('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
$('#open-nav').onclick = () => {
  document.body.classList.add('nav-open');
  $('.workspace').inert = true;
  $('#scrim').hidden = false;
  $('#open-nav').setAttribute('aria-expanded', 'true');
  $('#close-nav').focus();
};
$('#scrim').onclick = $('#close-nav').onclick = closeNavigation;
matchMedia('(min-width: 1001px)').addEventListener('change', closeNavigation);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeNavigation(); });
$('#theme').onclick = () => {
  $('#theme').setAttribute('aria-checked', document.documentElement.classList.toggle('dark'));
};
$('#source').onclick = info;
$('#guide').onclick = guide;
$('#dates').onclick = chooseDates;
$('#open').onclick = () => $('#file').click();
$('#export').onclick = exportDialog;
$('#file').onchange = e => {
  const file = e.target.files[0];
  e.target.value = '';
  openFile(file);
};
$('#close-dialog').onclick = () => $('#modal').close();
$('#modal').onclick = e => {
  const bounds = $('#modal').getBoundingClientRect();
  if (e.target === $('#modal') && (e.clientX < bounds.left || e.clientX > bounds.right ||
      e.clientY < bounds.top || e.clientY > bounds.bottom)) $('#modal').close();
};
$('#modal').onclose = () => {
  if (importTask && !$('#modal').open) {
    importTask.abort();
    importTask = null;
  }
};
document.addEventListener('click', e => {
  if (e.target.closest('[data-runtime]')) return runtimeDetails();
  const target = e.target.closest('[data-page],[data-sort],[data-move],[data-job]');
  if (!target) return;
  const {page: next, sort, move, job} = target.dataset;
  if (next) {
    closeNavigation();
    if (next === page) window.scrollTo(0, 0);
    else location.hash = next;
  } else if (sort) {
    table.asc = table.sort === sort ? !table.asc : ['label', 'partition', 'status', 'id'].includes(sort);
    table.sort = sort;
    refresh();
    $(`[data-sort="${sort}"]`)?.focus({preventScroll: true});
  } else if (move) {
    table.page += Number(move);
    showRows();
    $('#results').scrollIntoView({block: 'nearest'});
    $(`[data-move="${move}"]:not(:disabled)`)?.focus({preventScroll: true});
  } else if (job !== undefined) jobDetail(table.rows[+job]);
});
window.addEventListener('hashchange', () => {
  if ($('#modal').open) $('#modal').close();
  render();
  $('#content').focus({preventScroll: true});
  window.scrollTo(0, 0);
});
$('.skip').onclick = event => {
  event.preventDefault();
  $('#content').focus();
};

document.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  if (!$('#modal').open) $('#drop').hidden = false;
});
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#drop').hidden = true; });
document.addEventListener('drop', e => {
  e.preventDefault();
  $('#drop').hidden = true;
  if ($('#modal').open) return;
  closeNavigation();
  if (e.dataTransfer.files.length !== 1) notify('Drop one log file at a time.');
  else openFile(e.dataTransfer.files[0]);
});

drawMesh();
const embedded = $('#snapshot');
if (embedded) {
  const snapshot = JSON.parse(embedded.textContent);
  setData(Slurm.fromSnapshot(snapshot), {name: snapshot.name, snapshot: true}, false);
  embedded.remove();
} else {
  setData(Slurm.demo(), null, false);
}

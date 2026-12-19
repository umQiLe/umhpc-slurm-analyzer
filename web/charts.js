'use strict';

const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  pie: '<path d="M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8Z"/>',
  bars: '<path d="M4 20h16M6 16V9m6 7V4m6 12v-5"/>',
  line: '<path d="M3 4v16h18M6.5 14l4-5 4 3 6-7"/>',
  alert: '<path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4m0 3.5v.2"/>',
  stop: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  book: '<path d="M12 6q-4-3-10-1v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14"/>',
  moon: '<path d="M20.8 13.4A9 9 0 0 1 10.6 3.2 9 9 0 1 0 20.8 13.4Z"/>',
  shield: '<path d="M12 2.4c2.4 1.9 5.5 3 8 3.6v6c0 4.2-3 7.5-8 10-5-2.5-8-5.8-8-10V6c2.5-.6 5.6-1.7 8-3.6Z"/><path d="m8.8 12 2.1 2.2 4.5-4.7"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM13 2v7h7M8 17h8M8 13h5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  down: '<path d="m6 9 6 6 6-6"/>', up: '<path d="m6 15 6-6 6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>', diagonal: '<path d="M6 18 18 6M7 6h11v11"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  sort: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16 4a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 5"/>'
};

function icon(name) {
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

const fmt = new Intl.NumberFormat('en-US').format;
const shortDate = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'}).format;
const fullDate = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}).format;
const colors = ['green', 'blue', 'violet', 'orange', 'cyan', 'pink'];
const series = {created: {name: 'Created', color: 'green'}, ended: {name: 'Ended', color: 'blue'}};
const tone = i => `var(--${colors[i % colors.length]})`;
const dot = color => `<span class="dot" style="--tone:${color}"></span>`;
const percent = (v, total) => total ? (100 * v / total).toFixed(1) + '%' : '—';
const sorted = map => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
const sum = map => [...map.values()].reduce((a, b) => a + b, 0);

function dateRange(first, last) {
  if (first === null) return 'All dates';
  if (first === last) return fullDate(first);
  const start = new Date(first).getUTCFullYear() === new Date(last).getUTCFullYear() ? shortDate(first) : fullDate(first);
  return `${start} – ${fullDate(last)}`;
}

function empty(title, text = '') {
  return `<div class="empty">${icon('file')}<strong>${title}</strong>${text}</div>`;
}

// Cubic Hermite segments with bounded slopes keep the curve inside each interval.
function curve(points) {
  let path = `M${points[0]}`;
  const slopes = points.map(([, y], i) => {
    if (!i || i === points.length - 1) return 0;
    const left = y - points[i - 1][1];
    const right = points[i + 1][1] - y;
    return left * right > 0 ? 2 * left * right / (left + right) : 0;
  });
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const dx = (x1 - x0) / 3;
    path += ` C${x0 + dx},${y0 + slopes[i - 1] / 3} ${x1 - dx},${y1 - slopes[i] / 3} ${x1},${y1}`;
  }
  return path;
}

function gradient(id, color, opacity) {
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="${color}" stop-opacity="${opacity}"/>
    <stop offset="100%" stop-color="${color}" stop-opacity="0.01"/>
  </linearGradient></defs>`;
}

function sparkline(values, color) {
  const high = Math.max(...values);
  if (high <= 0 || values.length < 2) return '';
  const low = Math.min(...values);
  const path = curve(values.map((v, i) => [1 + 98 * i / (values.length - 1), 4 + 27 * (high - v) / (high - low || 1)]));
  return `<svg class="spark" viewBox="0 0 100 44" preserveAspectRatio="none" aria-hidden="true">
    ${gradient('spark-' + color, 'currentColor', .26)}
    <path d="${path} L99,44 L1,44 Z" fill="url(#spark-${color})"/>
    <path d="${path}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

function metric(label, value, glyph, color, values = [], page = '') {
  const tag = page ? 'button' : 'div';
  const action = page === 'runtime' ? 'data-runtime aria-haspopup="dialog" title="Show exact runtime statistics"' :
    page ? `data-page="${page}"` : '';
  return `<${tag} class="metric" style="--tone:var(--${color})" ${action}>
    <span class="metric-label"><span class="metric-icon">${icon(glyph)}</span>${label}</span>
    <span class="metric-value"><strong class="${String(value).length > 10 ? 'long' : ''}">${escapeHTML(value)}</strong>
      ${sparkline(values, color)}</span>
  </${tag}>`;
}

function partitionChart(partitions) {
  const total = sum(partitions);
  const entries = sorted(partitions);
  if (entries.length > 6) {
    const rest = entries.splice(5);
    entries.push(['Other', rest.reduce((acc, [, value]) => acc + value, 0)]);
  }
  let cursor = 0;
  const segments = entries.map(([label, value], i) => {
    const size = 100 * value / total;
    const gap = entries.length === 1 ? 0 : Math.min(.54, size * .22);
    const offset = cursor + gap / 2;
    cursor += size;
    return `<circle cx="100" cy="100" r="81" fill="none" pathLength="100" stroke="${tone(i)}" stroke-width="25"
      stroke-dasharray="${size - gap} ${100 - size + gap}" stroke-dashoffset="${-offset}" data-segment="${i}" data-page="partitions"/>`;
  });
  const key = entries.map(([name, n], i) =>
    `<button data-segment="${i}" data-page="partitions" aria-label="${escapeHTML(name)}, ${fmt(n)} jobs, ${percent(n, total)}. View partitions">
       ${dot(tone(i))}<span>${escapeHTML(name)}</span><strong>${fmt(n)}</strong>
     </button>`).join('');
  const ring = `<div class="partition-body">
    <div class="ring">
      <svg viewBox="0 0 200 200" aria-hidden="true">${segments.join('')}</svg>
      <div class="ring-text"><strong>${fmt(total)}</strong><span>Total jobs</span></div>
    </div>
    <div class="partition-key">${key}</div>
  </div>`;
  return `<section class="panel chart-panel" aria-label="Jobs by partition">
    <div class="panel-head"><h2>Jobs by partition</h2>
      <button data-page="partitions" class="icon-button" aria-label="View all partitions">${icon('diagonal')}</button>
    </div>${total ? ring : empty('No partition records')}
  </section>`;
}

function bindRing(partitions) {
  const ring = document.querySelector('.ring-text');
  if (!ring) return;
  const total = sum(partitions);
  const segments = document.querySelectorAll('.ring circle');
  const keys = document.querySelectorAll('.partition-key button');
  const counts = sorted(partitions).map(([, count]) => count);
  if (counts.length > 6) counts.push(counts.splice(5).reduce((a, b) => a + b));
  function show(index) {
    segments.forEach((node, i) => node.classList.toggle('focus', i === index));
    ring.querySelector('strong').textContent = index === -1 ? fmt(total) : percent(counts[index], total);
    ring.querySelector('span').textContent = index === -1 ? 'Total jobs' : keys[index].querySelector('span:not(.dot)').textContent;
  }
  for (const element of [...keys, ...segments]) {
    element.onpointerenter = element.onfocus = () => show(+element.dataset.segment);
    element.onpointerleave = element.onblur = () => show(-1);
  }
}

function activityPanel(points) {
  const controls = `<div class="chart-tools">
    <div class="legend">${Object.entries(series).map(([key, {name, color}]) =>
      `<button data-series="${key}" aria-pressed="true">${dot('var(--' + color + ')')}${name}</button>`).join('')}</div>
    <div class="segment" role="group" aria-label="Chart type">
      <button data-type="line" aria-label="Line chart" title="Line chart" aria-pressed="true">${icon('line')}</button>
      <button data-type="bars" aria-label="Bar chart" title="Bar chart" aria-pressed="false">${icon('bars')}</button>
    </div>
  </div>`;
  const hasActivity = points.some(p => p.created || p.ended);
  return `<section class="panel chart-panel"><div class="panel-head"><h2>Job activity</h2>${hasActivity ? controls : ''}</div>
    ${hasActivity ? '<div class="activity" tabindex="0" role="slider" aria-label="Job activity by time" aria-valuemin="1"></div>' : empty('No job activity')}
  </section>`;
}

// Redraw at the actual panel width to preserve type sizes across breakpoints.
function bindActivity(points, settings) {
  const area = document.querySelector('.activity');
  if (!area) return null;
  area.setAttribute('aria-valuemax', points.length);
  let index = points.length - 1;

  function draw() {
    const mode = settings.type;
    const keys = Object.keys(series).filter(key => settings[key]);
    document.querySelectorAll('[data-type]').forEach(button => {
      button.setAttribute('aria-pressed', button.dataset.type === mode);
      button.onclick = () => { settings.type = button.dataset.type; draw(); };
    });
    document.querySelectorAll('[data-series]').forEach(button => {
      const key = button.dataset.series;
      button.setAttribute('aria-pressed', settings[key]);
      button.onclick = () => {
        if (settings[key] && keys.length === 1) settings[key === 'ended' ? 'created' : 'ended'] = true;
        settings[key] = !settings[key];
        draw();
      };
    });
    const width = area.clientWidth, height = area.clientHeight;
    if (!width || !height) return;
    const max = Math.max(1, ...points.flatMap(p => keys.map(key => p[key])));
    const base = 10 ** Math.floor(Math.log10(max / 5));
    const step = Math.max(1, Math.ceil([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * base >= max / 5) * base));
    const ticks = Math.ceil(max / step);
    const top = 16, left = 15 + fmt(ticks * step).length * 7, bottom = height - 33, right = width - 18;
    const spacing = (right - left) / (mode === 'bars' ? points.length : points.length - 1);
    const x = i => left + spacing * (i + (mode === 'bars' ? .5 : 0));
    const y = v => bottom - v / (ticks * step) * (bottom - top);
    const hourly = points[0].stop - points[0].start === Slurm.HOUR;
    const hour = p => new Date(p.start).toISOString().slice(11, 16);
    const label = p => hourly ? hour(p) : shortDate(p.start);
    let svg = '';
    for (let i = 0; i <= ticks; i++) {
      const h = y(i * step);
      svg += `<path d="M${left} ${h}H${right}" stroke="var(--grid)" ${i ? 'stroke-dasharray="3 4"' : ''}/>
        <text x="${left - 12}" y="${h + 4}" text-anchor="end">${fmt(i * step)}</text>`;
    }
    const stride = Math.max(1, Math.ceil((hourly ? 49 : 55) / spacing));
    for (let i = 0; i < points.length; i += stride) {
      svg += `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${label(points[i])}</text>`;
    }
    const fills = [], lines = [];
    keys.forEach((key, j) => {
      const color = `var(--${series[key].color})`;
      if (mode === 'bars') {
        const w = Math.min(25, spacing * .78 / keys.length);
        points.forEach((p, i) => {
          const h = bottom - y(p[key]);
          const x0 = x(i) + w * (j - keys.length / 2);
          lines.push(`<rect x="${x0}" y="${bottom - h}" width="${w * .91}" height="${h}" rx="${Math.min(3, w / 4)}" fill="${color}"/>`);
        });
      } else {
        const path = curve(points.map((p, i) => [x(i), y(p[key])]));
        fills.push(gradient('area-' + key, color, key === 'created' ? .18 : .12) +
          `<path d="${path}V${bottom}H${left}Z" fill="url(#area-${key})"/>`);
        lines.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="2.7" stroke-linecap="round"/>`);
      }
    });
    area.innerHTML = `<svg width="100%" height="100%" aria-hidden="true">${svg}${fills.join('')}${lines.join('')}<g></g></svg><div class="tooltip" hidden></div>`;
    const crosshair = area.querySelector('g');
    const tip = area.querySelector('.tooltip');

    function inspect(i, visible = true) {
      index = Math.min(points.length - 1, Math.max(0, i));
      const p = points[index];
      const title = hourly ? shortDate(p.start) + ', ' + hour(p) : dateRange(p.start, p.stop - Slurm.DAY);
      area.setAttribute('aria-valuenow', index + 1);
      area.setAttribute('aria-valuetext', title + ', ' + keys.map(k => series[k].name + ' ' + p[k]).join(', '));
      tip.hidden = !visible;
      if (!visible) { crosshair.innerHTML = ''; return; }
      const pos = x(index);
      crosshair.innerHTML = `<path d="M${pos} ${top}V${bottom}" stroke="var(--muted)" stroke-dasharray="4 4"/>` +
        (mode === 'line' ? keys.map(k =>
          `<circle cx="${pos}" cy="${y(p[k])}" r="4.5" fill="var(--${series[k].color})" stroke="var(--paper)" stroke-width="2"/>`).join('') : '');
      tip.innerHTML = `<b>${title}</b>` + keys.map(k =>
        `<div>${dot('var(--' + series[k].color + ')')}${series[k].name}<strong>${fmt(p[k])}</strong></div>`).join('');
      tip.style.top = top + 'px';
      tip.style.left = Math.max(0, pos + tip.offsetWidth + 18 < width ? pos + 15 : pos - tip.offsetWidth - 15) + 'px';
    }
    area.onpointermove = area.onpointerdown = e => inspect(Math.round((e.clientX - area.getBoundingClientRect().left - x(0)) / spacing));
    area.onpointerleave = area.onblur = () => inspect(index, false);
    area.onfocus = () => inspect(index);
    area.onkeydown = e => {
      const positions = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: points.length - 1, Escape: index};
      if (Object.hasOwn(positions, e.key)) {
        e.preventDefault();
        inspect(positions[e.key], e.key !== 'Escape');
      }
    };
    inspect(index, document.activeElement === area);
  }

  const observer = new ResizeObserver(draw);
  observer.observe(area);
  return observer;
}

// A small wireframe landscape for the lower part of the navigation rail.
function drawMesh() {
  const paths = [];
  for (let i = 0; i < 34; i++) {
    let path = '';
    for (let x = -4; x <= 232; x += 3) {
      const center = 172 - i * 2.7;
      const width = 44 + i * 1.1;
      const peak = Math.exp(-(((x - center) / width) ** 2)) * (57 - i * .9);
      const y = 87 + i * 2.25 + 20 * Math.sin(.019 * x + 1.3 - i * .07) - peak;
      path += (x === -4 ? 'M' : 'L') + x + ',' + y.toFixed(2);
    }
    paths.push(`<path d="${path}" opacity="${.14 + .62 * Math.sin(i * .096)}"/>`);
  }
  document.querySelector('.mesh').innerHTML =
    `<svg viewBox="0 0 226 200" preserveAspectRatio="none" stroke="#21b68a" stroke-width=".65" fill="none">${paths.join('')}</svg>`;
}

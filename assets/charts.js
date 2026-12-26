// Small SVG charts. Every mark opens its source through the point's open() callback.
const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
const fmt = (v, d = 1) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const bn = v => fmt(v, Math.abs(v) < 10 ? 2 : 1);
function mark(p, text, ...kids) {
  const g = s('g', p.open ? { role: 'button', tabindex: 0, 'aria-label': text } : {}, s('title', {}, text), ...kids);
  if (p.open) {
    g.addEventListener('click', p.open);
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); p.open(); } });
  }
  return g;
}
const svg = (w, ht, label) => s('svg', { viewBox: `0 0 ${w} ${ht}`, role: 'group', 'aria-label': label });

export function barChart(points, label) {
  const W = 520, H = 230, base = 196, max = Math.max(...points.map(p => p.value ?? 0)) || 1, step = W / points.length;
  const el = svg(W, H, label);
  el.append(s('line', { x1: 0, x2: W, y1: base, y2: base, stroke: 'var(--edge)' }));
  points.forEach((p, i) => {
    const x = step * (i + .5);
    el.append(s('text', { x, y: H - 12, 'text-anchor': 'middle', class: 'q' }, p.x));
    if (p.value === null) { el.append(mark(p, `${p.x}: N/A`, s('text', { x, y: base - 8, 'text-anchor': 'middle', class: 'o' }, 'N/A'))); return; }
    const top = base - Math.max(2, p.value / max * 160), r = Math.min(4, base - top);
    el.append(mark(p, `${p.x}: ${bn(p.value)}`,
      s('rect', { x: x - step / 2, y: 0, width: step, height: base, fill: 'transparent' }),
      s('path', { d: `M${x - 14} ${base}V${top + r}q0 ${-r} ${r} ${-r}H${x + 14 - r}q${r} 0 ${r} ${r}V${base}z`, fill: 'var(--gold)' }),
      s('text', { x, y: top - 8, 'text-anchor': 'middle' }, bn(p.value))));
  });
  return el;
}

export function lineChart(series, label) {
  const W = 1060, H = 260, base = 222, n = series[0].points.length, max = Math.max(...series.flatMap(q => q.points.map(p => p.value ?? 0))) * 1.15;
  const X = i => 60 + i * (W - 160) / (n - 1), Y = v => base - v / max * 195;
  const el = svg(W, H, label);
  el.append(s('line', { x1: 0, x2: W, y1: base, y2: base, stroke: 'var(--edge)' }));
  series[0].points.forEach((p, i) => el.append(s('text', { x: X(i), y: H - 12, 'text-anchor': 'middle', class: 'q' }, p.x)));
  series.forEach((q, k) => {
    // A missing year breaks the line instead of being bridged.
    q.points.forEach((p, i) => {
      const prev = q.points[i - 1];
      if (i && p.value !== null && prev.value !== null) el.append(s('line', { x1: X(i - 1), y1: Y(prev.value), x2: X(i), y2: Y(p.value), stroke: q.color, 'stroke-width': 2, ...(q.dash ? { 'stroke-dasharray': '6 5' } : {}) }));
    });
    q.points.forEach((p, i) => {
      if (p.value === null) { el.append(mark(p, `${p.x}: N/A`, s('text', { x: X(i), y: base - 10, 'text-anchor': 'middle', class: 'o' }, 'N/A'))); return; }
      el.append(mark(p, `${p.x}: ${fmt(p.value)}%`, s('circle', { cx: X(i), cy: Y(p.value), r: 14, fill: 'transparent' }),
        s('circle', { cx: X(i), cy: Y(p.value), r: 5, fill: q.color, stroke: 'var(--panel)', 'stroke-width': 2 }),
        s('text', { x: X(i), y: Y(p.value) + (k ? 24 : -13), 'text-anchor': 'middle' }, `${fmt(p.value)}%`)));
    });
  });
  return wide(el);
}

// Wide charts scroll sideways on a phone, so their labels stay readable.
function wide(el) {
  const box = document.createElement('div');
  box.className = 'scroll wide';
  box.append(el);
  return box;
}

export function shareBars(rows) {
  const W = 1060, row = 40, el = svg(W, rows.length * row + 4, 'Ministry of Defense share of revenue by company');
  const max = Math.max(...rows.map(r => r.value ?? 0)) || 1;
  rows.forEach((r, i) => {
    const y = i * row + 8, w = r.value === null ? 0 : r.value / max * 620;
    el.append(s('text', { x: 0, y: y + 17, style: 'font-size:15px' }, r.name),
      mark(r, `${r.name}: ${r.value === null ? 'N/A' : `${fmt(r.value)}%`}`, s('rect', { x: 250, y, width: 800, height: 24, fill: 'transparent' }),
        ...(r.value === null ? [s('text', { x: 250, y: y + 17, class: 'o', style: 'font-size:15px' }, 'N/A')]
          : [s('path', { d: `M250 ${y}h${w - 4}q4 0 4 4v16q0 4 -4 4h${4 - w}z`, fill: 'var(--gold)' }), s('text', { x: 262 + w, y: y + 17, style: 'font-size:15px' }, `${fmt(r.value)}% (${r.note})`)])));
  });
  return wide(el);
}

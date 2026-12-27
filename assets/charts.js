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

// Columns for one or two series. Negative values hang below the baseline.
export function barChart(series, label, { width = 520, digits } = {}) {
  if (!series[0].points) series = [{ points: series, color: 'var(--gold)' }];
  const all = series.flatMap(q => q.points.map(p => p.value ?? 0)), max = Math.max(0, ...all), min = Math.min(0, ...all), span = max - min || 1;
  const n = series[0].points.length, W = width, H = 236, top = 22, base = top + max / span * 172, step = W / n, bw = Math.min(28, step / series.length - 8);
  const txt = v => digits === undefined ? bn(v) : fmt(v, digits);
  const el = svg(W, H, label);
  el.append(s('line', { x1: 0, x2: W, y1: base, y2: base, stroke: 'var(--edge)' }));
  series[0].points.forEach((p, i) => el.append(s('text', { x: step * (i + .5), y: H - 6, 'text-anchor': 'middle', class: 'q' }, p.x)));
  series.forEach((q, k) => q.points.forEach((p, i) => {
    const slot = series.length > 1 ? Math.min(bw + 20, step / 2) : bw, x = step * (i + .5) + (k - (series.length - 1) / 2) * slot;
    if (p.value === null) { el.append(mark(p, `${p.x}: ${p.open ? 'N/A' : 'not collected'}`, s('text', { x, y: base - 8, 'text-anchor': 'middle', class: p.open ? 'o' : 'q' }, p.open ? 'N/A' : '–'))); return; }
    const len = Math.max(2, Math.abs(p.value) / span * 172), down = p.value < 0 ? -1 : 1, r = Math.min(4, len), end = base - down * len;
    el.append(mark(p, `${q.name ? `${q.name}, ` : ''}${p.x}: ${txt(p.value)}`,
      s('rect', { x: x - slot / 2, y: 0, width: slot, height: H - 24, fill: 'transparent' }),
      s('path', { d: `M${x - bw / 2} ${base}V${end + down * r}q0 ${-down * r} ${r} ${-down * r}H${x + bw / 2 - r}q${r} 0 ${r} ${down * r}V${base}z`, fill: q.color }),
      s('text', { x, y: down > 0 ? end - 6 : end + 15, 'text-anchor': 'middle', ...(series.length > 1 ? { style: 'font-size:11.5px' } : {}) }, txt(p.value))));
  }));
  return el;
}

// Whole-number columns with names below: solid for value, outlined for extra. Selecting a column calls its open().
export function countChart(rows, label) {
  const W = Math.max(520, rows.length * 88), H = 236, base = 186, max = Math.max(...rows.map(r => r.value + (r.dev ?? 0) + (r.extra ?? 0))) || 1, step = W / rows.length;
  const el = svg(W, H, label);
  el.append(s('line', { x1: 0, x2: W, y1: base, y2: base, stroke: 'var(--edge)' }));
  rows.forEach((r, i) => {
    const x = step * (i + .5), t = base - r.value / max * 152, d = t - (r.dev ?? 0) / max * 152, e = d - (r.extra ?? 0) / max * 152, names = wrap(r.name, Math.max(9, Math.floor(step / 7.2)), 4), bw = Math.min(34, step - 12);
    el.append(mark(r, `${r.name}: ${r.value} active${r.dev ? `, ${r.dev} in development` : ''}${r.extra ? `, ${r.extra} with status not stated` : ''}`,
      s('rect', { x: x - step / 2, y: 0, width: step, height: H, fill: 'transparent' }),
      r.value ? s('path', { d: `M${x - bw / 2} ${base}V${t + 4}q0 -4 4 -4H${x + bw / 2 - 4}q4 0 4 4V${base}z`, fill: 'var(--gold)' }) : '',
      r.dev ? s('rect', { x: x - bw / 2, y: d, width: bw, height: Math.max(1, t - d - 2), rx: 3, fill: 'var(--ink)' }) : '',
      r.extra ? s('rect', { x: x - bw / 2 + .75, y: e + .75, width: bw - 1.5, height: Math.max(1, d - e - 3), rx: 3, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.5 }) : '',
      s('text', { x, y: e - 7, 'text-anchor': 'middle' }, String(r.value + (r.dev ?? 0) + (r.extra ?? 0))),
      s('text', { y: base + 18, 'text-anchor': 'middle', class: 'q', style: 'font-size:12px' }, ...names.map((l, k) => s('tspan', { x, dy: k ? 14 : 0 }, l)))));
  });
  el.style.maxWidth = `${W * 1.15}px`;
  return rows.length > 5 ? wide(el, W * .85) : el;
}
function wrap(text, width, lines) {
  const out = [''];
  for (const w of text.split(' ')) {
    if (out.at(-1) && (out.at(-1) + ' ' + w).length > width) out.push(w); else out[out.length - 1] = `${out.at(-1)} ${w}`.trim();
  }
  return out.length > lines ? [...out.slice(0, lines - 1), `${out[lines - 1]}…`] : out;
}

// Boxes sized by value (squarified). Values must be positive.
export function treemap(items, label, W, H, text) {
  const el = svg(W, H, label), total = items.reduce((a, b) => a + b.value, 0);
  let todo = items.map(p => ({ p, a: p.value / total * W * H })).sort((a, b) => b.a - a.a), x = 0, y = 0, w = W, ht = H;
  const worst = (row, side) => { const sum = row.reduce((a, b) => a + b.a, 0); return Math.max(...row.map(r => Math.max(side * side * r.a / (sum * sum), sum * sum / (side * side * r.a)))); };
  while (todo.length) {
    const side = Math.min(w, ht), row = [todo[0]];
    let i = 1;
    while (i < todo.length && worst([...row, todo[i]], side) <= worst(row, side)) row.push(todo[i++]);
    const sum = row.reduce((a, b) => a + b.a, 0), thick = sum / side;
    let at = 0;
    for (const r of row) {
      const len = r.a / thick, box = w >= ht ? [x, y + at, thick, len] : [x + at, y, len, thick];
      at += len;
      const [bx, by, bw, bh] = box, room = Math.floor((bw - 20) / 8), names = room > 5 && bh > 44 ? wrap(r.p.name, room, Math.max(1, Math.floor((bh - 30) / 18))).map(l => l.length > room ? `${l.slice(0, room - 1)}…` : l) : [];
      el.append(mark(r.p, `${r.p.name}: ${text(r.p)}`,
        s('rect', { x: bx + 1, y: by + 1, width: Math.max(1, bw - 2), height: Math.max(1, bh - 2), rx: 3, fill: 'var(--gold)' }),
        ...names.map((l, k) => s('text', { x: bx + 11, y: by + 24 + k * 18, class: 'on', style: 'font-size:15px;font-weight:600' }, l)),
        names.length ? s('text', { x: bx + 11, y: by + 24 + names.length * 18, class: 'on' }, [text(r.p), text(r.p).split(', ')[0]].find(t => t.length <= room + 2) ?? '') : ''));
      if (r.p.part) {
        const q = r.p.part, ph = Math.max(1, (bh - 2) * Math.min(1, q.share)), py = by + bh - 1 - ph, label = ph > 17 && by + 24 + names.length * 18 < py + 4 && [q.short, q.short.split(' ')[1]].find(t => t.length <= room + 2);
        el.append(mark(q, `${r.p.name}. ${q.text}`, s('rect', { x: bx + 1, y: Math.min(py, by + bh - 15), width: Math.max(1, bw - 2), height: Math.max(14, ph), fill: 'transparent' }),
          s('rect', { x: bx + 1, y: py, width: Math.max(1, bw - 2), height: ph, rx: Math.min(3, ph / 2), fill: q.segment ? 'var(--seg)' : 'var(--ink)' }),
          label ? s('text', { x: bx + 11, y: py + ph / 2 + 5, class: 'on' }, label) : ''));
      }
    }
    if (w >= ht) { x += thick; w -= thick; } else { y += thick; ht -= thick; }
    todo = todo.slice(row.length);
  }
  return el;
}

// One stacked bar per company. parts are drawn in a fixed order and color.
export function stackBars(rows, label, text) {
  const W = innerWidth < 860 ? 340 : 520, row = 46, el = svg(W, rows.length * row + 4, label), max = Math.max(...rows.map(r => r.value)) || 1, room = W - 150, color = ['var(--gold)', 'var(--ink)', 'var(--seg)'];
  rows.forEach((r, i) => {
    const y = i * row;
    let x = 0;
    const bars = r.parts.map((v, k) => { if (!v) return ''; const w = Math.max(2, v / max * room), b = s('rect', { x, y: y + 20, width: w, height: 16, rx: Math.min(3, w / 2), fill: color[k] }); x += w + 2; return b; });
    el.append(mark(r, `${r.name}: ${text(r)}`, s('rect', { x: 0, y, width: W, height: 42, fill: 'transparent' }), s('text', { x: 0, y: y + 14 }, r.name), ...bars, s('text', { x: x + 6, y: y + 33 }, text(r))));
  });
  return el;
}

// Columns with no names, one per company, so any number fits. pick() names the selected one; mid draws the middle value.
export function overviewBars(rows, label, mid) {
  const W = 340, H = 300, top = 20, v = rows.map(r => r.value), max = Math.max(0, ...v), min = Math.min(0, ...v), span = max - min || 1, full = H - top - 20, base = top + max / span * full, step = W / rows.length, bw = Math.max(1, Math.min(26, step - 2));
  const el = svg(W, H, label), marks = [];
  const pick = i => { rows[i].pick(); marks.forEach((g, k) => g.classList.toggle('dim', k !== i)); };
  rows.forEach((r, i) => {
    const len = Math.max(2, Math.abs(r.value) / span * full), g = mark({ open: () => pick(i) }, `${r.name}: ${fmt(r.value)}%`, s('rect', { x: i * step, y: 0, width: step, height: H, fill: 'transparent' }),
      s('rect', { x: i * step + (step - bw) / 2, y: r.value < 0 ? base : base - len, width: bw, height: len, rx: Math.min(3, bw / 3), fill: r.value < 0 ? 'var(--ink)' : 'var(--gold)' }));
    g.addEventListener('pointerenter', () => pick(i));
    g.addEventListener('focus', () => pick(i));
    marks.push(g);
  });
  el.append(...marks, s('line', { x1: 0, x2: W, y1: base, y2: base, stroke: 'var(--edge)' }), s('text', { x: 0, y: 12, class: 'q' }, `Highest ${fmt(max ? Math.max(...v) : v[0])}%`), s('text', { x: W, y: H - 3, 'text-anchor': 'end', class: 'q' }, `Lowest ${fmt(Math.min(...v))}%`));
  if (mid !== null) { const y = base - mid / span * full; el.append(s('line', { x1: 0, x2: W, y1: y, y2: y, stroke: 'var(--orange)', 'stroke-width': 1.5, 'stroke-dasharray': '4 4', 'pointer-events': 'none' }), s('text', { x: W, y: y - 5, 'text-anchor': 'end', class: 'o', 'pointer-events': 'none' }, `Middle company ${fmt(mid)}%`)); }
  return el;
}

// Horizontal bars around zero, one per company.
export function rankBars(rows, label, text) {
  const W = 340, row = 48, el = svg(W, rows.length * row + 4, label), v = rows.map(r => r.value ?? 0), max = Math.max(0, ...v), min = Math.min(0, ...v), span = max - min || 1;
  const room = W - 150, zero = 40 * (min < 0) + -min / span * room;
  rows.forEach((r, i) => {
    const y = i * row, w = Math.abs(r.value ?? 0) / span * room, neg = r.value < 0;
    el.append(s('text', { x: 0, y: y + 14 }, r.name), mark(r, `${r.name}: ${r.value === null ? 'N/A' : text(r)}`,
      s('rect', { x: 0, y: y + 18, width: W, height: 24, fill: 'transparent' }),
      ...(r.value === null ? [s('text', { x: 0, y: y + 34, class: 'o' }, r.none ?? 'N/A')] : [
        s('rect', { x: neg ? zero - w : zero, y: y + 21, width: Math.max(2, w), height: 16, rx: 3, fill: neg ? 'var(--ink)' : 'var(--gold)' }),
        s('text', { x: zero + (neg ? 8 : w + 8), y: y + 34 }, text(r))])));
  });
  return el;
}

// Map of Japan. Positions use the same projection as assets/japan.json (Lambert azimuthal equal area).
const HOME = [0, 0, 660, 640];
function place(lon, lat) {
  const r = Math.PI / 180, p0 = 35.7 * r, l = (lon - 138.5) * r, p = lat * r;
  const k = 1700 * Math.sqrt(2 / (1 + Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l)));
  return [433.1686 + k * Math.cos(p) * Math.sin(l), 311.3589 - k * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l))];
}
export function siteMap(shape, sites, openGroup, ken) {
  const box = document.createElement('div'), el = svg(660, 640, 'Map of Japan with company sites'), back = document.createElement('button');
  box.className = 'map';
  back.className = 'btn quiet'; back.textContent = 'Show all Japan'; back.hidden = true;
  back.addEventListener('click', () => draw(HOME));
  const at = sites.map(q => { const [x, y] = place(+q.lon, +q.lat); return { ...q, x, y }; });
  function draw(view) {
    const z = view[2] / 660 * (innerWidth < 860 ? 1.7 : 1), groups = [];
    for (const q of at) {
      const g = groups.find(c => Math.hypot(c[0].x - q.x, c[0].y - q.y) < 22 * z);
      if (g) g.push(q); else groups.push([q]);
    }
    el.setAttribute('viewBox', view.join(' '));
    el.replaceChildren(
      s('path', { d: shape.outline, fill: 'var(--land)', stroke: 'var(--edge)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd' }),
      s('path', { d: shape.borders, fill: 'none', stroke: 'var(--line)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }));
    // Prefecture names once zoomed in, where there is room for them.
    if (view[2] < 330) for (const p of shape.prefectures) if (p.box[2] - p.box[0] > p.name.length * 8 * z) el.append(s('text', { x: p.at[0], y: p.at[1], 'text-anchor': 'middle', class: 'ken', style: `font-size:${12 * z}px` }, p.name.toUpperCase()));
    const taken = groups.map(g => [g.reduce((a, q) => a + q.x, 0) / g.length - 11 * z, g.reduce((a, q) => a + q.y, 0) / g.length - 11 * z, 22 * z, 22 * z]);
    for (const g of groups) {
      const x = g.reduce((a, q) => a + q.x, 0) / g.length, y = g.reduce((a, q) => a + q.y, 0) / g.length, many = g.length > 1;
      const xs = g.map(q => q.x), ys = g.map(q => q.y), size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      const cities = [...new Set(g.map(q => q.municipality))], color = g.some(q => q.group === 'Established') ? 'var(--gold)' : 'var(--ink)', planned = g.every(q => q.site_status === 'Planned');
      const open = many && size > .5 ? () => { const w = Math.max(size * 3, 24); draw([x - w / 2, y - w / 2 * 640 / 660, w, w * 640 / 660]); } : () => openGroup(g);
      const text = many ? `${g.length} sites: ${cities.join(', ')}` : `${g[0].company}, ${g[0].site}, ${g[0].municipality}, ${g[0].prefecture}`;
      // Put the name right, left, above or below the pin, or leave it out if none of those is free.
      const times = k => g.filter(q => q.prefecture === k).length, kens = [...new Set(g.map(q => q.prefecture))].sort((a, b) => times(b) - times(a)), name = cities.length === 1 ? `${cities[0]}, ${kens[0]}` : kens.length === 1 ? kens[0] : `${kens[0]} area`, tw = name.length * 8.6 * z, th = 17 * z;
      const spot = [[x + 15 * z, y - 9 * z], [x - 15 * z - tw, y - 9 * z], [x - tw / 2, y - 31 * z], [x - tw / 2, y + 13 * z]].find(([a, b]) => taken.every(t => a + tw < t[0] || a > t[0] + t[2] || b + th < t[1] || b > t[1] + t[3]));
      if (spot) taken.push([...spot, tw, th]);
      el.append(mark({ open }, text, s('circle', { cx: x, cy: y, r: 16 * z, fill: 'transparent' }),
        s('circle', { cx: x, cy: y, r: (g.length > 99 ? 15 : many ? 11 : 7) * z, fill: planned ? 'var(--panel)' : color, stroke: planned ? color : 'var(--panel)', 'stroke-width': 2 * z }),
        many ? s('text', { x, y: y + 5 * z, 'text-anchor': 'middle', class: 'on', style: `font-size:${14 * z}px;font-weight:600` }, String(g.length)) : '',
        spot ? s('text', { x: spot[0], y: spot[1] + 14 * z, style: `font-size:${15 * z}px`, class: 'halo', 'stroke-width': 3 * z }, name) : ''));
    }
    back.hidden = view === HOME;
  }
  const home = shape.prefectures.find(p => p.name === ken);
  if (home) {
    const [a, b, c, d] = home.box, w = Math.max(c - a, (d - b) * 660 / 640) * 1.25;
    draw([(a + c) / 2 - w / 2, (b + d) / 2 - w * 320 / 660, w, w * 640 / 660]);
  } else draw(HOME);
  box.append(el, back);
  return box;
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
      // Restated year: the old series ends at the figure first reported, and the new one starts at the restated figure.
      if (p.first) {
        const y = Y(p.first.value);
        if (prev?.value != null) el.append(s('line', { x1: X(i - 1), y1: Y(prev.value), x2: X(i), y2: y, stroke: q.color, 'stroke-width': 2, ...(q.dash ? { 'stroke-dasharray': '6 5' } : {}) }));
        if (!k) el.append(s('line', { x1: X(i), x2: X(i), y1: 14, y2: base, stroke: 'var(--orange)', 'stroke-width': 1.5, 'stroke-dasharray': '3 4' }), s('text', { x: X(i) + 8, y: 14, class: 'o' }, 'Restated from here'));
        el.append(mark(p.first, `${p.x}, as first reported: ${fmt(p.first.value)}%`, s('circle', { cx: X(i), cy: y, r: 5, fill: 'var(--panel)', stroke: q.color, 'stroke-width': 2 }), s('text', { x: X(i) - 9, y: y + (k ? 20 : -9), 'text-anchor': 'end' }, `${fmt(p.first.value)}%`)));
      } else if (i && p.value !== null && prev.value !== null) el.append(s('line', { x1: X(i - 1), y1: Y(prev.value), x2: X(i), y2: Y(p.value), stroke: q.color, 'stroke-width': 2, ...(q.dash ? { 'stroke-dasharray': '6 5' } : {}) }));
    });
    q.points.forEach((p, i) => {
      if (p.value === null) { el.append(mark(p, `${p.x}: ${p.open ? 'N/A' : 'not collected'}`, s('text', { x: X(i), y: base - 10, 'text-anchor': 'middle', class: p.open ? 'o' : 'q' }, p.open ? 'N/A' : '–'))); return; }
      el.append(mark(p, `${p.x}: ${fmt(p.value)}%`, s('circle', { cx: X(i), cy: Y(p.value), r: 14, fill: 'transparent' }),
        s('circle', { cx: X(i), cy: Y(p.value), r: 5, fill: q.color, stroke: 'var(--panel)', 'stroke-width': 2 }),
        s('text', p.first ? { x: X(i) + 9, y: Y(p.value) + (k ? 21 : -9) } : { x: X(i), y: Y(p.value) + (k ? 24 : -13), 'text-anchor': 'middle' }, `${fmt(p.value)}%`)));
    });
  });
  return wide(el);
}

// Wide charts scroll sideways on a phone, so their labels stay readable.
function wide(el, min = 760) {
  const box = document.createElement('div');
  el.style.minWidth = `${min}px`;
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

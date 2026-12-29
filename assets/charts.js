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
  const W = innerWidth < 860 ? 340 : 520, row = rows.some(r => r.ref) ? 66 : 46, el = svg(W, rows.length * row + 4, label), max = Math.max(...rows.map(r => Math.max(r.value, r.ref?.value ?? 0))) || 1, room = W - (row > 46 ? 190 : 150), color = ['var(--gold)', 'var(--ink)', 'var(--seg)'];
  rows.forEach((r, i) => {
    const y = i * row;
    let x = 0;
    const bars = r.parts.map((v, k) => { if (!v) return ''; const w = Math.max(2, v / max * room), b = s('rect', { x, y: y + 20, width: w, height: 16, rx: Math.min(3, w / 2), fill: color[k] }); x += w + 2; return b; });
    el.append(mark(r, `${r.name}: ${text(r)}`, s('rect', { x: 0, y, width: W, height: 42, fill: 'transparent' }), s('text', { x: 0, y: y + 14 }, r.name), ...bars, s('text', { x: x + 6, y: y + 33 }, text(r))));
    if (r.ref) { const w = Math.max(3, r.ref.value / max * room); el.append(mark(r.ref, `${r.name}: ${r.ref.text}`, s('rect', { x: 0, y: y + 39, width: W, height: 18, fill: 'transparent' }), s('rect', { x: .75, y: y + 41.75, width: w - 1.5, height: 10.5, rx: 2, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.5 }), s('text', { x: w + 6, y: y + 52, class: 'q' }, r.ref.text))); }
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

// One row per group and one dot per company on a scale of powers of ten. The tick is the middle company. Names are drawn where there is room.
export function stripPlot(rows, label, phone) {
  const W = phone ? 340 : 1060, row = phone ? 84 : 70, x0 = phone ? 8 : 230, x1 = W - (phone ? 12 : 40), H = rows.length * row + 30, el = svg(W, H, label), v = rows.flatMap(r => r.points.map(p => p.value)).filter(q => q > 0);
  if (!v.length) return document.createElement('div');
  const lo = Math.floor(Math.log10(Math.min(...v))), hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(...v)))), X = q => x0 + (Math.log10(q) - lo) / (hi - lo) * (x1 - x0);
  const name = q => q >= 1000 ? `¥${(q / 1000).toLocaleString('en-US')} billion` : `¥${q.toLocaleString('en-US')} million`, short = q => q >= 1000 ? `¥${q / 1000}bn` : `¥${q}m`;
  for (let k = lo; k <= hi; k++) el.append(s('line', { x1: X(10 ** k), x2: X(10 ** k), y1: 4, y2: H - 24, stroke: 'var(--line)' }), s('text', { x: X(10 ** k), y: H - 6, 'text-anchor': k === hi ? 'end' : k === lo && phone ? 'start' : 'middle', class: 'q' }, (phone ? short : name)(10 ** k)));
  rows.forEach((r, i) => {
    const y = i * row + (phone ? 54 : 38), taken = [];
    el.append(s('text', { x: 0, y: phone ? y - 34 : y + 5, class: 'halo', 'stroke-width': 4, style: 'font-weight:600;stroke:var(--panel)' }, r.name));
    if (r.middle) el.append(s('line', { x1: X(r.middle), x2: X(r.middle), y1: y - 16, y2: y + 16, stroke: 'var(--orange)', 'stroke-width': 2.5 }, s('title', {}, 'Middle company')));
    const list = r.points.filter(p => p.value > 0).sort((a, b) => b.value - a.value), names = [], spots = [];
    // Dots that would cover each other are moved apart, one up and one down.
    for (const p of list) { const x = X(p.value), last = spots.at(-1); if (last && last[0] - x < 8 && last[1] === 0) { last[1] = -6; spots.push([x, 6]); } else spots.push([x, 0]); }
    for (const [k, p] of list.entries()) {
      const [dotX, dy] = spots[k], w = p.name.length * 6.9, x = Math.min(Math.max(X(p.value), x0 + w / 2 - 4), W - w / 2), at = [y - 13, y + 24].find(q => taken.every(t => t[0] !== q || x + w / 2 + 6 < t[1] || x - w / 2 - 6 > t[2]));
      if (at) { taken.push([at, x - w / 2, x + w / 2]); names.push(s('text', { x, y: at, 'text-anchor': 'middle', class: 'halo', 'stroke-width': 4, 'pointer-events': 'none', style: 'font-size:12.5px;stroke:var(--panel)' }, p.name)); }
      else if (dotX - w - 12 > x0 && spots.every(([q], j) => j === k || q > dotX - 1 || q < dotX - w - 18)) names.push(s('text', { x: dotX - 11, y: y + dy + 4.5, 'text-anchor': 'end', class: 'halo', 'stroke-width': 4, 'pointer-events': 'none', style: 'font-size:12.5px;stroke:var(--panel)' }, p.name));
      el.append(mark(p, `${p.name}: ${p.text}`, s('circle', { cx: dotX, cy: y + dy, r: 9, fill: 'transparent' }), s('circle', { cx: dotX, cy: y + dy, r: 6.5, fill: 'var(--gold)', stroke: 'var(--panel)', 'stroke-width': 2 })));
    }
    el.append(...names);
  });
  const box = document.createElement('div'), key = document.createElement('div'), tick = document.createElement('i'), say = document.createElement('span');
  key.className = 'key'; tick.className = 'tick'; say.append(tick, 'Middle company in the field'); key.append(say); box.append(key, el);
  return box;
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

// ---- Ownership network ----
// Companies and shared owners are placed by a small force layout. Everything linked to only one of them sits on rings around it,
// so the number of moving points stays low however many companies there are. The layout has no random part: same data, same picture.
function layout(nodes, links, aspect) {
  const near = new Map(nodes.map(n => [n.id, new Set()]));
  for (const l of links) { near.get(l.a).add(l.b); near.get(l.b).add(l.a); }
  const moves = n => n.big || n.mid || near.get(n.id).size !== 1, bodies = nodes.filter(moves), at = new Map(bodies.map(n => [n.id, { n, leaves: [] }]));
  for (const n of nodes) if (!moves(n)) { const host = at.get([...near.get(n.id)][0]); if (host) host.leaves.push(n); else { bodies.push(n); at.set(n.id, { n, leaves: [] }); } }
  const list = [...at.values()].sort((a, b) => near.get(b.n.id).size - near.get(a.n.id).size || (a.n.id < b.n.id ? -1 : 1));
  list.forEach((b, i) => {
    let r = b.n.big ? 30 : 22, left = b.leaves.slice().sort((x, y) => (x.color < y.color ? -1 : x.color > y.color ? 1 : 0)), turn = 0;
    b.ring = [];
    while (left.length) {
      const some = left.splice(0, Math.floor(2 * Math.PI * r / 17));
      some.forEach((n, k) => { const t = turn + 2 * Math.PI * k / some.length - Math.PI / 2; b.ring.push([n, r * Math.cos(t), r * Math.sin(t)]); });
      r += 16; turn += .3;
    }
    b.r = b.ring.length ? r - 6 : b.n.big ? 16 : b.n.mid ? 12 : 9;
    const q = i * 2.39996, d = 46 * Math.sqrt(i);
    b.x = d * Math.cos(q) * aspect; b.y = d * Math.sin(q);
  });
  const pairs = links.filter(l => at.has(l.a) && at.has(l.b)).map(l => [at.get(l.a), at.get(l.b)]), steps = list.length > 250 ? 160 : 500;
  for (let step = 0; step < steps; step++) {
    const heat = 1 - step / steps;
    for (const b of list) { b.dx = -b.x * .012 / aspect; b.dy = -b.y * .012 * aspect; }
    for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) {
      const a = list[i], b = list[k], x = b.x - a.x || .01, y = b.y - a.y || .01, d = Math.hypot(x, y), room = a.r + b.r + (a.n.big || b.n.big ? 36 : 40);
      const f = (d < room ? (room - d) * .45 : 0) + 260 * heat / (d + 20);
      a.dx -= x / d * f; a.dy -= y / d * f; b.dx += x / d * f; b.dy += y / d * f;
    }
    for (const [a, b] of pairs) {
      const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y) || 1, f = (d - a.r - b.r - 44) * .05 * (heat + .1);
      a.dx += x / d * f; a.dy += y / d * f; b.dx -= x / d * f; b.dy -= y / d * f;
    }
    for (const b of list) { const m = Math.hypot(b.dx, b.dy) || 1, cap = Math.min(m, 30 * heat + 2) / m; b.x += b.dx * cap; b.y += b.dy * cap; }
  }
  const spot = new Map();
  for (const b of list) { spot.set(b.n.id, [b.x, b.y, b.r]); for (const [n, x, y] of b.ring) spot.set(n.id, [b.x + x, b.y + y, 0]); }
  return spot;
}
const dash = l => l.known ? {} : { 'stroke-dasharray': '4 4' };
const dot = (n, x, y, r, w = 2) => s('circle', { cx: x, cy: y, r, fill: n.color ?? 'var(--panel)', stroke: n.color ? 'var(--panel)' : 'var(--ink)', 'stroke-width': w });
// nodes: { id, name, big, color (none means hollow), text, open }. links: { a, b, sub, known }. hint(node) is told which one is pointed at.
export function relationMap(nodes, links, wideness, hint) {
  const phone = wideness < 700, spot = layout(nodes, links, phone ? .6 : 1.45), all = [...spot.values()], pad = 26;
  const x0 = Math.min(...all.map(p => p[0] - p[2])) - pad, x1 = Math.max(...all.map(p => p[0] + p[2])) + pad, y0 = Math.min(...all.map(p => p[1] - p[2])) - pad, y1 = Math.max(...all.map(p => p[1] + p[2])) + pad;
  const W = Math.max(x1 - x0, wideness * .7), H = y1 - y0, left = (x0 + x1 - W) / 2, z = W / wideness, el = s('svg', { viewBox: `${left} ${y0} ${W} ${H}`, role: 'group', 'aria-label': 'Map of ownership links between companies' });
  const lines = links.map(l => { const [a, b] = [spot.get(l.a), spot.get(l.b)]; return s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: l.sub ? 'var(--seg)' : 'var(--ink)', 'stroke-width': 1.3, 'vector-effect': 'non-scaling-stroke', opacity: .6, ...dash(l) }); });
  // While a dot is pointed at, each of its lines shows the share, and the name of the other end if the map has no room for it.
  const label = n => {
    shares.replaceChildren();
    if (!n) return;
    const [cx, cy] = spot.get(n.id), put = [[cx - 14, cy - 14, 28, 28], ...names.filter(g => !g.classList.contains('dim')).map(g => g.boxOf)], mine = links.filter(l => l.share && (l.a === n.id || l.b === n.id));
    for (const l of mine.sort((a, b) => parseFloat(b.share) - parseFloat(a.share))) {
      const id = l.a === n.id ? l.b : l.a, other = nodes.find(k => k.id === id), [x, y, r] = spot.get(id), d = Math.hypot(x - cx, y - cy) || 1, ux = (x - cx) / d, uy = (y - cy) / d, k = 14 * z;
      const full = named.has(id) ? l.share : `${other.label ?? other.name} ${l.share}`, tries = [];
      for (const text of [full, l.share]) {
        const w = text.length * 13 * z * .6;
        if (r) for (const back of [Math.min(r + 14 * z, d / 2), d / 2, d * .65]) tries.push([x - ux * back - w / 2, y - uy * back - k / 2, w, k, text]);
        else for (const side of [ux >= -.2 ? 9 : -9 - w, ux < 0 ? 9 : -9 - w]) for (const shift of [0, uy < 0 ? -k : k]) tries.push([x + side, y - k / 2 + shift, w, k, text]);
      }
      const box = tries.find(q => q[0] > left && q[0] + q[2] < left + W && put.every(t => q[0] + q[2] < t[0] || q[0] > t[0] + t[2] || q[1] + q[3] < t[1] || q[1] > t[1] + t[3])) ?? tries.at(-1);
      put.push(box);
      shares.append(s('text', { x: box[0], y: box[1] + k * .85, class: 'halo', 'stroke-width': 5 * z, style: `font-size:${13 * z}px;font-weight:600;stroke:var(--panel)` }, box[4]));
    }
  };
  const point = n => {
    const on = n && new Set([n.id, ...links.flatMap(l => l.a === n.id ? [l.b] : l.b === n.id ? [l.a] : [])]);
    marks.forEach((g, i) => g.classList.toggle('dim', !!on && !on.has(nodes[i].id)));
    lines.forEach((g, i) => g.classList.toggle('dim', !!on && links[i].a !== n.id && links[i].b !== n.id));
    names.forEach(g => g.classList.toggle('dim', !!on)); if (on) for (const id of on) if (named.has(id)) names[named.get(id)].classList.remove('dim');
    label(n);
    hint(n);
  };
  const marks = nodes.map(n => {
    const [x, y] = spot.get(n.id), g = mark(n, n.text, s('circle', { cx: x, cy: y, r: 8, fill: 'transparent' }), dot(n, x, y, n.big ? 13 : n.mid ? 9 : 5.5, n.color ? 1.5 : 1.8));
    g.addEventListener('pointerenter', e => e.pointerType === 'mouse' && point(n)); g.addEventListener('focus', () => point(n));
    return g;
  });
  el.addEventListener('pointerleave', () => point(null));
  // Names go where nothing else is. Companies first, then shared owners by number of links. The rest are named when pointed at.
  const size = 13 * z, count = id => links.filter(l => l.a === id || l.b === id).length, wanted = nodes.filter(k => k.big || k.mid || count(k.id) > 1), taken = nodes.map(n => { const [x, y] = spot.get(n.id), r = n.big ? 14 : n.mid ? 10 : 6; return [x - r, y - r, 2 * r, 2 * r, !n.big && !n.mid]; }), names = [], named = new Map(), shares = s('g', { 'pointer-events': 'none' });
  const free = (q, loose) => q[0] > left && q[0] + q[2] < left + W && q[1] > y0 - 6 && q[1] + q[3] < y1 + 6 && taken.every(t => (loose && t[4]) || q[0] + q[2] < t[0] || q[0] > t[0] + t[2] || q[1] + q[3] < t[1] || q[1] > t[1] + t[3]);
  for (const n of wanted.sort((a, b) => !!b.big - !!a.big || !!b.mid - !!a.mid || count(b.id) - count(a.id))) {
    const [x, y, r] = spot.get(n.id), text = n.label ?? n.name, w = text.length * size * .56, k = size * 1.15, g = n.big ? 15 : n.mid ? 12 : 8;
    const places = [[x - w / 2, y - r - k - 1], [x - w / 2, y + r + 2], [x + g, y - k / 2], [x - g - w, y - k / 2], [x + r + 2, y - k / 2], [x - r - 2 - w, y - k / 2], [x + g, y - k - 4], [x + g, y + 4], [x - g - w, y - k - 4], [x - g - w, y + 4], [x + r, y - r - k], [x - r - w, y - r - k], [x + r, y + r], [x - r - w, y + r]].map(p => [Math.max(left + 2, Math.min(p[0], left + W - w - 2)), p[1], w, k]);
    // A company always gets its name, even if it has to cover a small dot. With few names on the map, so does everyone else.
    const place = places.find(q => free(q)) ?? (n.big || wanted.length < 60 ? places.find(q => free(q, true)) : null);
    if (!place) continue;
    taken.push(place);
    named.set(n.id, names.length);
    names.push(s('text', { x: place[0], y: place[1] + size * .9, class: 'halo', 'pointer-events': 'none', 'stroke-width': 3 * z, style: `font-size:${size}px;stroke:var(--panel)${n.big ? ';font-weight:600' : ''}` }, text));
    names.at(-1).boxOf = place;
  }
  // A tap near a small dot counts as a tap on it.
  el.addEventListener('click', e => {
    if (e.target.closest('[role=button]')) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(el.getScreenCTM().inverse()), best = nodes.map(n => [Math.hypot(spot.get(n.id)[0] - p.x, spot.get(n.id)[1] - p.y), n]).sort((a, b) => a[0] - b[0])[0];
    if (best && best[0] < 24 * z) best[1].open();
  });
  el.append(...lines, ...marks, ...names, shares);
  return el;
}

// One company in the middle, its owners on one side and what it owns on the other. On a phone they are stacked: owners above, owned below.
// Rows: { node, share, known, sub, depth, source }.
export function ownerTree(node, owners, owned, wideness) {
  const phone = wideness < 700, W = phone ? 340 : 1060, row = 42;
  const line = (d, r) => s('path', { d, fill: 'none', stroke: r.sub ? 'var(--seg)' : 'var(--ink)', 'stroke-width': 1.5, opacity: .7, ...dash(r) });
  const entry = (r, x, y, end) => {
    const most = Math.floor((end ? x - 16 : W - x - 16) / 7.6), name = r.node.name.length > most ? `${r.node.name.slice(0, most - 1)}…` : r.node.name, tx = x + (end ? -14 : 14), a = { x: tx, 'text-anchor': end ? 'end' : 'start' }, wd = Math.max(name.length * 7.6, 60);
    return [mark(r.node, r.node.text, s('rect', { x: end ? tx - wd : x - 10, y: y - 16, width: wd + 26, height: 21, fill: 'transparent' }), dot(r.node, x, y, r.node.big ? 9 : r.node.mid ? 8 : 6), s('text', { ...a, y: y - 1, style: 'font-size:14px;font-weight:600' }, name)),
      mark({ open: r.source }, `Source: ${r.node.name}, ${r.share}`, s('rect', { x: end ? tx - 220 : tx, y: y + 4, width: 220, height: 18, fill: 'transparent' }), s('text', { ...a, y: y + 16, class: 'q', style: 'text-decoration:underline;text-decoration-style:dotted;text-underline-offset:3px' }, r.share))];
  };
  if (phone) {
    const mid = owners.length * row + 24, H = mid + 24 + owned.length * row + 8, el = svg(W, H, `Owners and holdings of ${node.name}`), Y = i => mid + 44 + i * row;
    owners.forEach((r, i) => { const y = 18 + i * row; el.append(line(`M24 ${y}H10V${mid}`, r), ...entry(r, 24, y)); });
    owned.forEach((r, i) => { const x = 24 + r.depth * 20, up = r.depth ? owned.slice(0, i).findLastIndex(q => q.depth < r.depth) : -1; el.append(line(`M${x} ${Y(i)}H${x - 14}V${up < 0 ? mid : Y(up) + 7}`, r), ...entry(r, x, Y(i))); });
    el.append(dot(node, 14, mid, 11), s('text', { x: 34, y: mid + 5, style: 'font-size:16px;font-weight:600' }, node.name));
    return el;
  }
  const H = Math.max(owners.length, owned.length, 2) * row + 16, el = svg(W, H, `Owners and holdings of ${node.name}`), mid = H / 2, words = wrap(node.name, 20, 3);
  const start = n => mid - n * row / 2 + row / 2;
  owners.forEach((r, i) => { const y = start(owners.length) + i * row; el.append(line(`M330 ${y}C420 ${y} 430 ${mid} 516 ${mid}`, r), ...entry(r, 330, y, true)); });
  owned.forEach((r, i) => {
    const y = start(owned.length) + i * row, x = 740 + r.depth * 24, up = r.depth ? owned.slice(0, i).findLastIndex(q => q.depth < r.depth) : -1;
    el.append(line(up < 0 ? `M544 ${mid}C630 ${mid} 640 ${y} ${x} ${y}` : `M${x} ${y}H${x - 24}V${start(owned.length) + up * row + 7}`, r), ...entry(r, x, y));
  });
  el.append(dot(node, 530, mid, 14), ...words.map((t, k) => s('text', { x: 530, y: mid + 34 + k * 18, 'text-anchor': 'middle', class: 'halo', 'stroke-width': 5, style: 'font-size:16px;font-weight:600;stroke:var(--panel)' }, t)));
  return el;
}

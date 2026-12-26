import { FILES, load, toCSV, withSources } from './data.js';
import { barChart, countChart, lineChart, rankBars, shareBars, siteMap, treemap } from './charts.js';

const main = document.getElementById('main');
const detail = document.getElementById('detail');
const MOD = 'Ministry of Defense share of revenue';
const LINE = 'Defense & Space share of revenue';
// Fields for the "has data" filter and the coverage table: label -> does this row count?
const MARGIN = 'Net profit margin', BACKLOG = 'Order backlog compared with yearly revenue', CAPEX = 'Capital spending compared with revenue';
const SECTORS = ['air', 'land', 'sea', 'space', 'cyber'];
const STATUS = ['Active', 'In development', 'Status not stated', 'Ended'];
const FIELDS = {
  'Revenue': { file: 'facts', test: r => r.measure === 'Revenue' },
  'Defense share of revenue': { file: 'facts', test: r => r.measure === MOD || r.measure === LINE },
  'Defense segment finances': { file: 'facts', test: r => r.topic === 'defense finances' },
  'Foreign defense revenue': { file: 'facts', test: r => r.measure === 'Foreign defense revenue' },
  'Sector split': { file: 'sector_shares', test: () => true },
  'Contracts': { file: 'contracts', test: r => r.status !== 'N/A' || r.kind === 'award' },
  'Systems and services': { file: 'platforms', test: () => true },
  'Facilities': { file: 'facilities', test: () => true },
  'Plants and capabilities': { file: 'facts', test: r => r.topic === 'plants' },
  'Executives and board': { file: 'people', test: () => true },
  'Shareholders': { file: 'shareholders', test: () => true },
};
let db, japan;
const sys = { q: '', company_id: '', category: '', domain: '', lifecycle: '', kind: '' };
const size = { by: 'Revenue' }, mapFor = { company_id: '' };
const filters = { q: '', group: '', company_type: '', ownership_category: '', sector: '', category: '', has: '', year: '' };

// Text always goes in as text nodes, so nothing in the data can become markup.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
const cap = s => s[0].toUpperCase() + s.slice(1);
const fmt = (v, d = 1) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const yen = v => `¥${bnText(v)} billion`;
const bnText = v => fmt(v, Math.abs(v) < 10 ? 2 : 1);
const bn = r => bnText(r.value_num / 1000);

// ---- Source details ----
function show(title, r) {
  const s = db.source[r.source_id], also = db.source[r.lifecycle_source_id ?? r.position_source_id];
  const row = (k, v) => v ? [h('dt', {}, k), h('dd', {}, v)] : [];
  detail.replaceChildren(
    h('h2', {}, title),
    h('dl', {},
      row('Status', r.status === 'N/A' ? `N/A: ${r.na_reason}` : cap(r.status ?? 'published')),
      row('Period', [r.period_label ?? r.as_of, r.period_start && r.period_end && r.period_label !== r.period_end ? `(${r.period_start} to ${r.period_end})` : ''].join(' ').trim()),
      row('Unit', r.unit === 'JPY million' ? 'Shown in billions of yen; stored in millions of yen' : r.unit),
      row('Basis', r.basis), row('System status', r.lifecycle && `${r.lifecycle}. ${r.lifecycle_basis}`), row('Map position', r.position_basis), row('Tax', r.tax_basis), row('Note', r.footnote),
      row('Source', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title)),
      also && also !== s ? row(r.lifecycle ? 'Status source' : 'Position source', h('a', { href: also.url, target: '_blank', rel: 'noopener' }, also.title)) : [],
      row('Where', r.location), row('Published', s.published + (s.date_note ? ` (${s.date_note.toLowerCase()})` : '')),
      row('Checked', s.checked), row('Source type', s.source_type),
      row('Second check', { matched: 'Read again and matched', 'not repeated': 'Read once' }[r.second_check])),
    h('div', { class: 'head' }, h('button', { class: 'btn', onclick: () => detail.close() }, 'Close'), r.company_id ? h('a', { href: `#company-${r.company_id}`, onclick: () => detail.close() }, 'Open company page') : null));
  detail.showModal();
}
detail.addEventListener('click', e => { if (e.target === detail) detail.close(); });
const val = (text, title, r) => h('button', { class: r.status === 'N/A' ? 'val na' : 'val', onclick: () => show(title, r) }, r.status === 'N/A' ? 'N/A' : text);
// No row at all: nobody has looked for this figure yet, which is different from N/A.
const blank = () => h('span', { class: 'soft small' }, 'Not collected');
const src = r => h('a', { href: db.source[r.source_id].url, target: '_blank', rel: 'noopener' }, 'source');

function download(name, rows, joined = true) {
  const text = toCSV(joined ? withSources(db, rows) : rows);
  if (window.saveFile) return window.saveFile(`${name}.csv`, text);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  h('a', { href: url, download: `${name}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvBtn = (name, rows, label = 'Download CSV') => h('button', { class: 'btn', onclick: () => download(name, typeof rows === 'function' ? rows() : rows) }, label);

function table(cols, rows) {
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, cols.map(c => h('th', { class: c.n ? 'n' : undefined, scope: 'col' }, c.t)))),
    h('tbody', {}, rows.map(r => h('tr', {}, cols.map(c => { const v = c.f(r); return h('td', { class: c.n ? 'n' : /^\d{4}-\d\d-\d\d$/.test(v) ? 'd' : undefined }, v); }))))));
}

// ---- Lookups ----
const has = r => r.status !== 'N/A';
const factsOf = (id, measure) => db.facts.filter(f => f.company_id === id && f.measure === measure && f.basis !== 'as first reported');
const years = () => [...new Set(db.facts.filter(f => f.measure === 'Revenue').map(f => f.period_label))].sort();
const at = (id, measure, year) => factsOf(id, measure).find(f => f.period_label === year);
const latest = (id, measure) => factsOf(id, measure).filter(has).sort((a, b) => a.period_label < b.period_label ? 1 : -1)[0];
const pick = (id, measure) => filters.year ? at(id, measure, filters.year) : latest(id, measure) ?? factsOf(id, measure).at(-1);
const rowsFor = (id, field) => db[FIELDS[field].file].filter(r => r.company_id === id && FIELDS[field].test(r));
const link = c => h('a', { href: `#company-${c.company_id}`, class: 'co' }, c.name_en);

const active = id => db.platforms.filter(p => p.company_id === id && p.lifecycle === 'Active');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const newest = (id, m) => latest(id, m) ?? factsOf(id, m).at(-1);
const labelled = (name, el) => h('label', {}, name, el);
function select(state, key, opts, any, draw) {
  const el = h('select', { id: `f-${key}`, onchange: e => { state[key] = e.target.value; draw(); } }, any ? h('option', { value: '' }, any) : null,
    opts.map(o => Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, cap(o))));
  el.value = state[key];
  return el;
}

// ---- Shared visuals ----
function sizes() {
  const out = h('div');
  const draw = () => {
    const rows = db.companies.map(c => ({ c, r: newest(c.company_id, size.by) }));
    const open = x => () => show(`${x.c.name_en}: ${size.by}`, x.r);
    const box = (group, name, w) => {
      const list = rows.filter(x => x.c.group === group && x.r && has(x.r) && +x.r.value_num > 0);
      const sum = list.reduce((a, x) => a + +x.r.value_num, 0) / 1000;
      return h('div', {}, h('h3', {}, `${name}: ${list.length ? `${yen(sum)} in total` : 'none reported'}`),
        list.length ? treemap(list.map(x => ({ name: x.c.name_en, value: +x.r.value_num / 1000, period: x.r.period_label, open: open(x) })), `${name} by ${size.by.toLowerCase()}`, innerWidth < 860 ? 320 : w, innerWidth < 860 ? 200 : 300, x => `${yen(x.value)}, ${x.period}`) : null);
    };
    const missing = rows.filter(x => !x.r || !has(x.r));
    out.replaceChildren(
      h('div', { class: 'split' }, box('Established', 'Established', 700), box('Startup', 'Startups', 300)),
      h('p', { class: 'soft small', style: 'margin-top:10px' }, 'Bigger box, bigger figure. Each group has its own scale, so do not compare box sizes between the two groups. Latest published year; fiscal years differ.'),
      missing.length ? h('div', {}, h('h3', {}, 'Not reported, so not drawn'), h('div', { class: 'chips' }, missing.map(x => h('button', { onclick: x.r ? open(x) : () => { location.hash = `company-${x.c.company_id}`; } }, `${x.c.name_en} (${x.c.group.toLowerCase()})`)))) : '',
      h('p', { class: 'note' }, 'Private companies and startups often do not report revenue. They may be underrepresented here, and their figures are not reported rather than zero.'));
  };
  draw();
  return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Companies by size'), h('div', { class: 'filters', style: 'margin:0' }, labelled('Size boxes by', select(size, 'by', [['Revenue', 'Company revenue'], ['Sales to Ministry of Defense', 'Sales to Ministry of Defense']], '', draw)))), out);
}
// Active systems counted once each, whatever the number of units built.
function tally(rows, key) {
  const n = {};
  for (const p of rows) {
    if (p.lifecycle !== 'Active' && p.lifecycle !== 'Status not stated') continue;
    n[p[key]] ??= { value: 0, extra: 0 };
    n[p[key]][p.lifecycle === 'Active' ? 'value' : 'extra'] += 1;
  }
  return Object.entries(n).sort((a, b) => b[1].value - a[1].value || b[1].extra - a[1].extra);
}
const countKey = () => h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Active'), h('span', {}, h('i', { class: 'sq open' }), 'Listed by the company, status not stated'));
const byCategory = (rows, open, chosen) => h('div', {}, countKey(), countChart(tally(rows, 'category').map(([name, n]) => ({ name, ...n, dim: chosen && chosen !== name, open: () => open(name) })), 'Systems and services by category'));
const COUNTED = 'Each distinct system or service counts once. Numbers of units built are not shown. Active means a source says it is in use, in production, ordered, or a service it now runs.';
const siteKey = () => h('div', { class: 'key' }, h('span', {}, h('i', { class: 'dot' }), 'Established'), h('span', {}, h('i', { class: 'dot new' }), 'Startup'), h('span', {}, h('i', { class: 'dot plan' }), 'Planned'));
function siteRows(rows) { return rows.map(f => ({ ...f, company: db.company[f.company_id].name_en, group: db.company[f.company_id].group })); }
function openSites(list) {
  if (list.length === 1) return show(`${list[0].company}: ${list[0].site}`, list[0]);
  detail.replaceChildren(h('h2', {}, list[0].municipality), siteTable(list), h('button', { class: 'btn', onclick: () => detail.close() }, 'Close'));
  detail.showModal();
}
const siteTable = (rows, named = true) => table([...(named ? [{ t: 'Company', f: f => link(db.company[f.company_id]) }] : []),
  { t: 'Site', f: f => val(f.site, `${db.company[f.company_id].name_en}: ${f.site}`, f) }, { t: 'City or town', f: f => f.municipality }, { t: 'Activity', f: f => f.site_status === 'Planned' ? `Planned: ${f.activity.toLowerCase()}` : f.activity }], rows);
function sitesPanel() {
  const out = h('div');
  const draw = () => {
    const rows = siteRows(db.facilities.filter(f => !mapFor.company_id || f.company_id === mapFor.company_id));
    out.replaceChildren(h('div', { class: 'grid', style: 'margin-bottom:0' }, h('div', {}, siteKey(), siteMap(japan, rows, openSites)), h('div', { class: 'tall' }, siteTable(rows))));
  };
  draw();
  return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Where they build and operate'), h('div', { class: 'filters', style: 'margin:0' }, labelled('Company', select(mapFor, 'company_id', db.companies.map(c => [c.company_id, c.name_en]), 'All companies', draw)))),
    h('p', { class: 'soft small' }, 'Pins mark the city or town, not the exact address. Select a numbered pin to zoom in. These are the main sites named in filings and company pages, not every site.'), out);
}
// One bar per company for a ratio stored in the facts table.
function ratio(m, title, text, about, ids = db.companies.map(c => c.company_id)) {
  const rows = ids.map(id => ({ name: db.company[id].name_en, r: newest(id, m) })).filter(x => x.r)
    .map(x => ({ name: x.name, value: has(x.r) ? +x.r.value_num : null, none: 'N/A: no published figures', open: () => show(`${x.name}: ${m}`, x.r) })).sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  return h('div', { class: 'panel' }, h('h2', {}, title), rankBars(rows.slice(0, 12), title, r => text(r.value)), rows.length > 12 ? h('p', { class: 'small' }, `Top 12 of ${rows.length}. The rest are on the Companies page.`) : null, h('p', { class: 'soft small' }, about));
}

// ---- Overview ----
function overview() {
  const count = g => db.companies.filter(c => c.group === g).length;
  const issue = db.issues.map(i => i.issue).sort().at(-1);
  const tile = (n, t) => h('div', {}, h('b', {}, String(n)), t);
  const bars = db.companies.map(c => ({ name: c.name_en, row: newest(c.company_id, MOD) }))
    .sort((a, b) => (has(b.row) ? +b.row.value_num : -1) - (has(a.row) ? +a.row.value_num : -1));
  return [
    h('h1', {}, 'Japan’s defense industrial base'),
    h('p', { class: 'soft' }, 'Who the companies are, how big they are, what they make and where. Test version with 3 of the 36 planned companies.'),
    h('div', { class: 'tiles' }, tile(count('Established'), count('Established') === 1 ? 'established company' : 'established companies'), tile(count('Startup'), 'startups'),
      tile(db.platforms.filter(p => p.lifecycle === 'Active').length, 'active systems and services'), tile(db.facilities.filter(f => f.site_status === 'Operating').length, 'operating sites mapped')),
    sizes(),
    h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'What they make: systems by category'), h('a', { href: '#platforms' }, 'See every system')),
      h('p', { class: 'soft small' }, `${COUNTED} Select a column to see the systems.`),
      byCategory(db.platforms, name => { Object.keys(sys).forEach(k => sys[k] = ''); sys.category = name; location.hash = 'platforms'; })),
    h('div', { class: 'three' },
      ratio(MARGIN, 'Is it profitable?', v => `${fmt(v)}%`, 'Net profit as % of revenue, latest year. Below zero is a loss.'),
      ratio(BACKLOG, 'How much work is already ordered?', v => `${fmt(v)} times`, 'Order backlog divided by one year of revenue. A small company with one large contract gets a very high number.'),
      ratio(CAPEX, 'Is it investing in capacity?', v => `${fmt(v)}%`, 'Capital spending as % of revenue, latest year. Above 100% means it spent more on equipment than it earned in sales.')),
    h('p', { class: 'soft small' }, 'For Mitsubishi Heavy Industries, backlog and capital spending cover its Aircraft, Defense & Space segment, which includes civil aircraft. For Synspective they cover the whole company.'),
    sitesPanel(),
    h('div', { class: 'panel' }, h('h2', {}, 'Ministry of Defense share of company revenue, %'),
      h('p', { class: 'soft small' }, 'Latest year with a published figure. Exports and other government customers are not included.'),
      shareBars(bars.map(b => ({ name: b.name, value: has(b.row) ? +b.row.value_num : null, note: has(b.row) ? b.row.period_label : '', open: () => show(`${b.name}: ${MOD}`, b.row) })))),
    h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, `Latest report: ${monthName(issue)}`), h('a', { href: `#report-${issue}` }, 'Open report')),
      issueEvents(issue).map(eventRow)),
  ];
}

// ---- Platforms ----
function platforms() {
  const out = h('div'), uniq = k => [...new Set(db.platforms.map(p => p[k]))].sort();
  const match = (p, skip) => Object.entries(sys).every(([k, v]) => !v || k === skip || (k === 'q' ? `${p.name_en} ${p.name_ja} ${p.system_type} ${p.customer} ${p.subsidiary} ${db.company[p.company_id].name_en}`.toLowerCase().includes(v.toLowerCase()) : p[k] === v));
  const picked = () => db.platforms.filter(p => match(p));
  const pick = select(sys, 'category', uniq('category'), 'All', () => draw());
  const setCategory = name => { sys.category = sys.category === name ? '' : name; pick.value = sys.category; draw(); };
  const draw = () => {
    const rows = picked(), per = tally(rows, 'company_id'), on = rows.filter(p => p.lifecycle === 'Active').length, cats = db.platforms.filter(p => match(p, 'category'));
    out.replaceChildren(
      h('p', { class: 'soft', role: 'status' }, `${plural(rows.length, 'system or service', 'systems and services')}, ${on} active`),
      h('div', { class: 'panel' }, h('h2', {}, 'Systems by category'), h('p', { class: 'soft small' }, `${COUNTED} Select a column to filter by it, and again to clear.`), tally(cats, 'category').length ? byCategory(cats, setCategory, sys.category) : h('p', {}, 'No active or listed systems match these filters.')),
      h('div', { class: 'panel' }, h('h2', {}, `Systems by company: ${sys.category ? sys.category.toLowerCase() : 'all categories'}`),
        per.length ? countChart(per.slice(0, 15).map(([id, n]) => ({ name: db.company[id].name_en, ...n, open: () => { location.hash = `company-${id}`; } })), 'Systems by company') : h('p', {}, 'No active or listed systems match these filters.'),
        per.length > 15 ? h('p', { class: 'small' }, `Top 15 of ${per.length} companies.`) : null),
      rows.length ? systemTable(rows) : h('p', {}, 'No system matches these filters.'));
  };
  const search = h('input', { id: 'f-q', type: 'search', placeholder: 'English or 日本語', oninput: e => { sys.q = e.target.value; draw(); } });
  search.value = sys.q;
  draw();
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Platforms and services'), csvBtn('jdib-systems', picked)),
    h('div', { class: 'filters' }, labelled('Search', search), labelled('Company', select(sys, 'company_id', db.companies.map(c => [c.company_id, c.name_en]), 'All', draw)), labelled('Category', pick),
      labelled('Sector', select(sys, 'domain', SECTORS, 'All', draw)), labelled('Status', select(sys, 'lifecycle', STATUS, 'All', draw)), labelled('Kind', select(sys, 'kind', ['system', 'service'], 'All', draw)),
      h('button', { class: 'btn quiet', onclick: () => { Object.keys(sys).forEach(k => sys[k] = ''); route(); } }, 'Clear')),
    out,
  ];
}
function systemTable(rows, named = true) {
  const sorted = rows.slice().sort((a, b) => a.category.localeCompare(b.category) || STATUS.indexOf(a.lifecycle) - STATUS.indexOf(b.lifecycle) || a.name_en.localeCompare(b.name_en));
  return table([{ t: 'Category', f: p => p.category }, { t: 'System or service', f: p => [val(p.name_en, p.name_en, p), p.name_ja && p.name_ja !== p.name_en ? h('span', { class: 'ja', lang: 'ja' }, p.name_ja) : null] }, { t: 'Type', f: p => p.system_type },
    ...(named ? [{ t: 'Company', f: p => [link(db.company[p.company_id]), p.subsidiary ? h('span', { class: 'ja' }, `Built by ${p.subsidiary}`) : null] }] : []),
    { t: 'Sector', f: p => cap(p.domain) }, { t: 'Customer or user', f: p => p.customer || h('span', { class: 'soft small' }, 'Not stated') }, { t: 'Status', f: p => [p.lifecycle, h('span', { class: 'ja' }, p.lifecycle_basis)] }], sorted);
}

// ---- Companies ----
function matches(c) {
  const f = filters;
  return (!f.q || `${c.name_en} ${c.name_ja} ${c.makes}`.toLowerCase().includes(f.q.toLowerCase()))
    && ['group', 'company_type', 'ownership_category'].every(k => !f[k] || c[k] === f[k])
    && (!f.sector || c.sectors.split(';').includes(f.sector))
    && (!f.category || db.platforms.some(p => p.company_id === c.company_id && p.category === f.category))
    && (!f.has || rowsFor(c.company_id, f.has).some(r => (r.status ?? '') !== 'N/A' && (!f.year || !r.period_label || r.period_label === f.year)));
}
function companies() {
  const out = h('div');
  const uniq = k => [...new Set(db.companies.map(c => c[k]))].sort();
  const draw = () => {
    const rows = db.companies.filter(matches);
    const money = c => { const r = pick(c.company_id, 'Revenue'); return r && has(r) ? +r.value_num : -1; };
    const list = (group, title) => {
      const some = rows.filter(c => c.group === group).sort((a, b) => money(b) - money(a) || a.name_en.localeCompare(b.name_en));
      return some.length ? h('div', { class: 'panel' }, h('h2', {}, `${title} (${some.length})`), table([
        { t: 'Company', f: c => [link(c), h('span', { class: 'ja', lang: 'ja' }, c.name_ja)] },
        { t: 'Type', f: c => c.company_type },
        { t: 'Ownership', f: c => h('button', { class: 'val', onclick: () => show(`${c.name_en}: ownership`, { ...label(c), footnote: c.ownership_note }) }, c.ownership_category) },
        { t: 'Makes', f: c => c.makes },
        { t: 'Active systems, count', n: 1, f: c => h('button', { class: 'link', onclick: () => { Object.keys(sys).forEach(k => sys[k] = ''); sys.company_id = c.company_id; location.hash = 'platforms'; } }, String(active(c.company_id).length)) },
        { t: 'Revenue, ¥ billion', n: 1, f: c => cell(c, 'Revenue', bn) },
        { t: 'Ministry of Defense share, % of revenue', n: 1, f: c => cell(c, MOD, r => `${fmt(r.value_num)}%`) },
        { t: 'Included because', f: c => [`${c.inclusion_basis} `, src(c)] },
      ], some)) : '';
    };
    out.replaceChildren(h('p', { class: 'soft', role: 'status' }, `${rows.length} of ${db.companies.length} companies. Largest revenue first in each table.`),
      list('Established', 'Established players'), list('Startup', 'Newcomers'), rows.length ? '' : h('p', {}, 'No company matches these filters.'));
  };
  const cell = (c, m, f) => { const r = pick(c.company_id, m); return r ? [val(f(r), `${c.name_en}: ${m}`, r), h('span', { class: 'ja' }, r.period_label)] : blank(); };
  const sel = (key, name, opts, any = 'All') => {
    const s = h('select', { id: `f-${key}`, onchange: e => { filters[key] = e.target.value; draw(); } }, h('option', { value: '' }, any), opts.map(o => h('option', { value: o }, cap(o))));
    s.value = filters[key];
    return h('label', {}, name, s);
  };
  const search = h('input', { id: 'f-q', type: 'search', placeholder: 'English or 日本語', oninput: e => { filters.q = e.target.value; draw(); } });
  search.value = filters.q;
  const exportRows = () => db.companies.filter(matches).map(c => {
    const o = { ...c, active_systems_count: active(c.company_id).length };
    for (const [k, m] of [['revenue_jpy_million', 'Revenue'], ['ministry_of_defense_share_pct', MOD]]) {
      const r = pick(c.company_id, m), s = r && db.source[r.source_id];
      Object.assign(o, { [k]: r && has(r) ? r.value_num : 'N/A', [`${k}_period`]: r?.period_label ?? '', [`${k}_na_reason`]: r?.na_reason ?? '', [`${k}_footnote`]: r?.footnote ?? '', [`${k}_source`]: s?.url ?? '', [`${k}_source_date`]: s?.published ?? '' });
    }
    return o;
  });
  draw();
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Companies'), csvBtn('jdib-companies', exportRows)),
    h('div', { class: 'filters' }, h('label', {}, 'Search', search), sel('group', 'Group', uniq('group')), sel('company_type', 'Type', uniq('company_type')),
      sel('ownership_category', 'Ownership', uniq('ownership_category')), sel('sector', 'Sector', ['air', 'land', 'sea', 'space']), sel('category', 'Makes systems in', [...new Set(db.platforms.map(p => p.category))].sort()),
      sel('year', 'Year', years(), 'Latest available'), sel('has', 'Only companies with data for', Object.keys(FIELDS), 'Any field'),
      h('button', { class: 'btn quiet', onclick: () => { Object.keys(filters).forEach(k => filters[k] = ''); route(); } }, 'Clear')),
    out,
  ];
}
const label = c => db.facts.find(f => f.company_id === c.company_id && f.measure === 'Ownership label');

// ---- Company page ----
function company(id) {
  const c = db.company[id];
  if (!c) return [h('h1', {}, 'Company not found')];
  const ys = years().slice(-5), name = m => `${c.name_en}: ${m}`;
  const series = m => ys.map(y => { const r = at(id, m, y); return { x: y.replace('FY20', 'FY'), value: r && has(r) ? +r.value_num : null, open: r && (() => show(name(`${m}, ${y}`), r)) }; });
  const money = m => series(m).map(p => ({ ...p, value: p.value === null ? null : p.value / 1000 }));
  const any = s => s.some(p => p.value !== null);
  const none = (m) => { const r = factsOf(id, m)[0]; return h('p', {}, r ? val('', name(m), r) : blank(), ` for every year. ${r?.footnote ?? ''}`); };
  const panel = (key, title, ...kids) => h('section', { class: 'panel', id: `s-${key}` }, h('h2', {}, title), ...kids);
  const mod = series(MOD), line = series(LINE), def = money('Defense & Space revenue'), modSales = money('Sales to Ministry of Defense');
  const useLine = any(def);
  const defTitle = useLine ? 'Defense & Space revenue, ¥ billion' : 'Sales to Ministry of Defense, ¥ billion';
  const sections = [];
  const add = (key, title, file, rows, ...kids) => { sections.push([key, title]); return h('section', { class: 'panel', id: `s-${key}` }, h('div', { class: 'head' }, h('h2', {}, title), rows.length ? h('button', { class: 'btn quiet', onclick: () => download(`jdib-${id}-${file}`, rows) }, 'CSV') : null), ...kids); };
  const facts = t => db.facts.filter(f => f.company_id === id && f.topic === t);
  const of = f => db[f].filter(r => r.company_id === id);
  const finRows = [...facts('finances'), ...facts('defense finances'), ...facts('defense share')];
  const yearly = [...new Set(finRows.filter(r => ys.includes(r.period_label)).map(r => r.measure))];
  const other = finRows.filter(r => !ys.includes(r.period_label));
  const show1 = r => r.value_text || (r.unit === 'JPY million' ? `${r.value_num < 0 ? '-' : ''}${yen(Math.abs(r.value_num) / 1000)}` : r.unit === '%' ? `${fmt(r.value_num)}%` : `${Number(r.value_num).toLocaleString('en-US')} ${r.unit}`);
  const unitOf = m => { const u = finRows.find(r => r.measure === m && r.unit)?.unit ?? (/share|margin/i.test(m) ? '%' : m === BACKLOG ? 'times' : 'JPY million'); return u === 'JPY million' ? '¥ billion' : u === '%' ? (m.includes('share') || m === MARGIN ? '% of revenue' : '%') : u; };
  const firsts = finRows.filter(r => r.basis === 'as first reported');

  const body = [
    add('finances', 'Finances by year', 'finances', finRows,
      h('p', { class: 'small' }, 'Money is in billions of Japanese yen (¥ billion). ', h('span', { class: 'soft' }, c.fiscal_note)),
      table([{ t: 'Figure', f: m => m }, { t: 'Unit', f: m => h('span', { class: 'soft' }, unitOf(m)) }, ...ys.map(y => ({ t: y, n: 1, f: m => { const r = at(id, m, y); return r ? val(unitOf(m) === '¥ billion' ? bn(r) : fmt(r.value_num), name(`${m}, ${y}`), r) : blank(); } }))], yearly),
      firsts.length ? h('p', { class: 'small', style: 'margin-top:12px' }, 'FY2024 as first reported, before revenue was restated: ', firsts.flatMap((r, i) => [i ? '; ' : '', `${r.measure} `, val(show1(r), name(r.measure), r)]), '.') : null,
      other.length ? table([{ t: 'Other figures', f: r => r.measure }, { t: 'Period', f: r => r.period_label }, { t: 'Value and unit', n: 1, f: r => val(show1(r), name(r.measure), r) }], other) : null),
    add('sector', 'Defense revenue by sector', 'sectors', of('sector_shares'), h('p', { class: 'soft small' }, 'Each figure is % of the company’s defense revenue.'),
      table([{ t: 'Year', f: r => r.period_label }, ...['air', 'land', 'sea', 'space', 'unassigned'].map(k => ({ t: `${cap(k)}, %`, n: 1, f: r => r[`${k}_pct`] === '' ? val('', name(`${k} share`), { ...r, status: 'N/A', na_reason: r.na_reason || 'not disclosed' }) : val(`${r.approximate === 'yes' ? 'about ' : ''}${r[`${k}_pct`]}%`, name(`${k} share`), r) })), { t: 'Company’s own groups', f: r => r.company_groups }],
        of('sector_shares').filter(r => r.measure === 'defense revenue').sort((a, b) => a.period_label < b.period_label ? 1 : -1))),
    add('systems', 'Systems and services', 'systems', of('platforms'),
      h('p', { class: 'soft small' }, COUNTED), tally(of('platforms'), 'category').length ? byCategory(of('platforms'), name => { Object.keys(sys).forEach(k => sys[k] = ''); Object.assign(sys, { company_id: id, category: name }); location.hash = 'platforms'; }) : null,
      systemTable(of('platforms'), false)),
    add('sites', 'Facilities', 'facilities', of('facilities'), h('p', { class: 'soft small' }, 'Pins mark the city or town, not the exact address.'), h('div', { class: 'grid', style: 'margin-bottom:0' }, siteMap(japan, siteRows(of('facilities')), openSites), siteTable(of('facilities'), false))),
    add('plants', 'Plants and capabilities', 'plants', facts('plants'), plants(facts('plants'), name, show1)),
    add('contracts', 'Contracts', 'contracts', of('contracts'), h('p', { class: 'soft small' }, 'Values are in billions of Japanese yen. Contract awards are not revenue. Rows that repeat another award are marked and left out of totals.'),
      table([{ t: 'Date or year', f: r => r.award_date || r.period_label }, { t: 'Contract', f: r => [r.title, r.contract_count ? h('span', { class: 'ja' }, `${r.contract_count} contracts`) : null, r.status !== 'N/A' && r.counts_toward_total === 'no' ? h('span', { class: 'ja' }, 'Not counted in totals') : null] }, { t: 'Customer', f: r => r.customer }, { t: 'Role', f: r => cap(r.role) },
        { t: 'Value, ¥ billion', n: 1, f: r => [val(bnText(r.value_jpy_million / 1000), name(r.title), r), r.tax_basis !== 'not stated' ? h('span', { class: 'ja' }, r.tax_basis) : null] }],
        of('contracts').sort((a, b) => (a.award_date || a.period_end) < (b.award_date || b.period_end) ? 1 : -1))),
    add('people', 'Executives and board', 'people', of('people'), table([{ t: 'Name', f: r => [r.name_en, r.name_ja ? h('span', { class: 'ja', lang: 'ja' }, r.name_ja) : null] }, { t: 'Role', f: r => val(r.role, name(r.name_en), r) }, { t: 'As of', f: r => r.as_of || '' }], of('people'))),
    add('owners', 'Largest shareholders', 'shareholders', of('shareholders'), h('p', { class: 'small' }, c.ownership_note), of('shareholders').length ? table([{ t: 'Shareholder', f: r => r.holder }, { t: 'Share, % of shares', n: 1, f: r => val(`${fmt(r.percent, 2)}%`, name(r.holder), r) }, { t: 'As of', f: r => r.as_of }], of('shareholders')) : null),
    add('timeline', 'Timeline', 'timeline', of('events').filter(e => e.decision === 'include'), of('events').some(e => e.decision === 'include') ? of('events').filter(e => e.decision === 'include').sort((a, b) => a.event_date < b.event_date ? 1 : -1).map(e => eventRow(e, false)) : h('p', {}, 'No defense items found in the months covered so far.')),
  ];
  return [
    h('h1', {}, c.name_en, ' ', h('span', { lang: 'ja' }, c.name_ja)),
    h('p', { class: 'soft' }, `${c.group} · ${c.company_type} · ${c.ownership_category}`),
    h('p', {}, c.makes, '. ', src(c)),
    h('div', { class: 'jump' }, sections.map(([k, t]) => h('button', { onclick: () => document.getElementById(`s-${k}`).scrollIntoView() }, t))),
    h('div', { class: 'grid' },
      panel('rev', 'Company revenue, ¥ billion', any(money('Revenue')) ? barChart(money('Revenue'), 'Company revenue') : none('Revenue')),
      panel('def', defTitle, useLine ? h('p', { class: 'soft small' }, 'Includes space; excludes civil aircraft.') : null, any(useLine ? def : modSales) ? barChart(useLine ? def : modSales, defTitle) : none(MOD))),
    any(mod) || any(line) ? h('div', { class: 'panel' }, h('h2', {}, 'Defense share of company revenue, %'),
      any(line) ? h('div', { class: 'key' }, h('span', {}, h('i'), 'Defense & Space (calculated)'), h('span', {}, h('i', { class: 'dash' }), 'Ministry of Defense (published)')) : h('p', { class: 'soft small' }, 'Ministry of Defense sales, as published.'),
      lineChart(any(line) ? [{ points: line, color: 'var(--gold)' }, { points: mod, color: 'var(--ink)', dash: true }] : [{ points: mod, color: 'var(--gold)' }], 'Defense share of company revenue')) : null,
    glance(id, c, money, any, name, facts('plants')),
    ...body,
  ];
}
// Three quick reads on finances and capacity, using whichever figures the company publishes.
function glance(id, c, money, any, name, plantRows) {
  const card = (title, about, ...kids) => h('div', { class: 'panel' }, h('h2', {}, title), h('p', { class: 'soft small' }, about), ...kids);
  const none = (m, about) => { const r = newest(id, m); return r ? [val('', name(m), r), ` ${about}`] : blank(); };
  const profit = money('Net profit'), backlog = money('Segment order backlog'), revenue = money('Segment revenue'), out = [];
  out.push(card('Is it profitable?', 'Net profit by year, ¥ billion. Below the line is a loss.', any(profit) ? barChart(profit, 'Net profit, ¥ billion', { width: 340 }) : h('p', {}, none('Net profit', 'No published profit figures.'))));
  if (any(backlog)) out.push(card('Is there work ahead?', 'Aircraft, Defense & Space segment, ¥ billion.', h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Order backlog'), h('span', {}, h('i', { class: 'sq b' }), 'Revenue that year')),
    barChart([{ name: 'Order backlog', points: backlog, color: 'var(--gold)' }, { name: 'Revenue', points: revenue, color: 'var(--ink)' }], 'Order backlog and revenue, ¥ billion', { width: 340, digits: 0 })));
  else {
    const b = latest(id, 'Order backlog, all customers'), r = latest(id, 'Revenue'), k = newest(id, BACKLOG);
    out.push(card('Is there work ahead?', 'Order backlog beside one year of revenue, ¥ billion.', b && r ? [barChart([{ x: `Backlog, ${b.period_label}`, value: +b.value_num / 1000, open: () => show(name(b.measure), b) }, { x: `Revenue, ${r.period_label}`, value: +r.value_num / 1000, open: () => show(name('Revenue'), r) }], 'Order backlog and revenue, ¥ billion', { width: 340 }), h('p', { class: 'small' }, 'Backlog is ', val(`${fmt(k.value_num)} times`, name(BACKLOG), k), ' one year of revenue.')] : h('p', {}, none(BACKLOG, 'No published backlog.'))));
  }
  const staff = plantRows.filter(r => r.measure === 'Employees'), other = plantRows.filter(r => r.value_num && r.measure !== 'Employees' && r.measure !== 'Book value' && r.measure !== CAPEX);
  const row = r => h('div', { class: 'event' }, h('b', { style: 'font-size:22px' }, val(r.unit === 'JPY million' ? yen(r.value_num / 1000) : Number(r.value_num).toLocaleString('en-US'), name(r.measure), r)), h('span', { class: 'ja' }, `${r.measure}${r.unit === 'JPY million' || r.measure.toLowerCase().includes(r.unit) ? '' : `, ${r.unit}`}. ${cap(r.period_label)}`));
  out.push(card('What capacity does it have?', staff.length ? 'Employees by site. Whole site, not only defense.' : 'Published capacity figures.', staff.length ? rankBars(staff.slice().sort((a, b) => b.value_num - a.value_num).map(r => ({ name: r.subject.replace(/ \(.*/, ''), value: +r.value_num, open: () => show(name(`${r.subject}, employees`), r) })), 'Employees by site', r => `${r.value.toLocaleString('en-US')} people`)
    : other.length ? other.map(row) : h('p', {}, 'No manufacturing. It runs a ground station network and has not published its size.')));
  return h('div', { class: 'three' }, out);
}
function plants(rows, name, show1) {
  const sites = [...new Set(rows.filter(r => r.measure === 'Main equipment').map(r => r.subject))];
  const get = (s, m) => rows.find(r => r.subject === s && r.measure === m);
  const rest = rows.filter(r => !sites.includes(r.subject));
  const c = (s, m) => { const r = get(s, m); return r ? val(show1(r), name(`${s}, ${m.toLowerCase()}`), r) : blank(); };
  return h('div', {}, sites.length ? [h('p', { class: 'soft small' }, 'Book value and employees cover the whole site, not only defense.'), table([{ t: 'Site', f: s => s }, { t: 'Main equipment', f: s => c(s, 'Main equipment') }, { t: 'Book value, ¥ billion', n: 1, f: s => { const r = get(s, 'Book value'); return r ? val(bn(r), name(`${s}, book value`), r) : blank(); } }, { t: 'Employees, people', n: 1, f: s => { const r = get(s, 'Employees'); return r ? val(Number(r.value_num).toLocaleString('en-US'), name(`${s}, employees`), r) : blank(); } }], sites)] : [],
    rest.length ? table([{ t: 'Capability', f: r => [r.subject, r.measure].filter(Boolean).join(': ') }, { t: 'Period', f: r => r.period_label }, { t: 'Value and unit', f: r => val(show1(r), name(r.measure), r) }], rest) : []);
}

// ---- Monthly reports ----
const monthName = m => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const issueEvents = (m, d = 'include') => db.events.filter(e => e.issue === m && e.decision === d).sort((a, b) => a.event_date < b.event_date ? -1 : 1);
function eventRow(e, named = true) {
  const c = db.company[e.company_id];
  return h('div', { class: 'event' },
    h('div', {}, h('span', { class: 'soft small' }, `${e.event_date} `), e.category ? h('span', { class: 'tag' }, cap(e.category)) : null, named === false ? null : [' ', link(c)]),
    h('p', {}, h('b', {}, e.headline)), e.summary ? h('p', {}, e.summary) : null,
    h('p', { class: 'soft small' }, e.subsidiary ? `Subsidiary: ${e.subsidiary}. ` : '', `Published ${e.published_date}, `, src(e), named === 'reason' ? `. ${e.reason}` : ''));
}
function reports() {
  const cell = i => {
    const items = issueEvents(i.issue), kinds = {};
    items.forEach(e => { kinds[e.category] = (kinds[e.category] ?? 0) + 1; });
    return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, h('a', { href: `#report-${i.issue}` }, monthName(i.issue))), h('a', { href: `#report-${i.issue}` }, 'Open report')),
      h('p', { class: 'soft small' }, `${plural(items.length, 'item')}: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}.${i.status === 'test' ? ' Test issue covering three companies.' : ''}`),
      h('p', {}, i.summary),
      h('h3', {}, 'Highlights'),
      h('ul', {}, items.slice(0, 5).map(e => h('li', {}, `${e.headline}. `, h('span', { class: 'soft small' }, `${db.company[e.company_id].name_en}, ${e.event_date}, `, src(e))))),
      items.length > 5 ? h('p', { class: 'small' }, `And ${items.length - 5} more in the report.`) : null);
  };
  return [h('h1', {}, 'Monthly reports'), db.issues.slice().sort((a, b) => a.issue < b.issue ? 1 : -1).map(cell)];
}
function report(m) {
  const i = db.issues.find(x => x.issue === m);
  if (!i) return [h('h1', {}, 'Report not found')];
  const inc = issueEvents(m), late = inc.filter(e => e.event_date.slice(0, 7) < m), now = inc.filter(e => !late.includes(e)), check = issueEvents(m, 'needs check'), out = issueEvents(m, 'exclude');
  return [
    h('div', { class: 'head' }, h('h1', {}, monthName(m)), csvBtn(`jdib-report-${m}`, () => db.events.filter(e => e.issue === m))),
    h('p', { class: 'soft' }, `Items published ${i.covers_from} to ${i.covers_to}.${i.status === 'test' ? ' This is a test issue covering three companies.' : ''}`),
    i.summary ? h('p', {}, i.summary) : null,
    db.companies.filter(c => now.some(e => e.company_id === c.company_id)).map(c => h('section', { class: 'panel' }, h('h2', {}, link(c)), now.filter(e => e.company_id === c.company_id).map(e => eventRow(e, false)))),
    late.length ? h('section', { class: 'panel' }, h('h2', {}, 'Late additions'), h('p', { class: 'soft small' }, 'Older events first published this month.'), late.map(eventRow)) : null,
    check.length ? h('section', { class: 'panel' }, h('h2', {}, 'Needs check'), check.map(e => eventRow(e, 'reason'))) : null,
    i.note ? h('p', { class: 'small' }, i.note) : null,
    out.length ? h('details', {}, h('summary', {}, `${out.length} items left out, with reasons`), out.map(e => eventRow(e, 'reason'))) : null,
  ];
}

// ---- Data and sources ----
function data() {
  const about = { companies: 'names, group, type, ownership', facts: 'finances, defense share, products, plants', platforms: 'each system or service, its category, type, status and customer', facilities: 'sites with map positions', sector_shares: 'air, land, sea and space', contracts: 'awards and yearly totals', people: 'executives and board', shareholders: 'largest holders', events: 'timeline items, including those left out', sources: 'every document used', issues: 'monthly reports' };
  return [
    h('h1', {}, 'Data and sources'),
    coverage(),
    h('div', { class: 'panel' }, h('h2', {}, 'How figures are defined'), h('ul', {},
      [['Ministry of Defense share', 'sales to the ministry divided by company revenue, as published in annual reports. Used for comparisons. Companies may omit customers below 10% of sales.'],
        ['Defense & Space share', 'the company’s own Defense & Space revenue divided by company revenue. Calculated here, and it includes space.'],
        ['Active system', 'a source says it is in use, in production, ordered, or a service it now runs. “Status not stated” means the company lists it but no source found says so.'],
        ['System count', 'distinct systems and services, not units built. Different versions named separately by the company count separately.'],
        ['Sector of a system', 'where it is used from. A missile fired from an aircraft counts as air.'],
        ['Order backlog multiple', 'order backlog divided by one year of revenue. Calculated here.'],
        ['Map positions', 'the center of the city or town, from Geospatial Information Authority of Japan borders.'],
        ['Restated figures', 'charts and tables use the latest version. The figure as first reported is kept beside it.'],
        ['N/A', 'always has a reason: not disclosed, not found, source not readable, or not applicable.'],
        ['Ownership', 'based on headquarters and parent company, not on where shareholders are.'],
        ['Sector on the Companies page', 'based on what the company makes, not on its share of revenue.'],
        ['SIPRI figures', 'a third-party estimate. Information from the Stockholm International Peace Research Institute (SIPRI), sipri.org.'],
        ['EDINET filings', 'figures were selected and edited for this site from filings on EDINET.']].map(([k, v]) => h('li', {}, h('b', {}, `${k}: `), v)))),
    h('div', { class: 'panel' }, h('h2', {}, 'Download everything'), table([{ t: 'File', f: k => FILES[k] }, { t: 'Contains', f: k => about[k] }, { t: 'Rows, count', n: 1, f: k => String(db[k].length) }, { t: '', f: k => h('button', { class: 'btn quiet', onclick: () => download(`jdib-${k}`, db[k], !['sources', 'issues'].includes(k)) }, 'CSV') }], Object.keys(FILES))),
    h('div', { class: 'panel' }, h('h2', {}, `Sources (${db.sources.length})`), table([{ t: 'Document', f: s => h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title) }, { t: 'Type', f: s => cap(s.source_type) }, { t: 'Published', f: s => s.published }, { t: 'Checked', f: s => s.checked }], db.sources)),
  ];
}

function coverage() {
  const total = db.companies.length;
  const rows = Object.keys(FIELDS).map(f => ({ f, no: db.companies.filter(c => !rowsFor(c.company_id, f).some(r => r.status !== 'N/A')) }));
  const why = (c, f) => [...new Set(rowsFor(c.company_id, f).map(r => r.na_reason).filter(Boolean))].join(', ') || 'not collected yet';
  const go = f => () => { Object.keys(filters).forEach(k => filters[k] = ''); filters.has = f; location.hash = 'companies'; };
  return h('div', { class: 'panel' }, h('h2', {}, 'What is known, and what is missing'),
    h('p', {}, 'Many companies do not publish every figure, especially private ones. This table shows how complete each kind of information is, so you know which comparisons are fair.'),
    h('p', { class: 'soft small' }, `How to read it: a full bar means all ${total} companies have at least one published entry for that kind of information. A short bar means a comparison leaves companies out, and the last column names them and says why.`),
    table([{ t: 'Kind of information', f: r => r.f },
      { t: 'Companies with published information', f: r => [h('span', { class: 'meter' }, h('i', { style: `width:${(total - r.no.length) / total * 100}%` })), h('button', { class: 'link', onclick: go(r.f) }, `${total - r.no.length} of ${total} companies`)] },
      { t: 'Missing for', f: r => r.no.length ? r.no.slice(0, 5).map(c => `${c.name_en} (${why(c, r.f)})`).join('; ') + (r.no.length > 5 ? `; and ${r.no.length - 5} more` : '') : h('span', { class: 'soft' }, 'None') }], rows));
}

// ---- Routing: #overview, #companies, #platforms, #company-<id>, #reports, #report-<yyyy-mm>, #data ----
function route() {
  const hash = decodeURIComponent(location.hash.slice(1)) || 'overview';
  const [view, nav] = hash.startsWith('company-') ? [() => company(hash.slice(8)), 'companies'] : hash.startsWith('report-') ? [() => report(hash.slice(7)), 'reports'] : [{ overview, companies, platforms, reports, data }[hash] ?? overview, hash];
  main.replaceChildren(...view().flat().filter(Boolean));
  document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === `#${nav}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
try {
  [db, japan] = await Promise.all([load(), fetch('assets/japan.json').then(r => r.json())]);
  route();
  matchMedia('(max-width:860px)').addEventListener('change', route);
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
} catch (e) {
  main.replaceChildren(h('h1', {}, 'The data could not be loaded'), h('p', {}, String(e.message)));
}

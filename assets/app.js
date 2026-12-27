import { FILES, load, toCSV, withSources } from './data.js';
import { barChart, countChart, lineChart, rankBars, shareBars, siteMap, treemap } from './charts.js';

const VERSION = '0.4.1';
const SUMMARY = 'An interactive dashboard based off of open-source information to analyse Japan\'s defense industrial base (JDIB).';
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
  'Defense subsidiaries': { file: 'subsidiaries', test: () => true },
  'Facilities': { file: 'facilities', test: () => true },
  'Plants and capabilities': { file: 'facts', test: r => r.topic === 'plants' },
  'Executives and board': { file: 'people', test: () => true },
  'Shareholders': { file: 'shareholders', test: () => true },
};
let db, japan;
// One set of filters, shared by the Overview, Companies and Platforms pages.
const core = { companies: [], sector: '', category: '', group: '', hq: '' };
// Filters that belong to one page only.
const extra = { q: '', company_type: '', ownership_category: '', has: '', year: '' }, sys = { q: '', lifecycle: '', kind: '' };
const size = { by: 'Revenue' }, ken = { name: '' };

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
const yen = v => `¥${bnText(v)} billion`;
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

function download(name, rows, joined = true) {
  const text = toCSV(joined ? withSources(db, rows) : rows);
  if (window.saveFile) return window.saveFile(`${name}.csv`, text);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  h('a', { href: url, download: `${name}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvBtn = (name, rows, label = 'Download CSV') => h('button', { class: 'btn', onclick: () => download(name, typeof rows === 'function' ? rows() : rows) }, label);

// Long tables show 50 rows at a time. Columns with an s() can be sorted.
function table(cols, rows, step = 50) {
  const box = h('div');
  let shown = step, by = null, down = true;
  const empty = v => v === null || v === undefined || v === '';
  const compare = (a, b) => {
    const x = by.s(a), y = by.s(b);
    if (empty(x) || empty(y)) return empty(x) - empty(y);
    return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * (down ? -1 : 1);
  };
  const sortBy = c => { down = by === c ? !down : !!c.n; by = c; draw(); };
  const head = c => c.s && rows.length > 1 ? h('button', { class: 'sort', onclick: () => sortBy(c) }, c.t, h('span', { 'aria-hidden': 'true' }, by === c ? (down ? ' ▼' : ' ▲') : ' ↕')) : c.t;
  const cell = (c, r) => { const v = c.f(r); return h('td', { class: c.n ? 'n' : /^\d{4}-\d\d-\d\d$/.test(v) ? 'd' : undefined }, v); };
  const draw = () => {
    const list = by ? rows.slice().sort(compare) : rows;
    box.replaceChildren(h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, cols.map(c => h('th', { class: c.n ? 'n' : undefined, scope: 'col', 'aria-sort': by === c ? (down ? 'descending' : 'ascending') : undefined }, head(c))))),
      h('tbody', {}, list.slice(0, shown).map(r => h('tr', {}, cols.map(c => cell(c, r))))))),
    list.length > shown ? h('div', { class: 'more' }, `Showing ${shown} of ${list.length}. `, h('button', { class: 'btn quiet', onclick: () => { shown += step; draw(); } }, `Show ${Math.min(step, list.length - shown)} more`)) : '');
  };
  draw();
  return box;
}
// Draws the first few rows of a chart, with a button for the rest.
function expand(rows, first, make) {
  if (rows.length <= first) return make(rows);
  const box = h('div');
  const draw = all => box.replaceChildren(h('div', { class: all ? 'tall' : undefined }, make(all ? rows : rows.slice(0, first))), h('button', { class: 'btn quiet', onclick: () => draw(!all) }, all ? `Show the first ${first}` : `Show all ${rows.length}`));
  draw(false);
  return box;
}
// Companies left out of a chart because they publish nothing for it.
const absent = (list, lead) => list.length ? h('details', { class: 'absent' }, h('summary', {}, `${lead}: ${plural(list.length, 'company', 'companies')}`), h('div', { class: 'chips' }, list.map(x => h('button', { onclick: x.open }, x.name)))) : null;

// ---- Lookups ----
const has = r => r.status !== 'N/A';
const factsOf = (id, measure) => db.factsOf[`${id}|${measure}`] ?? [];
const years = () => [...new Set(db.facts.filter(f => f.measure === 'Revenue').map(f => f.period_label))].sort();
const at = (id, measure, year) => factsOf(id, measure).find(f => f.period_label === year);
const latest = (id, measure) => factsOf(id, measure).filter(has).sort((a, b) => a.period_label < b.period_label ? 1 : -1)[0];
const pick = (id, measure) => extra.year ? at(id, measure, extra.year) : latest(id, measure) ?? factsOf(id, measure).at(-1);
const rowsFor = (id, field) => db[FIELDS[field].file].filter(r => r.company_id === id && FIELDS[field].test(r));
const link = c => h('a', { href: `#company-${c.company_id}`, class: 'co' }, c.name_en);

const inState = (id, state) => db.platforms.filter(p => p.company_id === id && p.lifecycle === state).length;
const subsOf = id => db.subsidiaries.filter(x => x.company_id === id && x.status !== 'N/A');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const newest = (id, m) => latest(id, m) ?? factsOf(id, m).at(-1);
const labelled = (name, el) => h('label', {}, name, el);
function select(state, key, opts, any, draw) {
  const el = h('select', { id: `f-${key}`, onchange: e => { state[key] = e.target.value; draw(); } }, any ? h('option', { value: '' }, any) : null,
    opts.map(o => Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, cap(o))));
  el.value = state[key];
  return el;
}

// ---- Filters ----
const hqOf = c => c.hq_country === 'Japan' ? 'Japan' : 'Foreign';
const inCore = c => (!core.companies.length || core.companies.includes(c.company_id)) && (!core.group || c.group === core.group) && (!core.hq || hqOf(c) === core.hq)
  && (!core.sector || c.sectors.split(';').includes(core.sector)) && (!core.category || db.platforms.some(p => p.company_id === c.company_id && p.category === core.category));
const picked = () => db.companies.filter(inCore);
const systemsOf = list => { const ids = new Set(list.map(c => c.company_id)); return db.platforms.filter(p => ids.has(p.company_id) && (!core.sector || p.domain === core.sector) && (!core.category || p.category === core.category)); };
const uniq = (list, k) => [...new Set(list.map(r => r[k]).filter(Boolean))].sort();
const reset = (...sets) => sets.forEach(o => Object.keys(o).forEach(k => { o[k] = Array.isArray(o[k]) ? [] : ''; }));
function only(o) { reset(core, extra, sys); Object.assign(core, o); }
// A searchable checklist, so it still works with hundreds of companies.
function companyPicker(draw) {
  const head = h('summary', {}), list = h('div', { class: 'options' });
  const name = () => { head.textContent = !core.companies.length ? 'All companies' : core.companies.length === 1 ? db.company[core.companies[0]].name_en : `${core.companies.length} companies`; };
  const on = c => core.companies.includes(c.company_id);
  const rows = q => {
    const hit = db.companies.filter(c => `${c.name_en} ${c.name_ja} ${subsOf(c.company_id).map(x => `${x.name_en} ${x.name_ja}`).join(' ')}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => on(b) - on(a) || a.name_en.localeCompare(b.name_en));
    list.replaceChildren(...hit.slice(0, 60).map(c => {
      const box = h('input', { type: 'checkbox', onchange: e => { core.companies = e.target.checked ? [...core.companies, c.company_id] : core.companies.filter(i => i !== c.company_id); name(); draw(); } });
      box.checked = on(c);
      return h('label', {}, box, c.name_en);
    }), hit.length > 60 ? h('p', { class: 'small soft' }, `${hit.length - 60} more. Type to narrow the list.`) : hit.length ? '' : h('p', { class: 'small' }, 'No match.'));
  };
  const search = h('input', { type: 'search', placeholder: 'English or 日本語', 'aria-label': 'Find a company', oninput: e => rows(e.target.value) });
  name(); rows('');
  return h('details', { class: 'picker', id: 'f-companies' }, head, h('div', { class: 'pop' }, search, list, h('button', { class: 'btn quiet', onclick: () => { core.companies = []; name(); rows(search.value = ''); draw(); } }, 'Show all companies')));
}
document.addEventListener('click', e => document.querySelectorAll('.picker[open]').forEach(d => { if (e.target.isConnected && !d.contains(e.target)) d.open = false; }));
function filterBar(draw, more = [], own = {}) {
  const n = test => db.companies.filter(test).length;
  return h('div', { class: 'filters', role: 'group', 'aria-label': 'Filters' },
    h('div', { class: 'field' }, 'Company', companyPicker(draw)),
    labelled('Sector', select(core, 'sector', SECTORS, 'All', draw)),
    labelled('Platform type', select(core, 'category', uniq(db.platforms, 'category'), 'All', draw)),
    labelled('Category', select(core, 'group', [['Established', `Established (${n(c => c.group === 'Established')})`], ['Startup', `Startup or newcomer (${n(c => c.group === 'Startup')})`]], 'All', draw)),
    labelled('Headquarters', select(core, 'hq', ['Japan', 'Foreign'].map(v => [v, `${v} (${n(c => hqOf(c) === v)})`]), 'All', draw)),
    ...more, h('button', { class: 'btn quiet', onclick: () => { reset(core, own); route(); } }, 'Clear'));
}

// ---- Shared visuals ----
const go = c => { location.hash = `company-${c.company_id}`; };
function popup(title, ...kids) {
  detail.replaceChildren(h('h2', {}, title), ...kids, h('button', { class: 'btn', onclick: () => detail.close() }, 'Close'));
  detail.showModal();
}
// Each company with its newest figure, and what selecting it opens.
const newestFor = (list, m) => list.map(c => { const r = newest(c.company_id, m); return { c, r, name: c.name_en, known: !!r && has(r), value: r && has(r) ? +r.value_num : null, open: () => r ? show(`${c.name_en}: ${m}`, r) : go(c) }; });
function sizes(list) {
  const out = h('div'), phone = innerWidth < 860;
  const draw = () => {
    const rows = newestFor(list, size.by);
    const groups = [['Established', 'Established'], ['Startup', 'Startups and newcomers']].filter(([g]) => list.some(c => c.group === g));
    // Only as many boxes as can carry a readable name. The rest are one line that opens a table.
    const most = phone ? 8 : groups.length > 1 ? 12 : 24;
    const box = (group, name) => {
      const some = rows.filter(x => x.c.group === group && x.value > 0).sort((a, b) => b.value - a.value), rest = some.slice(most);
      const sum = a => a.reduce((t, x) => t + x.value, 0) / 1000;
      const items = some.slice(0, most).map(x => ({ name: x.name, value: x.value / 1000, note: x.r.period_label, open: x.open }));
      return h('div', {}, h('h3', {}, `${name}: ${some.length ? `${yen(sum(some))} across ${plural(some.length, 'company', 'companies')}` : 'none reported'}`),
        items.length ? treemap(items, `${name} by ${size.by.toLowerCase()}`, phone ? 320 : groups.length > 1 ? 540 : 1100, phone ? 260 : 340, x => `${yen(x.value)}, ${x.note}`) : null,
        rest.length ? h('p', { class: 'small', style: 'margin-top:8px' }, `The ${most} largest are drawn. `, h('button', { class: 'link', onclick: () => popup(`${name}: all ${some.length}`, table([{ t: 'Company', f: x => link(x.c) }, { t: `${size.by}, ¥\u00a0billion`, n: 1, f: x => val(bn(x.r), x.name, x.r) }], some)) }, `${rest.length} more companies`), ` add ${yen(sum(rest))}.`) : null);
    };
    out.replaceChildren(
      h('div', { class: groups.length > 1 ? 'halves' : undefined }, groups.map(g => box(...g))),
      h('p', { class: 'soft small', style: 'margin-top:10px' }, 'Bigger box, bigger figure. Each group has its own scale, so do not compare box sizes between the two groups. Latest published year; fiscal years differ. Select a box for its source.'),
      absent(rows.filter(x => !x.known), 'Not reported, so not drawn') ?? '',
      h('p', { class: 'note' }, 'Private companies and startups often do not report revenue. They may be underrepresented here, and their figures are not reported rather than zero.'));
  };
  draw();
  return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Companies by size'), h('div', { class: 'filters', style: 'margin:0' }, labelled('Size boxes by', select(size, 'by', [['Revenue', 'Company revenue'], ['Sales to Ministry of Defense', 'Sales to Ministry of Defense']], '', draw)))), out);
}
// Active systems counted once each, whatever the number of units built.
function tally(rows, key) {
  const n = {};
  for (const p of rows) {
    if (p.lifecycle === 'Ended') continue;
    n[p[key]] ??= { value: 0, dev: 0, extra: 0 };
    n[p[key]][{ Active: 'value', 'In development': 'dev' }[p.lifecycle] ?? 'extra'] += 1;
  }
  return Object.entries(n).sort((a, b) => b[1].value - a[1].value || b[1].dev - a[1].dev || b[1].extra - a[1].extra);
}
const countKey = () => h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Active'), h('span', {}, h('i', { class: 'sq b' }), 'In development'), h('span', {}, h('i', { class: 'sq open' }), 'Listed by the company, status not stated'));
const byCategory = (rows, open) => h('div', {}, countKey(), expand(tally(rows, 'category'), 12, some => countChart(some.map(([name, n]) => ({ name, ...n, open: () => open(name) })), 'Systems and services by platform type')));
const COUNTED = 'Each distinct system or service counts once. Numbers of units built are not shown. Active means a source says it is in use, in production, ordered, or a service it now runs. In development includes demonstrations and research contracts.';
const siteKey = () => h('div', { class: 'key' }, h('span', {}, h('i', { class: 'dot' }), 'Established'), h('span', {}, h('i', { class: 'dot new' }), 'Startup or newcomer'), h('span', {}, h('i', { class: 'dot plan' }), 'Planned'));
function siteRows(rows) { return rows.map(f => ({ ...f, company: db.company[f.company_id].name_en, group: db.company[f.company_id].group })); }
function openSites(list) {
  if (list.length === 1) return show(`${list[0].company}: ${list[0].site}`, list[0]);
  popup(`${list[0].municipality}, ${list[0].prefecture}`, siteTable(list));
}
const siteTable = (rows, named = true) => table([...(named ? [{ t: 'Company', s: f => db.company[f.company_id].name_en, f: f => link(db.company[f.company_id]) }] : []),
  { t: 'Site', s: f => f.site, f: f => val(f.site, `${db.company[f.company_id].name_en}: ${f.site}`, f) }, { t: 'City or town', s: f => f.municipality, f: f => f.municipality },
  { t: 'Prefecture', s: f => f.prefecture, f: f => [f.prefecture, h('span', { class: 'ja', lang: 'ja' }, f.prefecture_ja)] },
  { t: 'Activity', f: f => f.site_status === 'Planned' ? `Planned: ${f.activity[0].toLowerCase()}${f.activity.slice(1)}` : f.activity }], rows, 25);
function sitesPanel(list) {
  const out = h('div'), ids = new Set(list.map(c => c.company_id)), all = siteRows(db.facilities.filter(f => ids.has(f.company_id)));
  const names = uniq(all, 'prefecture');
  if (!names.includes(ken.name)) ken.name = '';
  const draw = () => {
    const rows = all.filter(f => !ken.name || f.prefecture === ken.name);
    out.replaceChildren(h('div', { class: 'grid', style: 'margin-bottom:0' }, h('div', {}, siteKey(), siteMap(japan, rows, openSites, ken.name)), h('div', { class: 'tall' }, rows.length ? siteTable(rows) : 'No sites found for these companies.')));
  };
  draw();
  return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Where they build and operate'), h('div', { class: 'filters', style: 'margin:0' }, labelled('Prefecture (ken)', select(ken, 'name', names.map(k => [k, `${k} (${all.filter(f => f.prefecture === k).length})`]), 'All Japan', draw)))),
    h('p', { class: 'soft small' }, 'Pins mark the city or town, not the exact address. Select a numbered pin to zoom in. These are the main sites in Japan named in filings and company pages, not every site.'), out);
}
// One bar per company for a ratio stored in the facts table.
function ratio(list, m, title, text, about) {
  const rows = newestFor(list, m), known = rows.filter(x => x.known).sort((a, b) => b.value - a.value);
  return h('div', { class: 'panel' }, h('h2', {}, title), h('p', { class: 'soft small' }, about),
    known.length ? expand(known, 8, some => rankBars(some, title, r => text(r.value))) : h('p', {}, 'No published figures for these companies.'),
    absent(rows.filter(x => !x.known), 'No published figure'));
}

// ---- Overview ----
function overview() {
  const out = h('div'), issue = db.issues.map(i => i.issue).sort().at(-1);
  const tile = (n, one, many) => h('div', {}, h('b', {}, String(n)), n === 1 ? one : many);
  const draw = () => {
    const list = picked(), systems = systemsOf(list), ids = new Set(list.map(c => c.company_id)), count = g => list.filter(c => c.group === g).length;
    if (!list.length) return out.replaceChildren(h('p', { role: 'status' }, 'No company matches these filters.'));
    const shares = newestFor(list, MOD), known = shares.filter(x => x.known).sort((a, b) => b.value - a.value), news = issueEvents(issue).filter(e => ids.has(e.company_id));
    out.replaceChildren(
      h('div', { class: 'tiles', role: 'status' }, tile(count('Established'), 'established company', 'established companies'), tile(count('Startup'), 'startup or newcomer', 'startups and newcomers'),
        tile(systems.filter(p => p.lifecycle === 'Active').length, 'active system or service', 'active systems and services'), tile(systems.filter(p => p.lifecycle === 'In development').length, 'system in development', 'systems in development'), tile(db.facilities.filter(f => ids.has(f.company_id) && f.site_status === 'Operating').length, 'operating site mapped', 'operating sites mapped')),
      sizes(list),
      h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'What they make: systems by platform type'), h('a', { href: '#platforms' }, 'See every system')),
        h('p', { class: 'soft small' }, `${COUNTED} Select a column to see the systems.`),
        tally(systems, 'category').length ? byCategory(systems, name => { core.category = name; location.hash = 'platforms'; }) : h('p', {}, 'No systems match these filters.')),
      h('div', { class: 'three' },
        ratio(list, MARGIN, 'Is it profitable?', v => `${fmt(v)}%`, 'Net profit as % of revenue, latest year. Below zero is a loss.'),
        ratio(list, BACKLOG, 'How much work is already ordered?', v => `${fmt(v)} times`, 'Order backlog divided by one year of revenue. A small company with one large contract gets a very high number.'),
        ratio(list, CAPEX, 'Is it investing in capacity?', v => `${fmt(v)}%`, 'Capital spending as % of revenue, latest year. Above 100% means it spent more than it earned in sales.')),
      h('p', { class: 'soft small' }, 'For the large manufacturers, backlog and capital spending cover the business segment that contains defense, where one is published. Select a bar to see what a figure covers.'),
      sitesPanel(list),
      h('div', { class: 'panel' }, h('h2', {}, 'Ministry of Defense share of company revenue, %'),
        h('p', { class: 'soft small' }, 'Latest year with a published figure. Exports and other government customers are not included.'),
        known.length ? expand(known, 10, some => shareBars(some.map(x => ({ ...x, note: x.r.period_label })))) : h('p', {}, 'No published figures for these companies.'),
        absent(shares.filter(x => !x.known), 'No published figure') ?? ''),
      h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, `Latest report: ${monthName(issue)}`), h('a', { href: `#report-${issue}` }, 'Open report')),
        news.length ? news.slice(0, 5).map(e => eventRow(e)) : h('p', {}, 'No items for these companies.'), news.length > 5 ? h('p', { class: 'small' }, `${news.length - 5} more in the report.`) : null));
  };
  draw();
  return [h('h1', {}, 'Magpie JDIB Tracker'), h('p', { class: 'lead' }, SUMMARY), filterBar(draw), out];
}

// ---- Platforms ----
function platforms() {
  const out = h('div');
  const rowsNow = () => systemsOf(picked()).filter(p => (!sys.lifecycle || p.lifecycle === sys.lifecycle) && (!sys.kind || p.kind === sys.kind)
    && (!sys.q || `${p.name_en} ${p.name_ja} ${p.system_type} ${p.customer} ${p.subsidiary} ${db.company[p.company_id].name_en}`.toLowerCase().includes(sys.q.toLowerCase())));
  const draw = () => {
    const rows = rowsNow(), per = tally(rows, 'company_id'), nothing = () => h('p', {}, 'No systems match these filters.');
    out.replaceChildren(
      h('p', { class: 'soft', role: 'status' }, `${plural(rows.length, 'system or service', 'systems and services')}, ${rows.filter(p => p.lifecycle === 'Active').length} active, ${rows.filter(p => p.lifecycle === 'In development').length} in development`),
      h('div', { class: 'panel' }, h('h2', {}, 'Systems by platform type'), h('p', { class: 'soft small' }, `${COUNTED} Select a column to filter by it, and again to clear.`),
        tally(rows, 'category').length ? byCategory(rows, name => { core.category = core.category === name ? '' : name; route(); }) : nothing()),
      h('div', { class: 'panel' }, h('h2', {}, `Systems by company: ${core.category ? core.category.toLowerCase() : 'all platform types'}`),
        per.length ? expand(per, 15, some => countChart(some.map(([id, n]) => ({ name: db.company[id].name_en, ...n, open: () => go(db.company[id]) })), 'Systems by company')) : nothing()),
      rows.length ? systemTable(rows) : h('p', {}, 'No system matches these filters.'));
  };
  const search = h('input', { id: 'f-q', type: 'search', placeholder: 'English or 日本語', oninput: e => { sys.q = e.target.value; draw(); } });
  search.value = sys.q;
  draw();
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Platforms and services'), csvBtn('jdib-systems', rowsNow)),
    filterBar(draw, [labelled('Status', select(sys, 'lifecycle', STATUS, 'All', draw)), labelled('Kind', select(sys, 'kind', ['system', 'service'], 'All', draw)), labelled('Search systems', search)], sys),
    out,
  ];
}
function systemTable(rows, named = true, sub = false) {
  const sorted = rows.slice().sort((a, b) => a.category.localeCompare(b.category) || STATUS.indexOf(a.lifecycle) - STATUS.indexOf(b.lifecycle) || a.name_en.localeCompare(b.name_en));
  return table([{ t: 'Platform type', s: p => p.category, f: p => p.category }, { t: 'System or service', s: p => p.name_en, f: p => [val(p.name_en, p.name_en, p), p.name_ja && p.name_ja !== p.name_en ? h('span', { class: 'ja', lang: 'ja' }, p.name_ja) : null, sub && p.subsidiary ? h('span', { class: 'ja' }, `By ${p.subsidiary}`) : null] }, { t: 'Description', f: p => p.system_type },
    ...(named ? [{ t: 'Company', s: p => db.company[p.company_id].name_en, f: p => [link(db.company[p.company_id]), p.subsidiary ? h('span', { class: 'ja' }, `By ${p.subsidiary}`) : null] }] : []),
    { t: 'Sector', s: p => p.domain, f: p => cap(p.domain) }, { t: 'Customer or user', s: p => p.customer, f: p => p.customer || h('span', { class: 'soft small' }, 'Not stated') }, { t: 'Status', s: p => p.lifecycle, f: p => [p.lifecycle, h('span', { class: 'ja' }, p.lifecycle_basis)] }], sorted);
}

// ---- Companies ----
function matches(c) {
  const f = extra;
  return inCore(c) && (!f.q || `${c.name_en} ${c.name_ja} ${c.makes} ${subsOf(c.company_id).map(x => `${x.name_en} ${x.name_ja}`).join(' ')}`.toLowerCase().includes(f.q.toLowerCase()))
    && ['company_type', 'ownership_category'].every(k => !f[k] || c[k] === f[k])
    && (!f.has || rowsFor(c.company_id, f.has).some(r => (r.status ?? '') !== 'N/A' && (!f.year || !r.period_label || r.period_label === f.year)));
}
const why = c => val(c.inclusion_basis, `${c.name_en}: why it is included`, { company_id: c.company_id, source_id: c.source_id, footnote: c.inclusion_basis });
function companies() {
  const out = h('div');
  const figure = (c, m) => { const r = pick(c.company_id, m); return r && has(r) ? +r.value_num : null; };
  const cell = (c, m, f) => { const r = pick(c.company_id, m); return r ? [val(f(r), `${c.name_en}: ${m}`, r), h('span', { class: 'ja' }, r.period_label)] : blank(); };
  const rowsNow = () => db.companies.filter(matches).sort((a, b) => (figure(b, 'Revenue') ?? -1) - (figure(a, 'Revenue') ?? -1) || a.name_en.localeCompare(b.name_en));
  const draw = () => {
    const rows = rowsNow();
    out.replaceChildren(h('p', { class: 'soft', role: 'status' }, `${rows.length} of ${db.companies.length} companies. Select a heading to sort.`),
      rows.length ? h('div', { class: 'panel' }, table([
        { t: 'Company', s: c => c.name_en, f: c => [link(c), h('span', { class: 'ja', lang: 'ja' }, c.name_ja), subsOf(c.company_id).length ? h('span', { class: 'ja' }, `Includes ${subsOf(c.company_id).map(x => x.name_en).join(', ')}`) : null] },
        { t: 'Category', s: c => c.group, f: c => c.group },
        { t: 'Type', s: c => c.company_type, f: c => c.company_type },
        { t: 'Ownership', s: c => c.ownership_category, f: c => h('button', { class: 'val', onclick: () => show(`${c.name_en}: ownership`, { ...label(c), footnote: c.ownership_note }) }, c.ownership_category) },
        { t: 'Makes', f: c => c.makes },
        ...[['Active', 'Active systems, count'], ['In development', 'Systems in development, count'], ['Status not stated', 'Listed by the company, status not stated, count']].map(([k, t]) => ({ t, n: 1, s: c => inState(c.company_id, k),
          f: c => { const n = inState(c.company_id, k); return n ? h('button', { class: 'link', 'aria-label': `${c.name_en}: ${n}, ${k.toLowerCase()}`, onclick: () => { only({ companies: [c.company_id] }); sys.lifecycle = k; location.hash = 'platforms'; } }, String(n)) : '0'; } })),
        { t: 'Revenue, ¥\u00a0billion', n: 1, s: c => figure(c, 'Revenue'), f: c => cell(c, 'Revenue', bn) },
        { t: 'Ministry of Defense share, % of revenue', n: 1, s: c => figure(c, MOD), f: c => cell(c, MOD, r => `${fmt(r.value_num)}%`) },
        { t: 'Why it is included', f: why },
      ], rows)) : h('p', {}, 'No company matches these filters.'));
  };
  const search = h('input', { id: 'f-q', type: 'search', placeholder: 'English or 日本語', oninput: e => { extra.q = e.target.value; draw(); } });
  search.value = extra.q;
  const exportRows = () => rowsNow().map(c => {
    const o = { ...c, active_systems_count: inState(c.company_id, 'Active'), in_development_systems_count: inState(c.company_id, 'In development'), status_not_stated_systems_count: inState(c.company_id, 'Status not stated'), defense_subsidiaries: subsOf(c.company_id).map(x => x.name_en).join('; ') };
    for (const [k, m] of [['revenue_jpy_million', 'Revenue'], ['ministry_of_defense_share_pct', MOD]]) {
      const r = pick(c.company_id, m), s = r && db.source[r.source_id];
      Object.assign(o, { [k]: r && has(r) ? r.value_num : 'N/A', [`${k}_period`]: r?.period_label ?? '', [`${k}_na_reason`]: r?.na_reason ?? '', [`${k}_footnote`]: r?.footnote ?? '', [`${k}_source`]: s?.url ?? '', [`${k}_source_date`]: s?.published ?? '' });
    }
    return o;
  });
  draw();
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Companies'), csvBtn('jdib-companies', exportRows)),
    filterBar(draw, [labelled('Type', select(extra, 'company_type', uniq(db.companies, 'company_type'), 'All', draw)), labelled('Ownership', select(extra, 'ownership_category', uniq(db.companies, 'ownership_category'), 'All', draw)),
      labelled('Year', select(extra, 'year', years(), 'Latest available', draw)), labelled('Has data for', select(extra, 'has', Object.keys(FIELDS), 'Anything', draw)), labelled('Search companies', search)], extra),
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
  const line1 = factsOf(id, 'Defense & Space revenue')[0], lineName = line1?.subject || 'Defense & Space';
  const defTitle = useLine ? `${lineName} revenue, ¥ billion` : 'Sales to Ministry of Defense, ¥ billion';
  const sections = [];
  const add = (key, title, file, rows, ...kids) => { sections.push([key, title]); return h('section', { class: 'panel', id: `s-${key}` }, h('div', { class: 'head' }, h('h2', {}, title), rows.length ? h('button', { class: 'btn quiet', onclick: () => download(`jdib-${id}-${file}`, rows) }, 'CSV') : null), ...kids); };
  const facts = t => db.facts.filter(f => f.company_id === id && f.topic === t);
  const of = f => db[f].filter(r => r.company_id === id);
  const finRows = [...facts('finances'), ...facts('defense finances'), ...facts('defense share')];
  const yearly = [...new Set(finRows.filter(r => ys.includes(r.period_label)).map(r => r.measure))];
  const other = finRows.filter(r => !ys.includes(r.period_label));
  const show1 = r => r.value_text || (r.unit === 'JPY million' ? `${r.value_num < 0 ? '-' : ''}${yen(Math.abs(r.value_num) / 1000)}` : r.unit === '%' ? `${fmt(r.value_num)}%` : `${Number(r.value_num).toLocaleString('en-US')} ${r.unit}`);
  const unitOf = m => { const u = finRows.find(r => r.measure === m && r.unit)?.unit ?? (/share|margin/i.test(m) ? '%' : m === BACKLOG ? 'times' : 'JPY million'); return u === 'JPY million' ? '¥ billion' : u === '%' ? (m.includes('share') || m === MARGIN ? '% of revenue' : '%') : u; };
  const firsts = finRows.filter(r => r.basis === 'as first reported');

  const body = [
    add('finances', 'Finances by year', 'finances', finRows,
      h('p', { class: 'small' }, 'Money is in billions of Japanese yen (¥ billion). ', h('span', { class: 'soft' }, c.fiscal_note)),
      table([{ t: 'Figure', f: m => m }, { t: 'Unit', f: m => h('span', { class: 'soft' }, unitOf(m)) }, ...ys.map(y => ({ t: y, n: 1, f: m => { const r = at(id, m, y); return r ? val(unitOf(m) === '¥ billion' ? bn(r) : fmt(r.value_num), name(`${m}, ${y}`), r) : blank(); } }))], yearly),
      firsts.length ? h('p', { class: 'small', style: 'margin-top:12px' }, 'FY2024 as first reported, before revenue was restated: ', firsts.flatMap((r, i) => [i ? '; ' : '', `${r.measure} `, val(show1(r), name(r.measure), r)]), '.') : null,
      other.length ? table([{ t: 'Other figures', f: r => r.measure }, { t: 'Period', f: r => r.period_label }, { t: 'Value and unit', n: 1, f: r => val(show1(r), name(r.measure), r) }], other) : null),
    add('sector', 'Defense revenue by sector', 'sectors', of('sector_shares'), h('p', { class: 'soft small' }, 'Each figure is % of the company’s defense revenue.'),
      table([{ t: 'Year', f: r => r.period_label }, ...['air', 'land', 'sea', 'space', 'unassigned'].map(k => ({ t: `${cap(k)}, %`, n: 1, f: r => r[`${k}_pct`] === '' ? val('', name(`${k} share`), { ...r, status: 'N/A', na_reason: r.na_reason || 'not disclosed' }) : val(`${r.approximate === 'yes' ? 'about ' : ''}${r[`${k}_pct`]}%`, name(`${k} share`), r) })), { t: 'Company’s own groups', f: r => r.company_groups }],
        of('sector_shares').filter(r => r.measure === 'defense revenue').sort((a, b) => a.period_label < b.period_label ? 1 : -1))),
    add('subsidiaries', 'Defense subsidiaries', 'subsidiaries', of('subsidiaries'), subsidiaries(id, name)),
    add('systems', 'Systems and services', 'systems', of('platforms'),
      h('p', { class: 'soft small' }, COUNTED), tally(of('platforms'), 'category').length ? byCategory(of('platforms'), name => { only({ companies: [id], category: name }); location.hash = 'platforms'; }) : null,
      systemTable(of('platforms'), false, true)),
    add('sites', 'Facilities', 'facilities', of('facilities'), h('p', { class: 'soft small' }, 'Pins mark the city or town, not the exact address.'), h('div', { class: 'grid', style: 'margin-bottom:0' }, siteMap(japan, siteRows(of('facilities')), openSites), of('facilities').length ? siteTable(of('facilities'), false) : h('p', {}, 'No named site in Japan found in the sources read so far.'))),
    add('plants', 'Plants and capabilities', 'plants', facts('plants'), plants(facts('plants'), name, show1)),
    add('contracts', 'Contracts', 'contracts', of('contracts'), h('p', { class: 'soft small' }, 'Values are in billions of Japanese yen. Contract awards are not revenue. Rows that repeat another award are marked and left out of totals.'),
      table([{ t: 'Date or year', f: r => r.award_date || r.period_label }, { t: 'Contract', f: r => [r.title, r.subsidiary ? h('span', { class: 'ja' }, `By ${r.subsidiary}`) : null, r.contract_count ? h('span', { class: 'ja' }, `${r.contract_count} contracts`) : null, r.status !== 'N/A' && r.counts_toward_total === 'no' ? h('span', { class: 'ja' }, 'Not counted in totals') : null] }, { t: 'Customer', f: r => r.customer }, { t: 'Role', f: r => cap(r.role) },
        { t: 'Value, ¥ billion', n: 1, f: r => [val(bnText(r.value_jpy_million / 1000), name(r.title), r), r.tax_basis !== 'not stated' ? h('span', { class: 'ja' }, r.tax_basis) : null] }],
        of('contracts').sort((a, b) => (a.award_date || a.period_end) < (b.award_date || b.period_end) ? 1 : -1))),
    add('people', 'Executives and board', 'people', of('people'), table([{ t: 'Name', f: r => [r.subsidiary ? h('span', { class: 'ja' }, r.subsidiary) : null, r.name_en || h('span', { lang: 'ja' }, r.name_ja), r.name_en && r.name_ja && r.name_ja !== r.name_en ? h('span', { class: 'ja', lang: 'ja' }, r.name_ja) : null] }, { t: 'Role', f: r => val(r.role, name(r.name_en || r.name_ja), r) }, { t: 'As of', f: r => r.as_of || '' }], of('people'))),
    add('owners', 'Largest shareholders', 'shareholders', of('shareholders'), h('p', { class: 'small' }, c.ownership_note), of('shareholders').length ? table([{ t: 'Shareholder', f: r => r.holder }, { t: 'Share, % of shares', n: 1, f: r => val(`${fmt(r.percent, 2)}%`, name(r.holder), r) }, { t: 'As of', f: r => r.as_of }], of('shareholders')) : null),
    add('timeline', 'Timeline', 'timeline', of('events').filter(e => e.decision === 'include'), of('events').some(e => e.decision === 'include') ? of('events').filter(e => e.decision === 'include').sort((a, b) => a.event_date < b.event_date ? 1 : -1).map(e => eventRow(e, false)) : h('p', {}, 'No defense items found in the months covered so far.')),
  ];
  return [
    h('h1', {}, c.name_en, ' ', h('span', { lang: 'ja' }, c.name_ja)),
    h('p', { class: 'soft' }, `${c.group} · ${c.company_type} · ${c.ownership_category}`),
    h('p', {}, `${c.makes}. Headquarters: ${c.hq_country}. Included because: `, why(c)),
    h('div', { class: 'jump' }, sections.map(([k, t]) => h('button', { onclick: () => document.getElementById(`s-${k}`).scrollIntoView() }, t))),
    h('div', { class: 'grid' },
      panel('rev', 'Company revenue, ¥ billion', any(money('Revenue')) ? barChart(money('Revenue'), 'Company revenue') : none('Revenue')),
      panel('def', defTitle, useLine ? h('p', { class: 'soft small' }, line1.footnote) : null, any(useLine ? def : modSales) ? barChart(useLine ? def : modSales, defTitle) : none(MOD))),
    any(mod) || any(line) ? h('div', { class: 'panel' }, h('h2', {}, 'Defense share of company revenue, %'),
      any(line) ? h('div', { class: 'key' }, h('span', {}, h('i'), `${lineName} (calculated)`), h('span', {}, h('i', { class: 'dash' }), 'Ministry of Defense (published)')) : h('p', { class: 'soft small' }, 'Ministry of Defense sales, as published.'),
      lineChart(any(line) ? [{ points: line, color: 'var(--gold)' }, { points: mod, color: 'var(--ink)', dash: true }] : [{ points: mod, color: 'var(--gold)' }], 'Defense share of company revenue')) : null,
    glance(id, c, money, any, name, facts('plants')),
    ...body,
  ];
}
// Subsidiaries named by a source as doing defense or government security work. Their figures are already inside the parent's.
function subsidiaries(id, name) {
  const list = subsOf(id), gap = db.subsidiaries.find(x => x.company_id === id && x.status === 'N/A');
  if (!list.length) return h('p', {}, gap ? [val('', name('defense subsidiaries'), gap), ` ${gap.footnote}`] : blank());
  const n = (f, x) => db[f].filter(r => r.company_id === id && r.subsidiary === x.name_en && (f !== 'events' || r.decision === 'include')).length;
  const linked = x => [['platforms', 'system', 's-systems'], ['contracts', 'contract', 's-contracts'], ['events', 'news item', 's-timeline'], ['facilities', 'site', 's-sites'], ['people', 'executive', 's-people']].map(([f, w, to]) => [n(f, x), w, to]).filter(([k]) => k)
    .map(([k, w, to]) => h('span', { class: 'ja' }, h('button', { class: 'link', onclick: () => document.getElementById(to).scrollIntoView() }, plural(k, w))));
  const num = (x, k, f) => x[k] ? val(f(+x[k]), `${x.name_en}: ${k === 'employees' ? 'employees' : 'revenue'}`, { ...x, period_label: k === 'employees' ? x.as_of : x.revenue_period }) : h('span', { class: 'soft small' }, 'Not found');
  return h('div', {}, h('p', { class: 'soft small' }, 'Subsidiaries that a source ties to defense or government security. Their revenue and employees are already part of the parent company’s figures, so nothing here is added to totals.'),
    table([{ t: 'Subsidiary', s: x => x.name_en, f: x => [val(x.name_en, x.name_en, x), x.name_ja ? h('span', { class: 'ja', lang: 'ja' }, x.name_ja) : null, db.company[x.linked_company_id] ? h('span', { class: 'ja' }, 'Has its own page: ', link(db.company[x.linked_company_id])) : null] },
      { t: 'Owned, % of shares', n: 1, f: x => x.owned_pct ? `${fmt(x.owned_pct, 0)}%` : h('span', { class: 'soft small' }, 'Not found') }, { t: 'What it does', f: x => x.role }, { t: 'Where', f: x => x.place }, { t: 'Established', f: x => x.established || h('span', { class: 'soft small' }, 'Not found') },
      { t: 'Employees, people', n: 1, f: x => num(x, 'employees', v => v.toLocaleString('en-US')) }, { t: 'Revenue, ¥\u00a0billion', n: 1, f: x => [num(x, 'revenue_jpy_million', v => bnText(v / 1000)), x.revenue_period ? h('span', { class: 'ja' }, x.revenue_period) : null] }, { t: 'On this page', f: x => { const l = linked(x); return l.length ? l : h('span', { class: 'soft small' }, 'Nothing yet'); } }], list));
}
// Three quick reads on finances and capacity, using whichever figures the company publishes.
function glance(id, c, money, any, name, plantRows) {
  const card = (title, about, ...kids) => h('div', { class: 'panel' }, h('h2', {}, title), h('p', { class: 'soft small' }, about), ...kids);
  const none = (m, about) => { const r = newest(id, m); return r ? [val('', name(m), r), ` ${about}`] : blank(); };
  const profit = money('Net profit'), backlog = money('Segment order backlog'), revenue = money('Segment revenue'), out = [];
  out.push(card('Is it profitable?', 'Net profit by year, ¥ billion. Below the line is a loss.', any(profit) ? barChart(profit, 'Net profit, ¥ billion', { width: 340 }) : h('p', {}, none('Net profit', 'No published profit figures.'))));
  if (any(backlog)) out.push(card('Is there work ahead?', `${factsOf(id, 'Segment revenue')[0]?.subject || 'Aircraft, Defense & Space'} segment, ¥ billion.`, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Order backlog'), h('span', {}, h('i', { class: 'sq b' }), 'Revenue that year')),
    barChart([{ name: 'Order backlog', points: backlog, color: 'var(--gold)' }, { name: 'Revenue', points: revenue, color: 'var(--ink)' }], 'Order backlog and revenue, ¥ billion', { width: 340, digits: 0 })));
  else {
    const b = latest(id, 'Order backlog, all customers'), r = latest(id, 'Revenue'), k = newest(id, BACKLOG);
    out.push(card('Is there work ahead?', 'Order backlog beside one year of revenue, ¥ billion.', b && r ? [barChart([{ x: `Backlog, ${b.period_label}`, value: +b.value_num / 1000, open: () => show(name(b.measure), b) }, { x: `Revenue, ${r.period_label}`, value: +r.value_num / 1000, open: () => show(name('Revenue'), r) }], 'Order backlog and revenue, ¥ billion', { width: 340 }), h('p', { class: 'small' }, 'Backlog is ', val(`${fmt(k.value_num)} times`, name(BACKLOG), k), ' one year of revenue.')] : h('p', {}, k && has(k) ? ['Backlog is ', val(`${fmt(k.value_num)} times`, name(BACKLOG), k), ' one year of revenue.'] : none(BACKLOG, 'No published backlog.'))));
  }
  const staff = plantRows.filter(r => r.measure === 'Employees'), other = plantRows.filter(r => r.value_num && r.measure !== 'Employees' && r.measure !== 'Book value' && r.measure !== CAPEX);
  const row = r => h('div', { class: 'event' }, h('b', { style: 'font-size:22px' }, val(r.unit === 'JPY million' ? yen(r.value_num / 1000) : Number(r.value_num).toLocaleString('en-US'), name(r.measure), r)), h('span', { class: 'ja' }, `${r.measure}${r.unit === 'JPY million' || r.measure.toLowerCase().includes(r.unit) ? '' : `, ${r.unit}`}. ${cap(r.period_label)}`));
  out.push(card('What capacity does it have?', staff.length ? 'Employees by site. Whole site, not only defense.' : 'Published capacity figures.', staff.length ? rankBars(staff.slice().sort((a, b) => b.value_num - a.value_num).map(r => ({ name: r.subject.replace(/ \(.*/, ''), value: +r.value_num, open: () => show(name(`${r.subject}, employees`), r) })), 'Employees by site', r => `${r.value.toLocaleString('en-US')} people`)
    : other.length ? other.map(row) : h('p', {}, 'No published capacity figures.')));
  return h('div', { class: 'three' }, out);
}
function plants(rows, name, show1) {
  const sites = [...new Set(rows.filter(r => r.measure === 'Main equipment').map(r => r.subject))];
  const get = (s, m) => rows.find(r => r.subject === s && r.measure === m);
  const rest = rows.filter(r => !sites.includes(r.subject));
  const c = (s, m) => { const r = get(s, m); return r ? val(show1(r), name(`${s}, ${m.toLowerCase()}`), r) : blank(); };
  return h('div', {}, sites.length ? [h('p', { class: 'soft small' }, 'Book value and employees cover the whole site, not only defense.'), table([{ t: 'Site', f: s => s }, { t: 'Main equipment', f: s => c(s, 'Main equipment') }, { t: 'Book value, ¥ billion', n: 1, f: s => { const r = get(s, 'Book value'); return r ? val(bn(r), name(`${s}, book value`), r) : blank(); } }, { t: 'Employees, people', n: 1, f: s => { const r = get(s, 'Employees'); return r ? val(Number(r.value_num).toLocaleString('en-US'), name(`${s}, employees`), r) : blank(); } }], sites)] : [],
    rest.length ? table([{ t: 'Capability', f: r => [r.subject, r.measure].filter(Boolean).join(': ') }, { t: 'Period', f: r => r.period_label }, { t: 'Value and unit', f: r => val(show1(r), name(r.measure), r) }], rest) : []);
}

// ---- Monthly reports ----
const monthName = m => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const issueEvents = (m, d = 'include') => db.events.filter(e => e.issue === m && e.decision === d).sort((a, b) => a.event_date < b.event_date ? -1 : 1);
const cite = e => val(e.headline, e.headline, { ...e, status: 'published', period_label: e.event_date });
function eventRow(e, named = true) {
  const c = db.company[e.company_id];
  return h('div', { class: 'event' },
    h('div', {}, h('span', { class: 'soft small' }, `${e.event_date} `), e.category ? h('span', { class: 'tag' }, cap(e.category)) : null, named === false ? null : [' ', link(c)]),
    h('p', {}, h('b', {}, cite(e))), e.summary ? h('p', {}, e.summary) : null,
    h('p', { class: 'soft small' }, e.subsidiary ? `Subsidiary: ${e.subsidiary}. ` : '', `Published ${e.published_date}.`, named === 'reason' ? ` ${e.reason}` : ''));
}
const TYPES = ['contract', 'delivery or launch', 'results', 'partnership', 'company change'];
const shortMonth = m => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
// Months side by side: what kind of items each report holds, and which companies they are about.
function compare() {
  const months = db.issues.map(i => i.issue).sort().slice(-12), n = (m, test) => issueEvents(m).filter(test).length;
  const points = k => months.map(m => ({ x: shortMonth(m), value: n(m, e => e.category === k), open: () => { location.hash = `report-${m}`; } }));
  const counts = (first, rows, test) => table([first, ...months.map(m => ({ t: shortMonth(m), n: 1, f: r => String(n(m, e => test(r, e))) }))], rows, 15);
  const named = db.companies.filter(c => months.some(m => n(m, e => e.company_id === c.company_id)));
  return h('div', { class: 'panel' }, h('h2', {}, 'How the months compare'), h('p', { class: 'soft small' }, 'Number of items in each report. More items means more news was found, not more spending.'),
    h('div', { class: 'three', style: 'margin-bottom:0' },
      h('div', {}, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Defense'), h('span', {}, h('i', { class: 'sq b' }), 'Government security')),
        barChart([{ name: 'Defense', points: points('defense'), color: 'var(--gold)' }, { name: 'Government security', points: points('government security'), color: 'var(--ink)' }], 'Items by month', { digits: 0, width: 340 })),
      counts({ t: 'Kind of item', f: t => cap(t) }, ['all items', ...TYPES], (t, e) => t === 'all items' || e.event_type === t),
      counts({ t: 'Company', f: link }, named, (c, e) => e.company_id === c.company_id)));
}
function reports() {
  const cell = i => {
    const items = issueEvents(i.issue), kinds = {};
    items.forEach(e => { kinds[e.category] = (kinds[e.category] ?? 0) + 1; });
    return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, h('a', { href: `#report-${i.issue}` }, monthName(i.issue))), h('a', { href: `#report-${i.issue}` }, 'Open report')),
      h('p', { class: 'soft small' }, `${plural(items.length, 'item')}: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}.`),
      h('p', {}, i.summary),
      h('h3', {}, 'Highlights'),
      h('ul', {}, items.slice(0, 5).map(e => h('li', {}, cite(e), h('span', { class: 'soft small' }, ` ${db.company[e.company_id].name_en}, ${e.event_date}`)))),
      items.length > 5 ? h('p', { class: 'small' }, `And ${items.length - 5} more in the report.`) : null);
  };
  return [h('h1', {}, 'Monthly reports'), compare(), db.issues.slice().sort((a, b) => a.issue < b.issue ? 1 : -1).map(cell)];
}
function report(m) {
  const i = db.issues.find(x => x.issue === m);
  if (!i) return [h('h1', {}, 'Report not found')];
  const inc = issueEvents(m), late = inc.filter(e => e.event_date.slice(0, 7) < m), now = inc.filter(e => !late.includes(e)), check = issueEvents(m, 'needs check'), out = issueEvents(m, 'exclude');
  return [
    h('div', { class: 'head' }, h('h1', {}, monthName(m)), csvBtn(`jdib-report-${m}`, () => db.events.filter(e => e.issue === m))),
    h('p', { class: 'soft' }, `Items published ${i.covers_from} to ${i.covers_to}.`),
    i.summary ? h('p', {}, i.summary) : null,
    db.companies.filter(c => now.some(e => e.company_id === c.company_id)).map(c => h('section', { class: 'panel' }, h('h2', {}, link(c)), now.filter(e => e.company_id === c.company_id).map(e => eventRow(e, false)))),
    late.length ? h('section', { class: 'panel' }, h('h2', {}, 'Late additions'), h('p', { class: 'soft small' }, 'Older events first published this month.'), late.map(e => eventRow(e))) : null,
    check.length ? h('section', { class: 'panel' }, h('h2', {}, 'Needs check'), check.map(e => eventRow(e, 'reason'))) : null,
    i.note ? h('p', { class: 'small' }, i.note) : null,
    out.length ? h('details', {}, h('summary', {}, `${out.length} items left out, with reasons`), out.map(e => eventRow(e, 'reason'))) : null,
  ];
}

// ---- Essential documents ----
const DOC_GROUPS = [['strategy', 'National security strategy and plans', 'What Japan intends to buy and build, and how much it plans to spend.'], ['industry', 'Defense industry', 'Rules and plans aimed at the companies that make equipment.'], ['export', 'Exports, partner countries and foreign investment', 'What may be sold or given abroad, who approves it, and who may invest in defense companies.'], ['secrecy', 'Secrets, cybersecurity and economic security', 'Clearances, protected information and supply chains.']];
function documents() {
  const link2 = (url, text, lang) => url ? h('a', { href: url, target: '_blank', rel: 'noopener', class: 'doc', 'aria-label': `${text} (${lang})` }, lang) : null;
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Essential documents'), csvBtn('jdib-documents', db.documents)),
    h('p', {}, 'Policy documents and laws that shape Japan’s defense industrial base. This page is a reference list, not legal advice. Select a title to see its source and dates.'),
    ...DOC_GROUPS.map(([k, title, about]) => {
      const rows = db.documents.filter(d => d.topic === k);
      return rows.length ? h('section', { class: 'panel' }, h('h2', {}, title), h('p', { class: 'soft small' }, about), table([
        { t: 'Document', s: d => d.name_en, f: d => [val(d.name_en, d.name_en, d), h('span', { class: 'ja', lang: 'ja' }, d.name_ja), h('span', { class: 'docs' }, link2(d.url_ja, d.name_en, 'Read in Japanese'), link2(d.url_en, d.name_en, 'Read in English')), d.en_note ? h('span', { class: 'ja' }, d.en_note) : null] },
        { t: 'Why it matters', f: d => d.about }, { t: 'Type', s: d => d.kind, f: d => d.kind }, { t: 'Issued by', s: d => d.issuer, f: d => d.issuer }, { t: 'Issued', s: d => d.first_date, f: d => d.first_date },
        { t: 'Latest change', s: d => d.latest_date, f: d => [d.latest_date, d.latest_note ? h('span', { class: 'ja' }, d.latest_note) : null, d.latest_date || d.latest_note ? null : h('span', { class: 'soft small' }, 'None found')] }], rows)) : null;
    }),
  ];
}

// ---- Data and sources ----
function data() {
  const about = { companies: 'names, group, type, ownership', facts: 'finances, defense share, products, plants', platforms: 'each system or service, its category, type, status and customer', facilities: 'sites with map positions', subsidiaries: 'defense subsidiaries and their parents', documents: 'policy documents and laws', sector_shares: 'air, land, sea and space', contracts: 'awards and yearly totals', people: 'executives and board', shareholders: 'largest holders', events: 'timeline items, including those left out', sources: 'every document used', issues: 'monthly reports' };
  return [
    h('h1', {}, 'Data and sources'),
    coverage(),
    h('div', { class: 'panel' }, h('h2', {}, 'How figures are defined'), h('ul', {},
      [['Ministry of Defense share', 'sales to the ministry divided by company revenue, as published in annual reports. Used for comparisons. Companies may omit customers below 10% of sales.'],
        ['Defense & Space share', 'the company’s own Defense & Space revenue divided by company revenue. Calculated here, and it includes space.'],
        ['Active system', 'a source says it is in use, in production, ordered, or a service it now runs. “Status not stated” means the company lists it but no source found says so.'],
        ['System count', 'distinct systems and services, not units built. Different versions named separately by the company count separately.'],
        ['Sector of a system', 'where it is used from. A missile fired from an aircraft counts as air. Cyber covers software, networks and computing.'],
        ['Established or startup', 'established companies come from the top of the ATLA central procurement ranking. Startups and newcomers are chosen by the strength of their defense contracts.'],
        ['Defense subsidiary', 'a subsidiary that a source ties to defense or government security work. Its figures are already inside the parent’s and are never added again.'],
        ['Headquarters', 'the country where the parent company is based.'],
        ['Order backlog multiple', 'order backlog divided by one year of revenue. Calculated here.'],
        ['Map positions', 'the center of the city or town, from Geospatial Information Authority of Japan borders.'],
        ['Restated figures', 'charts and tables use the latest version. The figure as first reported is kept beside it.'],
        ['N/A', 'always has a reason: not disclosed, not found, source not readable, or not applicable.'],
        ['Ownership', 'based on headquarters and parent company, not on where shareholders are.'],
        ['Sector on the Companies page', 'based on the systems and services listed for the company, not on its share of revenue.'],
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
  const go = f => () => { only({}); extra.has = f; location.hash = 'companies'; };
  return h('div', { class: 'panel' }, h('h2', {}, 'What is known, and what is missing'),
    h('p', {}, 'Many companies do not publish every figure, especially private ones. This table shows how complete each kind of information is, so you know which comparisons are fair.'),
    h('p', { class: 'soft small' }, `How to read it: a full bar means all ${total} companies have at least one published entry for that kind of information. A short bar means a comparison leaves companies out, and the last column names them and says why.`),
    table([{ t: 'Kind of information', f: r => r.f },
      { t: 'Companies with published information', f: r => [h('span', { class: 'meter' }, h('i', { style: `width:${(total - r.no.length) / total * 100}%` })), h('button', { class: 'link', onclick: go(r.f) }, `${total - r.no.length} of ${total} companies`)] },
      { t: 'Missing for', f: r => r.no.length ? r.no.slice(0, 5).map(c => `${c.name_en} (${why(c, r.f)})`).join('; ') + (r.no.length > 5 ? `; and ${r.no.length - 5} more` : '') : h('span', { class: 'soft' }, 'None') }], rows));
}

// ---- Routing: #overview, #companies, #platforms, #company-<id>, #reports, #report-<yyyy-mm>, #documents, #data ----
function route() {
  const hash = decodeURIComponent(location.hash.slice(1)) || 'overview';
  const [view, nav] = hash.startsWith('company-') ? [() => company(hash.slice(8)), 'companies'] : hash.startsWith('report-') ? [() => report(hash.slice(7)), 'reports'] : [{ overview, companies, platforms, reports, documents, data }[hash] ?? overview, hash];
  main.replaceChildren(...view().flat().filter(Boolean));
  document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === `#${nav}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
try {
  [db, japan] = await Promise.all([load(), fetch('assets/japan.json').then(r => r.json())]);
  document.getElementById('version').textContent = `Version ${VERSION}. ${db.companies.length} companies, ${db.issues.length} monthly reports. Sources last checked ${db.sources.map(s => s.checked).sort().at(-1)}.`;
  route();
  matchMedia('(max-width:860px)').addEventListener('change', route);
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
} catch (e) {
  main.replaceChildren(h('h1', {}, 'The data could not be loaded'), h('p', {}, String(e.message)));
}

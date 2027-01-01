import { FILES, load, toCSV, withSources } from './data.js';
import { barChart, countChart, lineChart, overviewBars, ownerTree, rankBars, relationMap, shareBars, siteMap, stackBars, stripPlot, treemap } from './charts.js';

const VERSION = '0.20.0';
const SUMMARY = 'An interactive dashboard based off of open-source information to analyse Japan\'s defense industrial base (JDIB).';
const main = document.getElementById('main');
const detail = document.getElementById('detail');
const MOD = 'Ministry of Defense share of revenue';
const LINE = 'Defense & Space share of revenue';
// Fields for the "has data" filter and the coverage table: label -> does this row count?
const MARGIN = 'Net profit margin', BACKLOG = 'Order backlog compared with yearly revenue', CAPEX = 'Capital spending compared with revenue';
const SECTORS = ['air', 'land', 'sea', 'space', 'cyber'];
const STATUS = ['Active or on order', 'In development', 'Status not stated', 'Ended'];
const FIELDS = {
  'Revenue': { file: 'facts', test: r => r.measure === 'Revenue' },
  'Defense share of revenue': { file: 'facts', test: r => r.measure === MOD || r.measure === LINE },
  'Defense segment finances': { file: 'facts', test: r => r.topic === 'defense finances' },
  'Foreign defense revenue': { file: 'facts', test: r => r.measure === 'Foreign defense revenue' },
  'Sector split': { file: 'sector_shares', test: () => true },
  'Contracts': { file: 'contracts', test: () => true },
  'Systems and services': { file: 'platforms', test: () => true },
  'Defense subsidiaries': { file: 'subsidiaries', test: () => true },
  'Facilities': { file: 'facilities', test: () => true },
  'Plants and capabilities': { file: 'facts', test: r => r.topic === 'plants' },
  'Executives and board': { file: 'people', test: () => true },
  'Shareholders': { file: 'shareholders', test: () => true },
};
let db, japan;
// One set of filters, shared by the Overview, Companies and Platforms pages.
const core = { companies: [], sector: '', category: '', group: '', field: '', hq: '' };
// Filters that belong to one page only.
const extra = { q: '', company_type: '', ownership_category: '', has: '', year: '' }, sys = { q: '', lifecycle: '', kind: '' };
const con = { q: '', year: '', customer: '', month: '' }, ken = { name: '' }, lead = { year: '' }, web = { by: 'category', who: 'all' };

// Text always goes in as text nodes, so nothing in the data can become markup.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
const cap = s => s[0].toUpperCase() + s.slice(1);
const fmt = (v, d = 1) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const yen = v => v && Math.abs(v) < .01 ? `¥${fmt(v * 1000)} million` : `¥${bnText(v)} billion`;
const bnText = v => fmt(v, Math.abs(v) < 10 ? 2 : 1);
const bn = r => bnText(r.value_num / 1000);

// ---- Source details ----
function show(title, r) {
  const s = db.source[r.source_id], also = db.source[r.lifecycle_source_id ?? r.position_source_id ?? r.announced_source_id];
  const row = (k, v) => v ? [h('dt', {}, k), h('dd', {}, v)] : [];
  detail.replaceChildren(
    h('h2', {}, title),
    h('dl', {},
      row('Status', r.status === 'N/A' ? `N/A: ${r.na_reason}` : cap(r.status ?? 'published')),
      row('Period', [r.period_label ?? r.as_of, r.period_start && r.period_end && r.period_label !== r.period_end ? `(${r.period_start} to ${r.period_end})` : ''].join(' ').trim()),
      row('Date', r.contract_id && `${r.contract_date || r.fiscal_year} (${r.date_basis})`), row('Value', r.contract_id && r.value_jpy && `¥${Number(r.value_jpy).toLocaleString('en-US')}`), row('Share owned', r.share_text), row('Original amount', r.value_original), row('Method', r.method),
      row('Unit', r.unit === 'JPY million' ? 'Shown in billions of yen; stored in millions of yen' : r.unit),
      row('Basis', r.basis), row('System status', r.lifecycle && `${r.lifecycle}. ${r.lifecycle_basis}`), row('Status last checked', r.lifecycle_checked), row('Searched for its status', r.lifecycle_search), row('Map position', r.position_basis), row('Tax', r.tax_basis === 'as listed' ? 'As listed. Lists do not state it; two contracts we could compare include consumption tax.' : r.tax_basis), row('Note', r.footnote),
      row('Source', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title)),
      also && also !== s ? row(r.lifecycle ? 'Status source' : r.contract_id ? 'Also announced' : 'Position source', h('a', { href: also.url, target: '_blank', rel: 'noopener' }, also.title)) : [],
      row('Where', r.location), row('Published', s.published + (s.date_note ? ` (${s.date_note.toLowerCase()})` : '')),
      row('Checked', s.checked), row('Source type', cap(s.source_type) + (copied(r) ? '. Not the original, so this figure is left out of comparisons if it is revenue, profit or defense share.' : '')),
      row('Second check', { matched: 'Read again and matched', 'not repeated': 'Read once', 'could not reopen': 'Read once. The source could not be opened again' }[r.second_check])),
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
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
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
const inCore = c => (!core.companies.length || core.companies.includes(c.company_id)) && (!core.group || c.group === core.group) && (!core.field || c.field === core.field) && (!core.hq || hqOf(c) === core.hq)
  && (!core.sector || c.sectors.split(';').includes(core.sector)) && (!core.category || db.platforms.some(p => p.company_id === c.company_id && p.category === core.category));
const picked = () => db.companies.filter(inCore);
const systemsOf = list => { const ids = new Set(list.map(c => c.company_id)); return db.platforms.filter(p => ids.has(p.company_id) && (!core.sector || p.domain === core.sector) && (!core.category || p.category === core.category)); };
const uniq = (list, k) => [...new Set(list.map(r => r[k]).filter(Boolean))].sort();
const reset = (...sets) => sets.forEach(o => Object.keys(o).forEach(k => { o[k] = Array.isArray(o[k]) ? [] : ''; }));
function only(o) { reset(core, extra, sys, con); Object.assign(core, o); }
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
    labelled('Startup field', select(core, 'field', uniq(db.companies, 'field').map(v => [v, `${v} (${n(c => c.field === v)})`]), 'All', draw)),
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
// Revenue, profit and defense share need an original source to be compared. A database or press figure stays on the company page only.
const HEADLINE = ['Revenue', 'Net profit', MARGIN, MOD, LINE], copied = r => ['press', 'third-party copy'].includes(db.source[r.source_id]?.source_type);
const newestFor = (list, m) => list.map(c => { const all = factsOf(c.company_id, m).filter(r => !HEADLINE.includes(m) || r.status === 'N/A' || !copied(r)), r = all.filter(has).sort((a, b) => a.period_label < b.period_label ? 1 : -1)[0] ?? all.at(-1); return { c, r, name: c.name_en, known: !!r && has(r), value: r && has(r) ? +r.value_num : null, open: () => r ? show(`${c.name_en}: ${m}`, r) : go(c) }; });
// Known defense revenue for the same year as the revenue figure. Ministry sales come first because the segment figure also holds space and exports.
function defenseOf(id, year) {
  for (const m of ['Sales to Ministry of Defense', 'Defense & Space revenue']) { const r = at(id, m, year); if (r && has(r)) return { r, m, segment: m === 'Defense & Space revenue' }; }
  return null;
}
function sizes(list) {
  const phone = innerWidth < 860, rows = newestFor(list, 'Revenue').map(x => ({ ...x, def: x.known ? defenseOf(x.c.company_id, x.r.period_label) : null }));
  const groups = [['Established', 'Established'], ['Startup', 'Startups and newcomers']].filter(([g]) => list.some(c => c.group === g));
  const share = x => x.def.r.value_num / x.value * 100, kind = x => x.def.segment ? `${x.def.r.subject || 'Defense & Space'} segment` : 'Ministry of Defense';
  // Only as many boxes as can carry a readable name. The rest are one line that opens a table.
  const most = phone ? 8 : groups.length > 1 ? 12 : 24;
  const cols = [{ t: 'Company', s: x => x.name, f: x => link(x.c) }, { t: 'Revenue, ¥\u00a0billion', n: 1, s: x => x.value, f: x => [val(bn(x.r), `${x.name}: Revenue`, x.r), h('span', { class: 'ja' }, x.r.period_label)] },
    { t: 'Known defense revenue, ¥\u00a0billion', n: 1, s: x => x.def && +x.def.r.value_num, f: x => x.def ? [val(bn(x.def.r), `${x.name}: ${x.def.m}`, x.def.r), h('span', { class: 'ja' }, kind(x))] : h('span', { class: 'soft small' }, 'Not reported') },
    { t: 'Part of revenue, %', n: 1, s: x => x.def && share(x), f: x => x.def ? `${fmt(share(x))}%` : '' }];
  const box = (group, name) => {
    const some = rows.filter(x => x.c.group === group && x.value > 0).sort((a, b) => b.value - a.value), rest = some.slice(most);
    const sum = a => a.reduce((t, x) => t + x.value, 0) / 1000;
    const items = some.slice(0, most).map(x => ({ name: x.name, value: x.value / 1000, note: x.r.period_label, open: x.open,
      part: x.def && { share: share(x) / 100, segment: x.def.segment, open: () => show(`${x.name}: ${x.def.m}`, x.def.r), text: `${kind(x)}: ${yen(x.def.r.value_num / 1000)}, ${fmt(share(x))}% of revenue`, short: `Defense ${fmt(share(x))}%` } }));
    return h('div', {}, h('h3', {}, `${name}: ${some.length ? `${yen(sum(some))} across ${plural(some.length, 'company', 'companies')}` : 'none reported'}`),
      items.length ? treemap(items, `${name} by revenue`, phone ? 320 : groups.length > 1 ? 540 : 1100, phone ? 260 : 340, x => `${yen(x.value)}, ${x.note}`) : null,
      rest.length ? h('p', { class: 'small', style: 'margin-top:8px' }, `The ${most} largest are drawn. `, h('button', { class: 'link', onclick: () => popup(`${name}: all ${some.length}`, table(cols, some)) }, `${rest.length} more companies`), ` add ${yen(sum(rest))}.`) : null);
  };
  return h('div', { class: 'panel' }, h('h2', {}, 'Companies by revenue, and how much of it is defense'),
    h('p', { class: 'soft small' }, 'Box size is total revenue. The section at the bottom of a box is the defense revenue the company reports, drawn to the same scale.'),
    h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Total revenue'), h('span', {}, h('i', { class: 'sq b' }), 'Sales to the Ministry of Defense'), h('span', {}, h('i', { class: 'sq seg' }), 'Defense and space segment sales (also holds space and other work)')),
    h('div', { class: groups.length > 1 ? 'halves' : undefined }, groups.map(g => box(...g))),
    h('p', { class: 'soft small', style: 'margin-top:10px' }, 'Each group has its own scale, so do not compare box sizes between the two groups. Latest published year; fiscal years differ. No colored section means no defense figure is published, not that there is none.'),
    h('details', { class: 'absent' }, h('summary', {}, 'Show these figures as a table'), table(cols, rows.filter(x => x.known).sort((a, b) => b.value - a.value))),
    absent(rows.filter(x => !x.known), 'Revenue not reported, so not drawn') ?? '',
    h('p', { class: 'note' }, 'Private companies and startups often do not report revenue. They may be underrepresented here, and their figures are not reported rather than zero.'));
}
// Active systems counted once each, whatever the number of units built.
function tally(rows, key) {
  const n = {};
  for (const p of rows) {
    if (p.lifecycle === 'Ended') continue;
    n[p[key]] ??= { value: 0, dev: 0, extra: 0 };
    n[p[key]][{ 'Active or on order': 'value', 'In development': 'dev' }[p.lifecycle] ?? 'extra'] += 1;
  }
  return Object.entries(n).sort((a, b) => b[1].value - a[1].value || b[1].dev - a[1].dev || b[1].extra - a[1].extra);
}
const countKey = () => h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Active or on order'), h('span', {}, h('i', { class: 'sq b' }), 'In development'), h('span', {}, h('i', { class: 'sq open' }), 'Listed by the company, status not stated'));
const byCategory = (rows, open) => h('div', {}, countKey(), expand(tally(rows, 'category'), 12, some => countChart(some.map(([name, n]) => ({ name, ...n, open: () => open(name) })), 'Systems and services by platform type')));
const COUNTED = 'Each distinct system or service counts once. Numbers of units built are not shown. “Active or on order” means a source says it is in use, in production, being built, ordered, kept in repair under a ministry contract, or now sold or provided. In development includes demonstrations and research contracts.';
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

// Every company as one unnamed bar. Pointing at, tapping or focusing a bar names it.
function profits(list) {
  const rows = newestFor(list, MARGIN), known = rows.filter(x => x.known).sort((a, b) => b.value - a.value), read = h('p', { class: 'readout', role: 'status' });
  const above = known.filter(x => x.value > 0).length, mid = known.length % 2 ? known[known.length >> 1]?.value : known.length ? (known[known.length / 2 - 1].value + known[known.length / 2].value) / 2 : 0;
  const pick = x => read.replaceChildren(...x ? [h('b', {}, x.name), ` ${fmt(x.value)}% of revenue, ${x.r.period_label}. `, h('button', { class: 'link', onclick: x.open }, 'See source')] : ['Select a bar to see the company.']);
  pick();
  return h('div', { class: 'panel' }, h('h2', {}, 'Is it profitable?'), h('p', { class: 'soft small' }, 'Net profit as % of revenue, latest year. One bar per company, highest first. Below the line is a loss.'),
    known.length ? [h('p', {}, `${above} of ${known.length} made a profit.`), read, overviewBars(known.map(x => ({ name: x.name, value: x.value, pick: () => pick(x) })), 'Net profit as % of revenue, one bar per company', known.length > 2 ? mid : null)] : h('p', {}, 'No published figures for these companies.'),
    absent(rows.filter(x => !x.known), 'No published figure'));
}

// Startups by field. Every figure is worked out from the data, so it changes when companies are added.
const FEW = 5;
const middle = list => { const v = list.slice().sort((a, b) => a - b), i = v.length >> 1; return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2; };
function fieldPanel(list) {
  links();
  const start = list.filter(c => c.field), names = uniq(start, 'field').sort((a, b) => (b === 'Space') - (a === 'Space') || a.localeCompare(b));
  if (names.length < 2) return '';
  const facts = start.map(c => {
    const some = db.contracts.filter(x => x.company_id === c.company_id && listed(x)), known = m => newestFor([c], m).find(x => x.known), profit = known('Net profit');
    return { c, name: c.name_en, count: some.length, value: worth(some) * 1000, revenue: !!known('Revenue'), profit: profit && profit.value > 0, reports: !!profit, share: known(MOD)?.value, active: inState(c.company_id, 'Active or on order'), systems: db.platforms.filter(p => p.company_id === c.company_id && has(p) && p.lifecycle !== 'Ended').length,
      bank: ownedBy(c.company_id).some(l => things[l.a].major), maker: ownedBy(c.company_id).some(l => things[l.a].category === 'Established') };
  });
  const row = (name, some) => ({ name, some, won: some.filter(x => x.count), shares: some.filter(x => x.share !== undefined).map(x => x.share) });
  const rows = names.map(n => row(n, facts.filter(x => x.c.field === n))), space = names.includes('Space'), rest = space && rows.length > 2 ? row('All except space', facts.filter(x => x.c.field !== 'Space')) : null;
  const of = (some, test, base = () => true) => { const all = some.filter(base); return all.length ? `${all.filter(test).length} of ${all.length}` : 'None reported'; };
  const few = n => h('span', { class: 'soft small' }, n ? `Too few to compare (${n})` : 'None published'), sum = (some, k) => some.reduce((t, x) => t + x[k], 0), money = v => `¥${fmt(v, v < 10 ? 1 : 0)} million`;
  const cols = [{ t: 'Startup field', s: r => r.name, f: r => r === rest ? h('b', {}, r.name) : r.name }, { t: 'With a contract on ministry lists', f: r => of(r.some, x => x.count) },
    { t: 'Total awards, middle company with a contract', f: r => r.won.length < FEW ? few(r.won.length) : money(middle(r.won.map(x => x.value))) }, { t: 'Systems active or on order', f: r => `${sum(r.some, 'active')} of ${sum(r.some, 'systems')}` },
    { t: 'Publish revenue', f: r => of(r.some, x => x.revenue) }, { t: 'Made a profit, latest year', f: r => of(r.some, x => x.profit, x => x.reports) }, { t: 'Ministry share of revenue, middle company', f: r => r.shares.length < FEW ? few(r.shares.length) : `${fmt(middle(r.shares))}%` },
    { t: 'Major bank group among known owners', f: r => of(r.some, x => x.bank) }, { t: 'Backed by an established company tracked here', f: r => of(r.some, x => x.maker) }];
  const quiet = facts.filter(x => !x.count).map(x => ({ name: x.name, open: () => go(x.c) }));
  return h('div', { class: 'panel', id: 's-fields' }, h('h2', {}, 'Startups by field: is space different?'), h('p', { class: 'soft small' }, `Total contracts won from the ministry’s lists, April 2023 to ${monthName(lastMonth())}. One dot per company. Each step to the right on the scale is ten times larger. Point at a dot for its name, or select it to see the contracts.`),
    stripPlot(rows.map(r => ({ name: r.name, middle: r.won.length < FEW ? null : middle(r.won.map(x => x.value)), points: r.won.map(x => ({ name: x.name, value: x.value, text: `${money(x.value)} in ${plural(x.count, 'contract')}`, open: () => openContracts([x.c.company_id]) })) })), 'Contracts won by startups, by field', innerWidth < 860),
    absent(quiet, 'No contract on the lists, so not drawn') ?? '', table(cols, rest ? [...rows, rest] : rows),
    h('p', { class: 'note' }, `These are small groups, chosen because they work on defense, so they show this tracker and not the whole market. One company can change a result. No middle figure is given for fewer than ${FEW} companies. The fields are our own grouping by main product. Work done under another company’s contract is not counted, such as the satellite constellation contract.`));
}

// ---- Contracts ----
const million = v => fmt(v / 1e6, v < 1e7 ? 2 : v < 1e9 ? 1 : 0), listed = c => c.source_id[0] === 'L';
const kindOf = c => !listed(c) ? 2 : c.customer === 'ATLA central procurement' ? 0 : 1;
const KINDS = ['ATLA central procurement', 'Other ministry offices', 'Announced by companies only'];
const lastMonth = () => db.contracts.filter(listed).map(c => c.contract_date.slice(0, 7)).sort().at(-1);
const fiscal = () => uniq(db.contracts.filter(listed), 'fiscal_year').reverse();
const partYear = y => { const m = lastMonth(); return +m.slice(0, 4) - (m.slice(5) < '04') === +y.slice(2) && m.slice(5) !== '03' ? `${y}, April to ${new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}` : y; };
const full = () => fiscal().find(y => partYear(y) === y);
const worth = list => list.reduce((t, c) => t + (c.counts_toward_total === 'yes' ? +c.value_jpy : 0), 0) / 1e9;
const contractKey = ref => h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), KINDS[0]), h('span', {}, h('i', { class: 'sq b' }), KINDS[1]), h('span', {}, h('i', { class: 'sq seg' }), KINDS[2]), ref ? h('span', {}, h('i', { class: 'sq open' }), 'Defense revenue the company reported for the same year') : null);
function openContracts(ids, year = '', month = '') { only({ companies: ids }); Object.assign(con, { q: '', customer: '', year, month }); if (location.hash === '#contracts') route(); else location.hash = 'contracts'; }
// Awards by company for one year, split by where the contract was found.
function awardBars(list, year, open) {
  const mine = db.contracts.filter(c => !year || c.fiscal_year === year), groups = [['Established', 'Established'], ['Startup', 'Startups and newcomers']].filter(([g]) => list.some(c => c.group === g));
  const per = list.map(c => { const some = mine.filter(x => x.company_id === c.company_id), parts = [0, 1, 2].map(k => worth(some.filter(x => kindOf(x) === k))), def = year ? defenseOf(c.company_id, year) : null; return { c, ref: def && { value: def.r.value_num / 1000, text: `${def.segment ? 'Defense segment' : 'Ministry'} revenue ${bnText(def.r.value_num / 1000)}`, open: () => show(`${c.name_en}: ${def.m}`, def.r) }, name: c.name_en, some, parts, value: parts[0] + parts[1] + parts[2], open: () => open(c) }; });
  const silent = list.flatMap(c => mine.filter(x => x.company_id === c.company_id && (x.status === 'N/A' || x.counts_toward_total === 'no')).map(x => ({ name: `${c.name_en}: ${x.title_en}`, open: () => show(`${c.name_en}: ${x.title_en}`, x) })));
  return h('div', {}, contractKey(per.some(x => x.ref && x.value)),
    h('div', { class: groups.length > 1 ? 'halves' : undefined }, groups.map(([g, name]) => { const some = per.filter(x => x.c.group === g && x.value).sort((a, b) => b.value - a.value); return h('div', {}, h('h3', {}, `${name}, ¥ billion`), some.length ? expand(some, 10, q => stackBars(q, `${name}: contract awards, ¥ billion`, x => `${bnText(x.value)} (${plural(x.some.filter(k => k.status !== 'N/A').length, 'contract')})`)) : h('p', {}, 'No awards found.')); })),
    silent.length ? h('details', { class: 'absent' }, h('summary', {}, `No amount, or an amount known only from the press, so not drawn: ${silent.length}`), h('div', { class: 'chips' }, silent.map(x => h('button', { onclick: x.open }, x.name)))) : null,
    absent(per.filter(x => !x.some.length).map(x => ({ name: x.name, open: x.open })), 'No awards found'));
}
const AWARDS = 'Awards are the full value of contracts signed that year, not revenue. A contract can be paid over several years. Subsidiaries are included in the parent. A subcontract shown for one company can be part of the main contract shown for another.';
function leadPanel(list) {
  const out = h('div');
  lead.year ||= full();
  const draw = () => {
    const ids = new Set(list.map(c => c.company_id)), some = db.contracts.filter(c => ids.has(c.company_id) && c.fiscal_year === lead.year && listed(c));
    out.replaceChildren(h('p', { class: 'lead' }, h('b', {}, `${yen(worth(some))}`), ` in ${plural(some.length, 'contract')} on the Ministry of Defense’s published lists.`),
      awardBars(list, lead.year, c => openContracts([c.company_id], lead.year)),
      partYear(lead.year) !== lead.year ? h('p', { class: 'note' }, 'This year is not complete. Many of the largest contracts are signed in February and March, so do not compare it with a full year.') : '');
  };
  draw();
  return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Defense contract awards by company'), h('div', { class: 'filters', style: 'margin:0' }, labelled('Fiscal year (April to March)', select(lead, 'year', fiscal().map(y => [y, partYear(y)]), '', draw)))),
    h('p', { class: 'soft small' }, `${AWARDS} Select a bar to see the contracts.`), out, h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => openContracts(core.companies, lead.year) }, 'See every contract')));
}
function contractTable(rows, named = true, step = 50) {
  const title = c => `${db.company[c.company_id].name_en}: ${c.title_en || c.title_ja}`;
  return table([{ t: 'Date', s: c => c.contract_date || null, f: c => c.contract_date ? [h('span', { class: 'd' }, c.contract_date), c.date_basis !== 'signed' ? h('span', { class: 'ja' }, cap(c.date_basis)) : null] : c.fiscal_year === 'Not stated' ? 'Not stated' : [c.fiscal_year, h('span', { class: 'ja' }, 'Year only')] },
    { t: 'Contract', s: c => c.title_en || c.title_ja, f: c => [c.title_en ? val(c.title_en, title(c), { ...c, status: 'published' }) : h('span', { lang: 'ja' }, val(c.title_ja, title(c), { ...c, status: 'published' })), c.title_en && c.title_ja ? h('span', { class: 'ja', lang: 'ja' }, c.title_ja) : null, c.subsidiary ? h('span', { class: 'ja' }, `By ${c.subsidiary}`) : null] },
    ...(named ? [{ t: 'Company', s: c => db.company[c.company_id].name_en, f: c => link(db.company[c.company_id]) }] : []),
    { t: 'Buyer', s: c => c.customer, f: c => [c.customer, c.role !== 'prime' ? h('span', { class: 'ja' }, `Role: ${c.role}`) : null] }, { t: 'How it was awarded', s: c => c.method, f: c => c.method },
    { t: 'Value, ¥\u00a0million', n: 1, s: c => c.value_jpy === '' ? null : +c.value_jpy, f: c => [val(million(+c.value_jpy), title(c), c), c.value_original ? h('span', { class: 'ja' }, c.value_original) : null, listed(c) || c.status === 'N/A' ? null : h('span', { class: 'ja' }, c.tax_basis === 'not stated' ? 'Tax basis not stated' : cap(c.tax_basis))] }], rows, step);
}
function contracts() {
  const out = h('div'), months = uniq(db.contracts.filter(listed).map(c => ({ m: c.contract_date.slice(0, 7) })), 'm').reverse();
  const rowsNow = () => { const ids = new Set(picked().map(c => c.company_id)), q = con.q.toLowerCase();
    return db.contracts.filter(c => ids.has(c.company_id) && (!con.year || c.fiscal_year === con.year) && (!con.month || c.contract_date.startsWith(con.month)) && (!con.customer || KINDS[kindOf(c)] === con.customer) && (!q || `${c.title_en} ${c.title_ja} ${c.customer} ${c.subsidiary} ${db.company[c.company_id].name_en}`.toLowerCase().includes(q))); };
  const draw = () => {
    const rows = rowsNow(), lists = rows.filter(listed), span = con.year ? months.filter(m => rows.some(c => c.contract_date.startsWith(m)) || +m.slice(0, 4) - (m.slice(5) < '04') === +con.year.slice(2)).reverse() : null;
    const over = span ? span.map(m => ({ x: new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), some: lists.filter(c => c.contract_date.startsWith(m)), open: () => { con.month = con.month === m ? '' : m; route(); } })) : fiscal().reverse().map(y => ({ x: y, some: lists.filter(c => c.fiscal_year === y), open: () => { con.year = y; route(); } }));
    out.replaceChildren(h('p', { role: 'status' }, h('b', {}, yen(worth(lists))), ` in ${plural(lists.length, 'contract')} on ministry lists`, rows.length > lists.length ? `, and ${rows.length - lists.length} more announced only by companies` : '', '.'),
      con.month ? null : h('div', { class: 'panel' }, h('h2', {}, `Value signed by ${span ? 'month' : 'fiscal year'}, ¥ billion`), h('p', { class: 'soft small' }, `Ministry lists only. ${span ? 'Select a month to list its contracts.' : `${partYear(fiscal()[0])} only, so the last bar is not a full year. Select a year to see its months.`}`),
        barChart(over.map(p => ({ ...p, value: worth(p.some) })), 'Contract value signed', { width: innerWidth < 860 ? 420 : 900 })),
      h('div', { class: 'panel' }, h('h2', {}, 'Awards by company'), h('p', { class: 'soft small' }, AWARDS), awardBars(picked(), con.year, c => openContracts([c.company_id], con.year))),
      h('div', { class: 'panel' }, h('h2', {}, 'Every contract'), h('p', { class: 'soft small' }, 'Values are in millions of yen, newest first. English titles are our own translations, with the ministry’s Japanese below. Marks such as 3国 are copied as listed; the lists do not explain them. Select a title or value for its source.'), rows.length ? contractTable(rows) : h('p', {}, 'No contract matches these filters.')),
      matched(), covered());
  };
  const search = h('input', { id: 'f-q', type: 'search', placeholder: 'English or 日本語', oninput: e => { con.q = e.target.value; draw(); } });
  search.value = con.q;
  draw();
  return [h('div', { class: 'head' }, h('h1', {}, 'Contracts'), csvBtn('jdib-contracts', rowsNow)),
    h('p', {}, `Contracts signed from April 2023 to ${monthName(lastMonth())}, from the Ministry of Defense’s monthly lists, with other contracts the companies announced.`),
    filterBar(draw, [labelled('Fiscal year', select(con, 'year', fiscal().map(y => [y, partYear(y)]), 'All', () => { con.month = ''; route(); })), labelled('Month', select(con, 'month', months.filter(m => !con.year || +m.slice(0, 4) - (m.slice(5) < '04') === +con.year.slice(2)).map(m => [m, monthName(m)]), 'All', route)), labelled('Found in', select(con, 'customer', KINDS, 'All', draw)), labelled('Search contracts', search)], con), out];
}
// Our sum of the monthly lists beside the agency's own yearly ranking.
function matched() {
  const rows = db.contract_totals.filter(has).map(t => { const some = db.contracts.filter(c => c.company_id === t.company_id && c.subsidiary === t.subsidiary && c.fiscal_year === t.fiscal_year && kindOf(c) === 0), sum = worth(some); return { t, some, sum, gap: (sum / (t.value_jpy_million / 1000) - 1) * 100 }; }).sort((a, b) => a.t.fiscal_year < b.t.fiscal_year ? 1 : a.t.fiscal_year > b.t.fiscal_year ? -1 : b.t.value_jpy_million - a.t.value_jpy_million);
  const worst = Math.max(...rows.filter(r => !r.t.known_gap).map(r => Math.abs(r.gap))), open = rows.filter(r => r.t.known_gap);
  return h('details', { class: 'panel' }, h('summary', {}, h('b', {}, 'Check: do the monthly lists add up?')),
    h('p', { class: 'small' }, `Each year the Acquisition, Technology & Logistics Agency (ATLA) publishes totals for its 20 largest contractors. Our sum of the monthly lists is within ${fmt(worst)}%${open.length ? ', except where marked' : ' in every case'}. The reason for the remaining gaps is not known. Subsidiaries are left out. Central procurement only.`),
    ...open.map(r => h('p', { class: 'small' }, `${db.company[r.t.company_id].name_en}, ${r.t.fiscal_year}: the ministry’s lists show ${r.some.length} contracts worth ${yen(r.sum)}. Its yearly total is ${yen(r.t.value_jpy_million / 1000)} in ${r.t.contract_count}. The other contracts were not found in the lists.`)),
    table([{ t: 'Year', f: r => r.t.fiscal_year }, { t: 'Company', f: r => [link(db.company[r.t.company_id]), r.t.subsidiary ? h('span', { class: 'soft small' }, ` ${r.t.subsidiary}`) : ''] }, { t: 'ATLA total, ¥\u00a0billion', n: 1, f: r => val(bnText(r.t.value_jpy_million / 1000), `${db.company[r.t.company_id].name_en}: ATLA total, ${r.t.fiscal_year}`, r.t) }, { t: 'Our sum, ¥\u00a0billion', n: 1, f: r => bnText(r.sum) }, { t: 'Difference, %', n: 1, f: r => fmt(Math.abs(r.gap) < .05 ? 0 : r.gap) + (r.t.known_gap ? ' *' : '') }, { t: 'ATLA contracts, count', n: 1, f: r => r.t.contract_count }, { t: 'Our contracts, count', n: 1, f: r => String(r.some.length) }], rows));
}
function covered() {
  const w = db.contracts_withheld, n = w.reduce((t, r) => t + +r.contract_count, 0), v = w.reduce((t, r) => t + +r.value_jpy, 0) / 1e9;
  return h('div', { class: 'panel' }, h('h2', {}, 'What these lists cover'), h('ul', {}, [
    'Included: ATLA central procurement from April 2023; ATLA headquarters, its research centers and the ministry’s internal bureau from April 2024.',
    'Not included: contracts signed by Self-Defense Force units, regional defense bureaus and test stations.',
    `The ministry left the supplier’s name blank on ${n} contracts worth ${yen(v)}. They are not assigned to any company.`,
    `The latest list is for ${monthName(lastMonth())}. Newer months are added when the ministry publishes them.`,
    'Companies are matched by their government corporate number. Where a company also announced a listed contract, it is counted once.',
    'Subcontracts, contracts with foreign governments and other announced contracts are shown in their own color because the ministry’s lists do not hold them.'].map(t => h('li', {}, t))));
}

// ---- Overview ----
function overview() {
  const out = h('div'), issue = db.issues.map(i => i.issue).sort().at(-1);
  const tile = (n, one, many) => h('div', {}, h('b', {}, String(n)), n === 1 ? one : many);
  const draw = () => {
    const list = picked(), systems = systemsOf(list), ids = new Set(list.map(c => c.company_id)), count = g => list.filter(c => c.group === g).length;
    if (!list.length) return out.replaceChildren(h('p', { role: 'status' }, 'No company matches these filters.'));
    const shares = newestFor(list, MOD), known = shares.filter(x => x.known).sort((a, b) => b.value - a.value), news = issueEvents(issue).filter(e => about(e).some(id => ids.has(id)));
    out.replaceChildren(
      h('div', { class: 'tiles', role: 'status' }, tile(count('Established'), 'established company', 'established companies'), tile(count('Startup'), 'startup or newcomer', 'startups and newcomers'),
        tile(systems.filter(p => p.lifecycle === 'Active or on order').length, 'system or service active or on order', 'systems and services active or on order'), tile(systems.filter(p => p.lifecycle === 'In development').length, 'system in development', 'systems in development'), tile(db.facilities.filter(f => ids.has(f.company_id) && f.site_status === 'Operating').length, 'operating site mapped', 'operating sites mapped')),
      sizes(list),
      leadPanel(list),
      h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'What they make: systems by platform type'), h('a', { href: '#platforms' }, 'See every system')),
        h('p', { class: 'soft small' }, `${COUNTED} Select a column to see the systems.`),
        tally(systems, 'category').length ? byCategory(systems, name => { core.category = name; location.hash = 'platforms'; }) : h('p', {}, 'No systems match these filters.')),
      h('div', { class: 'three' },
        profits(list),
        ratio(list, BACKLOG, 'How much work is already ordered?', v => `${fmt(v)} times`, 'Order backlog divided by one year of revenue. A small company with one large contract gets a very high number.'),
        ratio(list, CAPEX, 'Is it investing in capacity?', v => `${fmt(v)}%`, 'Capital spending as % of revenue, latest year. Above 100% means it spent more than it earned in sales.')),
      h('p', { class: 'soft small' }, 'For the large manufacturers, backlog and capital spending cover the business segment that contains defense, where one is published. Select a bar to see what a figure covers.'),
      sitesPanel(list),
      h('div', { class: 'panel' }, h('h2', {}, 'Ministry of Defense share of company revenue, %'),
        h('p', { class: 'soft small' }, 'Latest year with a published figure. Exports and other government customers are not included.'),
        known.length ? expand(known, 10, some => shareBars(some.map(x => ({ ...x, note: x.r.period_label })))) : h('p', {}, 'No published figures for these companies.'),
        absent(shares.filter(x => !x.known), 'No published figure') ?? ''),
      h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, `Latest report: ${monthName(issue)}`), h('a', { href: `#report-${issue}` }, 'Open report')), h('p', { class: 'soft small' }, RECENT),
        news.length ? news.slice(0, 5).map(e => eventRow(e)) : h('p', {}, 'No items for these companies.'), news.length > 5 ? h('p', { class: 'small' }, `${news.length - 5} more in the report.`) : null));
  };
  draw();
  return [h('h1', {}, 'Magpie JDIB Tracker'), h('p', { class: 'lead' }, SUMMARY), filterBar(draw), out];
}

// ---- Analysis ----
// Charts that compare groups of companies go here, so the Overview stays short.
function analysis() {
  const out = h('div'), draw = () => out.replaceChildren(fieldPanel(picked()) || h('p', { role: 'status' }, 'This comparison needs startups from at least two fields. Clear a filter to see it.'));
  draw();
  return [h('h1', {}, 'Analysis'), h('p', {}, 'Comparisons between groups of companies. Every figure is worked out from the data in this tracker.'), filterBar(draw), out];
}

// ---- Platforms ----
function platforms() {
  const out = h('div');
  const rowsNow = () => systemsOf(picked()).filter(p => (!sys.lifecycle || p.lifecycle === sys.lifecycle) && (!sys.kind || p.kind === sys.kind)
    && (!sys.q || `${p.name_en} ${p.name_ja} ${p.system_type} ${p.customer} ${p.subsidiary} ${db.company[p.company_id].name_en}`.toLowerCase().includes(sys.q.toLowerCase())));
  const draw = () => {
    const rows = rowsNow(), per = tally(rows, 'company_id'), nothing = () => h('p', {}, 'No systems match these filters.');
    out.replaceChildren(
      h('p', { class: 'soft', role: 'status' }, `${plural(rows.length, 'system or service', 'systems and services')}, ${rows.filter(p => p.lifecycle === 'Active or on order').length} active or on order, ${rows.filter(p => p.lifecycle === 'In development').length} in development`),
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

// ---- Relationships ----
const MAJOR = 'Major bank or securities group';
const HOUSE = 'Trading house', ONLY = { banks: MAJOR, houses: HOUSE };
const OWNERS = [['all', 'Companies, funds and governments'], ['banks', 'Only major bank and securities groups'], ['houses', 'Only trading houses'], ['shared', 'Only owners linked to two or more'], ['people', 'Also people and employee groups']];
const SHORT = { 'Mitsubishi UFJ Financial Group': 'MUFG', 'Mizuho Financial Group': 'Mizuho', 'Sumitomo Mitsui Financial Group': 'Sumitomo Mitsui (SMFG)', 'Sumitomo Mitsui Trust Group': 'Sumitomo Mitsui Trust', 'Nomura Holdings': 'Nomura' };
const PERSONAL = ['Person', 'Employee or partner group'];
const KEYS = { category: [['Established', 'var(--gold)'], ['Startup', 'var(--ink)', 'Startup or newcomer'], ['Subsidiary', 'var(--seg)'], [MAJOR, 'var(--bank)'], [HOUSE, 'var(--house)'], ['Outside', null, 'Outside owner or joint company']], place: [['Japan', 'var(--gold)'], ['Overseas', 'var(--orange)'], ['Not stated', null, 'Location not stated in the source']] };
// Every ownership link, once each, from the subsidiary, shareholder and relationship files.
let allLinks, things;
function links() {
  if (allLinks) return allLinks;
  things = {}; allLinks = [];
  const where = v => v === 'Japan' ? v : !v || v === 'Not stated' ? 'Not stated' : 'Overseas', seen = new Set();
  for (const c of db.companies) things[c.company_id] = { joint: c.company_type === 'Project company', house: c.company_type === HOUSE, id: c.company_id, name: c.name_en, ja: c.name_ja, category: c.group, type: c.group === 'Startup' ? 'Startup or newcomer' : 'Established company', place: where(c.hq_country), country: c.hq_country, big: true };
  // A bank counts as part of its group, so its holdings are drawn from the group.
  const group = Object.fromEntries(db.owners.filter(o => o.group_owner).map(o => [o.owner, o.group_owner]));
  for (const o of db.owners) if (!o.group_owner) things[o.owner] = { id: o.owner, name: o.owner, ja: o.name_ja, joint: o.kind === 'Joint company', category: [MAJOR, HOUSE].includes(o.finance) ? o.finance : 'Outside', major: o.finance === MAJOR, type: o.finance || o.kind, place: where(o.country), country: o.country, basis: o };
  const add = (name, b, type, share, given) => { const a = group[name] ?? name, row = a === name ? given : { ...given, named: name }; if (seen.has(`${a}|${b}`)) return; seen.add(`${a}|${b}`); allLinks.push({ a, b, type, share, row, sub: type === 'Subsidiary', known: share !== '' }); };
  const subs = db.subsidiaries.filter(x => has(x) && !x.until);
  for (const x of subs) if (!x.linked_company_id) things[x.name_en] = { id: x.name_en, name: x.name_en, ja: x.name_ja, category: 'Subsidiary', type: 'Subsidiary', place: where(x.country), country: x.country, parent: x.company_id };
  for (const x of subs) add(subs.some(y => y.company_id === x.company_id && y.name_en === x.held_through) ? x.held_through : x.company_id, x.linked_company_id || x.name_en, 'Subsidiary', x.owned_pct, { ...x, source_id: x.owned_source_id || x.source_id, location: x.owned_source_id && x.owned_source_id !== x.source_id ? '' : x.location });
  for (const x of db.shareholders) if (x.owner) add(x.owner, x.company_id, 'Shareholder', x.percent, x);
  for (const x of db.relationships) add(x.owner, x.owned, things[x.owned].joint ? 'Joint company owner' : 'Investor', x.percent, x);
  // A large-shareholding report replaces an older figure for the same owner and company. The older one stays in the note.
  for (const x of db.holding_reports.filter(r => r.current === 'yes')) {
    const old = allLinks.find(l => l.b === x.company_id && l.a === (group[x.owner] ?? x.owner));
    if (old && old.known && old.row.as_of >= x.as_of) continue;
    const row = { ...x, named: x.filer === x.owner ? '' : x.filer, footnote: [x.footnote, old?.known && `The list of largest shareholders gave ${shareText(old)} on ${old.row.as_of}.`].filter(Boolean).join(' ') };
    if (old) Object.assign(old, { type: 'Large-shareholding report', share: x.percent, known: true, row }); else add(x.owner, x.company_id, 'Large-shareholding report', x.percent, row);
  }
  return allLinks;
}
const owns = id => links().filter(l => l.a === id), ownedBy = id => links().filter(l => l.b === id);
const shareText = l => l.known ? `${fmt(l.share, 2).replace(/\.?0+$/, '')}%` : 'Share not published';
const openLink = l => show(`${things[l.a].name} and ${things[l.b].name}`, { ...l.row, share_text: l.known ? shareText(l) : '', period_label: dated(l), status: l.known ? 'published' : 'N/A', na_reason: l.known ? '' : l.row.na_reason || 'not found', footnote: [l.row.named && `Named in the source as ${l.row.named}.`, l.row.held_through && l.row.held_through !== l.a && `Held through: ${l.row.held_through}.`, l.row.footnote].filter(Boolean).join(' ') });
const openThing = id => { location.hash = `relationships-${encodeURIComponent(id)}`; };
function drawn(id) {
  const t = things[id], n = [[owns(id).length, 'holding'], [ownedBy(id).length, 'owner']].filter(([k]) => k).map(([k, w]) => plural(k, w)).join(' and ');
  return { ...t, label: SHORT[id], mid: t.major || t.category === HOUSE, color: KEYS[web.by].find(([k]) => k === t[web.by])[1] ?? undefined, text: `${t.name}: ${t.type.toLowerCase()}, ${n} shown`, open: () => openThing(id) };
}
const mapKey = () => h('div', { class: 'key' }, KEYS[web.by].map(([k, color, name]) => h('span', {}, h('i', { class: 'dot', style: color ? `background:${color};border-color:${color}` : 'background:none;border-color:var(--ink)' }), name ?? k)),
  h('span', {}, h('i', { style: 'border-color:var(--seg)' }), 'Subsidiary'), h('span', {}, h('i', { style: 'border-color:var(--ink)' }), 'Shareholding'), h('span', {}, h('i', { class: 'dash' }), 'Share not published (most startup investors)'));
const colorBy = draw => labelled('Color by', select(web, 'by', [['category', 'Category'], ['place', 'Location']], '', draw));
const linkTable = rows => table([{ t: 'Owner', s: l => things[l.a].name, f: l => thing(l.a) }, { t: 'Owns or invests in', s: l => things[l.b].name, f: l => thing(l.b) }, { t: 'Type', s: l => l.type, f: l => [l.type, l.row.named ? h('span', { class: 'ja' }, `By: ${l.row.named}`) : null, l.row.held_through ? h('span', { class: 'ja' }, `Through: ${l.row.held_through}`) : null] },
  { t: 'Share, %', n: 1, s: l => l.known ? +l.share : null, f: l => h('button', { class: l.known ? 'val' : 'val na', onclick: () => openLink(l) }, l.known ? shareText(l) : 'N/A') }, { t: 'As of', s: l => dated(l), f: l => dated(l) }], rows, 25);
// The date of the holding, or of the source. An undated page shows when it was read.
const dated = l => { const s = db.source[l.row.source_id]; return !l.sub && /^\d{4}/.test(l.row.as_of) ? l.row.as_of : s.published === 'undated' ? `Undated, read ${s.checked}` : s.published; };
const thing = id => h('a', { href: `#relationships-${encodeURIComponent(id)}` }, things[id].name);
const linkRows = rows => rows.map(l => ({ owner: things[l.a].name, owner_ja: things[l.a].ja, owner_type: things[l.a].type, owner_country: things[l.a].country || 'Not stated', owned: things[l.b].name, owned_ja: things[l.b].ja, owned_type: things[l.b].type, owned_country: things[l.b].country || 'Not stated', link: l.type, percent: l.known ? l.share : 'N/A', named_in_source_as: l.row.named ?? '', held_through: l.row.held_through ?? '', as_of: dated(l), footnote: l.row.footnote, source_id: l.row.source_id }));
// Links to draw for the chosen companies. A joint company brings all of its owners with it.
function chosen() {
  const ids = new Set(picked().map(c => c.company_id)), linked = id => new Set([...owns(id).map(l => l.b), ...ownedBy(id).map(l => l.a)]).size;
  const core1 = l => ids.has(l.a) || ids.has(l.b) || ids.has(things[l.a].parent), joint = new Set(links().filter(core1).flatMap(l => [l.a, l.b]).filter(id => things[id].joint));
  // An owner that is itself owned brings its parent, such as NTT above NTT Data Group.
  const above = new Set(links().filter(core1).map(l => l.a).filter(id => !things[id].big));
  if (ONLY[web.who]) return links().filter(l => (things[l.a].category === ONLY[web.who] || web.who === 'houses' && things[l.a].house && l.type !== 'Subsidiary') && ids.has(l.b));
  return links().filter(l => (core1(l) || joint.has(l.b) || above.has(l.b)) && (web.who === 'people' || !PERSONAL.includes(things[l.a].type)) && (web.who !== 'shared' || !['Outside', HOUSE].includes(things[l.a].category) || linked(l.a) > 1));
}
const roomy = () => Math.min(1104, main.clientWidth - 76);
function relationships() {
  const out = h('div');
  const draw = () => {
    links();
    const list = picked(), rows = chosen(), banks = web.who === 'banks', houses = web.who === 'houses', ids = [...new Set([...rows.flatMap(l => [l.a, l.b]), ...(banks || houses ? list.map(c => c.company_id) : [])])], read = h('p', { class: 'readout', role: 'status' });
    const hint = n => read.replaceChildren(...n ? [h('b', {}, n.name), `. ${n.type}${n.country && n.country !== 'Not stated' ? `, ${n.country}` : ''}. `, summary(n.id)] : [h('b', {}, `${plural(rows.length, 'link')} between ${plural(ids.length, 'company or owner', 'companies and owners')}. `), 'Point at a dot to see the shares, or select it to see its owners and what it owns.']);
    hint();
    const shared = ids.map(id => ({ id, to: rows.filter(l => l.a === id && l.type !== 'Subsidiary') })).filter(x => x.to.length > 1).sort((a, b) => b.to.length - a.to.length || (things[a.id].name < things[b.id].name ? -1 : 1));
    out.replaceChildren(h('div', { class: 'panel' }, mapKey(), read, ids.length ? relationMap(ids.map(drawn), rows.map(l => ({ ...l, share: l.known ? shareText(l) : '' })), roomy(), hint) : h('p', {}, 'No links match these filters.'),
      banks ? h('p', { class: 'note' }, 'A company with no line has no major group among the holders we can see. That does not mean it has no bank investor. The table below says what can be seen for each company.') : null,
      houses ? h('p', { class: 'note' }, 'A trading house is a large Japanese company that trades and invests in many industries. The ', val('Japan Foreign Trade Council', 'Which companies are trading houses', { source_id: db.owners.find(o => o.finance === HOUSE).type_source_id, location: 'p.6' }), ' names seven. Those not drawn were not found as holders here.') : null,
      absent(list.filter(c => !ids.includes(c.company_id)).map(c => ({ name: c.name_en, open: () => go(c) })), 'No link found, so not drawn') ?? '',
      h('p', { class: 'soft small', style: 'margin-top:10px' }, `${SUBS_RULE} ${TRUST_RULE} `, h('button', { class: 'link', onclick: () => document.getElementById('s-trust').scrollIntoView() }, 'See the trust banks and their shares'))),
    bankPanel(list),
    shared.length ? h('div', { class: 'panel' }, h('h2', {}, 'Who holds stakes in more than one company'), h('p', { class: 'soft small' }, 'Subsidiaries are not counted here.'),
      table([{ t: 'Owner', s: x => things[x.id].name, f: x => thing(x.id) }, { t: 'Type', s: x => things[x.id].type, f: x => things[x.id].type }, { t: 'Holds stakes in', f: x => x.to.flatMap((l, i) => [i ? ', ' : '', thing(l.b), ' ', h('button', { class: 'val soft', onclick: () => openLink(l) }, l.known ? shareText(l) : 'share N/A')]) }, { t: 'Companies, count', n: 1, s: x => x.to.length, f: x => String(x.to.length) }], shared, 12)) : '',
    h('div', { class: 'panel' }, h('h2', {}, 'Every link shown'), h('p', { class: 'soft small' }, 'Select a share to see its source. N/A means the source names the owner but not the share.'), linkTable(rows)),
    coverPanel(list), trustPanel(list));
  };
  draw();
  return [h('div', { class: 'head' }, h('h1', {}, 'Relationships'), h('button', { class: 'btn', onclick: () => download('jdib-relationships', linkRows(chosen())) }, 'Download CSV')),
    h('p', {}, 'Who owns whom. Each dot is a company or an owner, and each line is an ownership link. Large dots are the companies tracked here.'),
    filterBar(draw, [labelled('Owners shown', select(web, 'who', OWNERS, '', draw)), colorBy(draw)]), out];
}
const summary = id => [[ownedBy(id), 'Owned by', 'a'], [owns(id), 'Holds stakes in', 'b']].filter(([l]) => l.length).map(([l, text, end]) => `${text} ${l.slice(0, 4).map(x => things[x[end]].name).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}.`).join(' ');
const SUBS_RULE = 'Only subsidiaries related to defense are included: those that appear in the Ministry of Defense’s contract lists, or that a source ties to defense or government security work.';
const TRUST_RULE = 'Trust banks and custodians that hold shares on behalf of others are not drawn.';
const held = id => db.shareholders.filter(x => x.company_id === id && has(x) && !x.owner), topTen = id => db.shareholders.filter(x => x.company_id === id && has(x));
const pct = v => `${fmt(v, 2)}%`, listOf = (items, make) => items.flatMap((x, i) => [i ? ', ' : '', make(x)]);
// Which of the main financial groups hold each company, and how far that can be known.
function bankPanel(list) {
  const seen = c => { const n = topTen(c.company_id); return n.length > 1 ? `Ten largest shareholders, and holders that filed a large-shareholding report. ${held(c.company_id).length} of the ten are accounts held for others.` : n.length ? `Wholly owned by ${n[0].holder.split(' (')[0]}.` : 'Only investors that were named in public. No full list is published.'; };
  const rows = list.map(c => ({ c, found: ownedBy(c.company_id).filter(l => things[l.a].major).sort((a, b) => b.share - a.share), old: db.holding_reports.filter(r => r.company_id === c.company_id && r.current === 'no' && things[r.owner]?.major) })).sort((a, b) => b.found.length - a.found.length || a.c.name_en.localeCompare(b.c.name_en));
  const groups = db.owners.filter(o => o.finance === MAJOR).map(o => ({ o, to: owns(o.owner).filter(l => rows.some(r => r.c.company_id === l.b)).sort((a, b) => b.known - a.known || b.share - a.share) })).sort((a, b) => b.to.length - a.to.length);
  const stake = (l, end) => h('span', { class: 'd' }, thing(l[end]), ' ', h('button', { class: 'val soft', onclick: () => openLink(l) }, l.known ? shareText(l) : 'share N/A'));
  return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Major bank and securities groups'), h('button', { class: 'btn quiet', onclick: () => { web.who = web.who === 'banks' ? 'all' : 'banks'; route(); } }, web.who === 'banks' ? 'Show every owner on the map' : 'Show only these on the map')),
    h('p', { class: 'soft small' }, 'These are the groups Japan’s Financial Services Agency names as important to the whole financial system. Two more on its list, Norinchukin Bank and Daiwa Securities, were not found as holders here. Shares can include those a group manages for its clients. Loans are not covered.'),
    table([{ t: 'Group', s: g => g.o.owner, f: g => [thing(g.o.owner), h('span', { class: 'ja', lang: 'ja' }, g.o.name_ja)] }, { t: 'Holds shares in', f: g => g.to.length ? listOf(g.to, l => stake(l, 'b')) : 'None of these companies' }, { t: 'Companies, count', n: 1, s: g => g.to.length, f: g => String(g.to.length) }], groups),
    h('h3', {}, 'By company'),
    table([{ t: 'Company', s: r => r.c.name_en, f: r => thing(r.c.company_id) }, { t: 'Major groups found', s: r => r.found.length, f: r => [r.found.length ? listOf(r.found, l => stake(l, 'a')) : h('span', { class: 'na' }, 'None found'), r.old.length ? h('span', { class: 'ja' }, 'Before 2025-12: ', listOf(r.old, x => h('button', { class: 'val', onclick: () => show(`${r.c.name_en}: ${x.filer}`, { ...x, share_text: pct(x.percent) }) }, `${x.filer} ${pct(x.percent)}`))) : null] }, { t: 'What we can see', f: r => seen(r.c) }], rows, 20));
}
// How much of each company's ownership and group is on the map.
function coverPanel(list) {
  const rows = list.map(c => { const id = c.company_id, ten = topTen(id); return { c, ten, low: ten.length > 1 ? ten.reduce((a, b) => +b.percent < +a.percent ? b : a) : null, trust: held(id).length, filed: db.holding_reports.filter(x => x.company_id === id && x.current === 'yes').length, subs: subsOf(id).length, all: factsOf(id, 'Subsidiaries in the group')[0] }; });
  return h('div', { class: 'panel' }, h('h2', {}, 'How complete is it?'), h('ul', {}, [
    'Shareholders: the ten largest that each listed company publishes. The cutoff is a rank, not a percentage, so the smallest share shown differs by company.',
    'Large-shareholding reports: anyone holding more than 5% of a listed company must report it. We use the latest report from each holder since 2023, by date. A holder can stop reporting after it falls to 5% or less, so old figures may have changed.',
    'Investors in private companies: only those named in public. The shares they hold are not published, so their lines are dashed.', `Subsidiaries: ${SUBS_RULE}`, 'Location is where the company or owner is based, as far as a source shows it.'].map(x => h('li', {}, x))),
    table([{ t: 'Company', s: r => r.c.name_en, f: r => link(r.c) }, { t: 'Largest shareholders published, count', n: 1, s: r => r.ten.length, f: r => r.ten.length ? String(r.ten.length) : h('span', { class: 'soft small' }, 'Not published') },
      { t: 'Smallest share in that list', n: 1, s: r => r.low && +r.low.percent, f: r => r.low ? val(pct(r.low.percent), `${r.c.name_en}: ${r.low.holder}`, r.low) : '' }, { t: 'Trust banks and custodians among them, not drawn, count', n: 1, s: r => r.trust, f: r => r.ten.length ? String(r.trust) : '' }, { t: 'Holders with a large-shareholding report, count', n: 1, s: r => r.filed, f: r => String(r.filed) },
      { t: 'Defense subsidiaries shown, count', n: 1, s: r => r.subs, f: r => String(r.subs) }, { t: 'All subsidiaries reported, count', n: 1, s: r => r.all && +r.all.value_num, f: r => r.all ? val(r.all.value_num, `${r.c.name_en}: subsidiaries in the group`, r.all) : h('span', { class: 'soft small' }, 'Not found') }], rows, 20));
}
const trustItem = id => x => h('button', { class: 'val', onclick: () => show(`${db.company[id].name_en}: ${x.holder}`, { ...x, share_text: pct(x.percent) }) }, `${x.holder} ${pct(x.percent)}`), trustList = id => listOf(held(id), trustItem(id));
function trustPanel(list) {
  const rows = list.filter(c => held(c.company_id).length);
  return rows.length ? h('div', { class: 'panel', id: 's-trust' }, h('h2', {}, 'Trust banks and custodians not drawn'), h('p', { class: 'soft small' }, `${TRUST_RULE} The true owners are not named, so a line to them would suggest links that may not exist. These are the accounts among each company’s ten largest shareholders.`),
    table([{ t: 'Company', s: c => c.name_en, f: link }, { t: 'Trust bank or custodian, % of shares', f: c => trustList(c.company_id) }, { t: 'Total, %', n: 1, s: c => sumHeld(c.company_id), f: c => fmt(sumHeld(c.company_id), 2) }], rows, 20)) : '';
}
const sumHeld = id => held(id).reduce((a, x) => a + +x.percent, 0);
// One company or owner with its direct links. Subsidiaries of subsidiaries are indented under the company that holds them.
function family(id, first = 12) {
  const row = (l, node, depth = 0) => ({ node: drawn(node), share: `${shareText(l)}, ${l.type === 'Large-shareholding report' ? `reported ${dated(l)}` : l.type.toLowerCase()}`, known: l.known, sub: l.sub, depth, source: () => openLink(l) }), far = l => things[l.a === id ? l.b : l.a], big = (a, b) => (b.known - a.known) || b.share - a.share || !!far(b).big - !!far(a).big || (far(a).name < far(b).name ? -1 : 1);
  const up = ownedBy(id).slice().sort(big), down = owns(id).slice().sort(big).flatMap(l => [row(l, l.b), ...(l.sub ? owns(l.b).filter(k => k.sub).map(k => row(k, k.b, 1)) : [])]), box = h('div');
  const most = Math.max(up.length, down.length), draw = all => { const n = all ? most : first; box.replaceChildren(ownerTree(drawn(id), up.slice(0, n).map(l => row(l, l.a)), down.slice(0, n), roomy()), most > first ? h('button', { class: 'btn quiet', onclick: () => draw(!all) }, all ? 'Show fewer' : `Show all: ${[[up.length, 'owner'], [down.length, 'holding']].filter(([k]) => k).map(([k, w]) => plural(k, w)).join(' and ')}`) : ''); };
  draw(false);
  return box;
}
function hidden(id) {
  const notes = [held(id).length ? h('div', { class: 'note' }, `Trust banks and custodians holding shares on behalf of others are not drawn. Together they hold ${fmt(sumHeld(id), 2)}%:`, h('ul', {}, held(id).map(x => h('li', {}, trustItem(id)(x))))) : null, things[id].big || things[id].parent ? h('p', { class: 'note' }, SUBS_RULE) : null];
  return h('div', {}, notes);
}
function relation(id) {
  links();
  const part = db.owners.find(o => o.owner === id && o.group_owner);
  if (part) return relation(part.group_owner);
  const t = things[id];
  if (!t) return [h('h1', {}, 'Company not found'), h('p', {}, h('a', { href: '#relationships' }, 'Show the whole map'))];
  const out = h('div'), rows = [...ownedBy(id), ...owns(id)], draw = () => out.replaceChildren(mapKey(), family(id), hidden(id));
  draw();
  return [h('p', { style: 'margin-top:20px' }, h('a', { href: '#relationships' }, 'Back to the whole map')), h('h1', {}, t.name, ' ', t.ja && t.ja !== t.name ? h('span', { lang: 'ja' }, t.ja) : ''),
    h('p', { class: 'soft' }, `${t.type} · ${t.country && t.country !== 'Not stated' ? t.country : 'Location not stated'}`), t.big ? h('p', {}, h('a', { href: `#company-${id}` }, 'Open company page')) : null,
    h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, 'Owners and holdings'), h('div', { class: 'filters', style: 'margin:0' }, colorBy(draw))), h('p', { class: 'soft small' }, `${innerWidth < 860 ? 'Owners are above and holdings below.' : 'Owners are on the left and holdings on the right.'} Select a name to move to it, or a share to see its source.`), out),
    h('div', { class: 'panel' }, h('h2', {}, 'As a table'), linkTable(rows))];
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
        { t: 'Category', s: c => c.group + c.field, f: c => [c.group, c.field ? h('span', { class: 'ja' }, c.field) : null] },
        { t: 'Type', s: c => c.company_type, f: c => c.company_type },
        { t: 'Ownership', s: c => c.ownership_category, f: c => h('button', { class: 'val', onclick: () => show(`${c.name_en}: ownership`, { ...label(c), footnote: c.ownership_note }) }, c.ownership_category) },
        { t: 'Makes', f: c => c.makes },
        ...[['Active or on order', 'Active or on order, count'], ['In development', 'Systems in development, count'], ['Status not stated', 'Listed by the company, status not stated, count']].map(([k, t]) => ({ t, n: 1, s: c => inState(c.company_id, k),
          f: c => { const n = inState(c.company_id, k); return n ? h('button', { class: 'link', 'aria-label': `${c.name_en}: ${n}, ${k.toLowerCase()}`, onclick: () => { only({ companies: [c.company_id] }); sys.lifecycle = k; location.hash = 'platforms'; } }, String(n)) : '0'; } })),
        { t: 'Revenue, ¥\u00a0billion', n: 1, s: c => figure(c, 'Revenue'), f: c => cell(c, 'Revenue', bn) },
        { t: 'Ministry of Defense share, % of revenue', n: 1, s: c => figure(c, MOD), f: c => cell(c, MOD, r => `${fmt(r.value_num)}%`) },
        { t: 'Why it is included', f: why },
      ], rows)) : h('p', {}, 'No company matches these filters.'));
  };
  const search = h('input', { id: 'f-q', type: 'search', placeholder: 'English or 日本語', oninput: e => { extra.q = e.target.value; draw(); } });
  search.value = extra.q;
  const exportRows = () => rowsNow().map(c => {
    const o = { ...c, active_systems_count: inState(c.company_id, 'Active or on order'), in_development_systems_count: inState(c.company_id, 'In development'), status_not_stated_systems_count: inState(c.company_id, 'Status not stated'), defense_subsidiaries: subsOf(c.company_id).map(x => x.name_en).join('; ') };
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
  // A figure as first reported, kept beside the restated one.
  const before = (m, y) => { const r = db.facts.find(f => f.company_id === id && f.measure === m && f.period_label === y && f.basis === 'as first reported'); return r && { value: +r.value_num, open: () => show(name(`${m}, ${y}, as first reported`), r) }; };
  const series = m => ys.map(y => { const r = at(id, m, y); return { x: y.replace('FY20', 'FY'), value: r && has(r) ? +r.value_num : null, open: r && (() => show(name(`${m}, ${y}`), r)), first: before(m, y) }; });
  const money = m => series(m).map(p => ({ ...p, value: p.value === null ? null : p.value / 1000, first: p.first && { ...p.first, value: p.first.value / 1000 } }));
  const any = s => s.some(p => p.value !== null);
  const none = (m) => { const r = factsOf(id, m).at(-1); return h('p', {}, r ? val('', name(m), r) : blank(), ` for every year. ${r?.footnote ?? ''}`); };
  const panel = (key, title, ...kids) => h('section', { class: 'panel', id: `s-${key}` }, h('h2', {}, title), ...kids);
  const mod = series(MOD), line = series(LINE), def = money('Defense & Space revenue'), modSales = money('Sales to Ministry of Defense');
  // Says in words where a restatement breaks the series, with both figures.
  const changed = (points, text) => { const p = points.find(q => q.first); return p ? h('p', { class: 'note' }, `${p.x} changed after it was first reported: `, h('button', { class: 'val', onclick: p.first.open }, text(p.first.value)), ' as first reported, ', h('button', { class: 'val', onclick: p.open }, text(p.value)), ` restated. ${at(id, 'Revenue', p.x.replace('FY', 'FY20'))?.footnote ?? ''} Earlier years were not restated, so do not compare across this line.`) : null; };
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

  const asOf = of('people').map(r => r.as_of).filter(d => /^\d{4}/.test(d)).sort().at(-1);
  const timeline = db.events.filter(e => e.decision === 'include' && about(e).includes(id)).sort((a, b) => a.event_date < b.event_date ? 1 : -1);
  const body = [
    add('finances', 'Finances by year', 'finances', finRows.filter(r => !other.includes(r)),
      h('p', { class: 'small' }, 'Money is in billions of Japanese yen (¥ billion). ', h('span', { class: 'soft' }, c.fiscal_note)),
      table([{ t: 'Figure', f: m => m }, { t: 'Unit', f: m => h('span', { class: 'soft' }, unitOf(m)) }, ...ys.map(y => ({ t: y, n: 1, f: m => { const r = at(id, m, y); return r ? val(unitOf(m) === '¥ billion' ? bn(r) : fmt(r.value_num), name(`${m}, ${y}`), r) : blank(); } }))], yearly),
      firsts.length ? h('p', { class: 'small', style: 'margin-top:12px' }, 'FY2024 as first reported, before revenue was restated: ', firsts.flatMap((r, i) => [i ? '; ' : '', `${r.measure} `, val(show1(r), name(r.measure), r)]), '.') : null),
    other.length ? add('other', 'Other financial figures', 'other-finances', other, table([{ t: 'Figure', f: r => r.measure }, { t: 'Period', f: r => r.period_label }, { t: 'Value and unit', n: 1, f: r => val(show1(r), name(r.measure), r) }], other)) : null,
    add('sector', 'Defense revenue by sector', 'sectors', of('sector_shares'), h('p', { class: 'soft small' }, 'Each figure is % of the company’s defense revenue.'),
      table([{ t: 'Year', f: r => r.period_label }, ...['air', 'land', 'sea', 'space', 'unassigned'].map(k => ({ t: `${cap(k)}, %`, n: 1, f: r => r[`${k}_pct`] === '' ? val('', name(`${k} share`), { ...r, status: 'N/A', na_reason: r.na_reason || 'not disclosed' }) : val(`${r.approximate === 'yes' ? 'about ' : ''}${r[`${k}_pct`]}%`, name(`${k} share`), r) })), { t: 'Company’s own groups', f: r => r.company_groups }],
        of('sector_shares').filter(r => r.measure === 'defense revenue').sort((a, b) => a.period_label < b.period_label ? 1 : -1))),
    add('subsidiaries', 'Defense subsidiaries', 'subsidiaries', of('subsidiaries'), subsidiaries(id, name)),
    add('systems', 'Systems and services', 'systems', of('platforms'),
      h('p', { class: 'soft small' }, COUNTED), tally(of('platforms'), 'category').length ? byCategory(of('platforms'), name => { only({ companies: [id], category: name }); location.hash = 'platforms'; }) : null,
      systemTable(of('platforms'), false, true)),
    add('sites', 'Facilities', 'facilities', of('facilities'), h('p', { class: 'soft small' }, 'Pins mark the city or town, not the exact address.'), h('div', { class: 'grid', style: 'margin-bottom:0' }, siteMap(japan, siteRows(of('facilities')), openSites), of('facilities').length ? siteTable(of('facilities'), false) : h('p', {}, 'No named site in Japan found in the sources read so far.'))),
    add('plants', 'Plants and capabilities', 'plants', facts('plants'), plants(facts('plants'), name, show1)),
    add('contracts', 'Contracts', 'contracts', of('contracts'), ...companyContracts(c, of('contracts'))),
    add('people', 'Executives and board', 'people', of('people'), h('p', { class: 'soft small' }, `A snapshot, not a live list. ${asOf ? `The latest date in the sources is ${asOf}.` : 'The sources give no date.'}`), table([{ t: 'Name', f: r => [r.subsidiary ? h('span', { class: 'ja' }, r.subsidiary) : null, r.name_en || h('span', { lang: 'ja' }, r.name_ja), r.name_en && r.name_ja && r.name_ja !== r.name_en ? h('span', { class: 'ja', lang: 'ja' }, r.name_ja) : null] }, { t: 'Role', f: r => val(r.role, name(r.name_en || r.name_ja), r) }, { t: 'As of', f: r => cap(r.as_of || 'undated') }], of('people'))),
    add('owners', 'Largest shareholders', 'shareholders', of('shareholders'), h('p', { class: 'small' }, c.ownership_note, ' ', h('a', { href: `#relationships-${id}` }, 'See owners and holdings as a map')), of('shareholders').length ? table([{ t: 'Shareholder', f: r => r.holder }, { t: 'Share, % of shares', n: 1, f: r => val(`${fmt(r.percent, 2)}%`, name(r.holder), r) }, { t: 'As of', f: r => r.as_of }], of('shareholders')) : null,
      of('holding_reports').length ? [h('h3', {}, 'Large-shareholding reports'), h('p', { class: 'soft small' }, 'Filed by holders of more than 5%. Latest report from each holder since 2023. Can include shares managed for clients.'), table([{ t: 'Filed by', f: r => r.filer }, { t: 'Share, % of shares', n: 1, f: r => val(pct(r.percent), name(r.filer), r) }, { t: 'As of', f: r => r.as_of }], of('holding_reports'))] : null),
    add('checks', 'Sources checked', 'source-checks', of('source_checks'), h('p', { class: 'soft small' }, 'What was searched for this company, and when. A gap here means a gap in the page above.'), checkList(id), newsList(id)),
    add('timeline', 'Timeline', 'timeline', timeline, timeline.length ? timeline.map(e => eventRow(e, false, id)) : h('p', {}, 'No defense items found in the months covered so far.')),
  ];
  return [
    h('h1', {}, c.name_en, c.name_ja.toUpperCase() !== c.name_en.toUpperCase() && [' ', h('span', { lang: 'ja' }, c.name_ja)]),
    h('p', { class: 'soft' }, `${c.group} · ${c.company_type} · ${c.ownership_category} · ${PROFILE[c.profile]}`),
    h('p', {}, `${c.makes}. Headquarters: ${c.hq_country}. Included because: `, why(c)),
    h('div', { class: 'jump' }, sections.map(([k, t]) => h('button', { onclick: () => document.getElementById(`s-${k}`).scrollIntoView() }, t))),
    h('div', { class: 'grid' },
      panel('rev', 'Company revenue, ¥ billion', any(money('Revenue')) ? [barChart(money('Revenue'), 'Company revenue'), changed(money('Revenue'), v => yen(v))] : none('Revenue')),
      panel('def', defTitle, useLine ? h('p', { class: 'soft small' }, line1.footnote) : null, any(useLine ? def : modSales) ? barChart(useLine ? def : modSales, defTitle) : none(MOD))),
    any(mod) || any(line) ? h('div', { class: 'panel' }, h('h2', {}, 'Defense share of company revenue, %'),
      any(line) ? h('div', { class: 'key' }, h('span', {}, h('i'), `${lineName} (calculated)`), h('span', {}, h('i', { class: 'dash' }), 'Ministry of Defense (published)')) : h('p', { class: 'soft small' }, 'Ministry of Defense sales, as published.'),
      lineChart(any(line) ? [{ points: line, color: 'var(--gold)' }, { points: mod, color: 'var(--ink)', dash: true }] : [{ points: mod, color: 'var(--gold)' }], 'Defense share of company revenue'), changed(any(line) ? line : mod, v => `${fmt(v)}%`)) : null,
    glance(id, c, money, any, name, facts('plants')),
    ...body,
  ];
}
function companyContracts(c, rows) {
  if (!rows.length) return [h('p', {}, 'No contract was found in the ministry’s lists or the company’s announcements.')];
  const years = [...fiscal(), ...uniq(rows, 'fiscal_year').filter(y => !fiscal().includes(y))], of = (y, k) => rows.filter(r => r.fiscal_year === y && kindOf(r) === k && r.status !== 'N/A');
  const cell = k => ({ t: `${KINDS[k]}, ¥\u00a0billion`, n: 1, f: y => { const s = of(y, k); const silent = rows.filter(r => r.fiscal_year === y && kindOf(r) === k && r.status === 'N/A').length, more = silent ? h('span', { class: 'ja' }, `${silent} without an amount`) : null;
    return s.length ? [bnText(worth(s)), h('span', { class: 'ja' }, plural(s.length, 'contract')), more] : more ?? h('span', { class: 'soft small' }, k === 1 && y === 'FY2023' ? 'Lists start April 2024' : 'None found'); } });
  return [h('p', { class: 'soft small' }, AWARDS), table([{ t: 'Fiscal year signed', f: y => /^FY/.test(y) ? h('button', { class: 'link', onclick: () => openContracts([c.company_id], fiscal().includes(y) ? y : '') }, partYear(y)) : y }, cell(0), cell(1), cell(2)], years),
    h('h3', {}, 'Newest contracts'), contractTable(rows, false, 10), h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => openContracts([c.company_id]) }, 'Search and filter these contracts'))];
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
    h('p', { class: 'note' }, SUBS_RULE), table([{ t: 'Subsidiary', s: x => x.name_en, f: x => [val(x.name_en, x.name_en, x), x.name_ja ? h('span', { class: 'ja', lang: 'ja' }, x.name_ja) : null, db.company[x.linked_company_id] ? h('span', { class: 'ja' }, 'Has its own page: ', link(db.company[x.linked_company_id])) : null] },
      { t: 'Owned, % of shares', n: 1, f: x => x.until ? h('span', { class: 'soft small' }, `Former, to ${x.until}`) : x.owned_pct ? `${fmt(x.owned_pct, 0)}%` : h('span', { class: 'soft small' }, 'Not found') }, { t: 'What it does', f: x => x.role }, { t: 'Where', f: x => x.place }, { t: 'Established', f: x => x.established || h('span', { class: 'soft small' }, 'Not found') },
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
const RECENT = 'Most recent events, newest first. They are not ranked by importance.';
const about = e => [e.company_id, ...(e.also_company_ids ? e.also_company_ids.split(';') : [])];
const issueEvents = (m, d = 'include') => db.events.filter(e => e.issue === m && e.decision === d).sort((a, b) => a.event_date < b.event_date ? 1 : a.event_date > b.event_date ? -1 : 0);
const cite = e => val(e.headline, e.headline, { ...e, status: 'published', period_label: e.event_date });
function eventRow(e, named = true, here = e.company_id) {
  const others = named === false ? about(e).filter(id => id !== here) : about(e), tags = others.flatMap((id, i) => [i ? ', ' : ' ', link(db.company[id])]);
  return h('div', { class: 'event' },
    h('div', {}, h('span', { class: 'soft small' }, `${e.event_date} `), e.category ? h('span', { class: 'tag' }, cap(e.category)) : null, named === false && tags.length ? h('span', { class: 'soft small' }, ' With') : null, tags),
    h('p', {}, h('b', {}, cite(e))), e.summary ? h('p', {}, e.summary) : null,
    h('p', { class: 'soft small' }, e.subsidiary ? `Subsidiary: ${e.subsidiary}. ` : '', `Published ${e.published_date}.`, named === 'reason' ? ` ${e.reason}` : ''));
}
const TYPES = ['contract', 'delivery or launch', 'results', 'partnership', 'company change', 'safety'];
const shortMonth = m => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
// Months side by side: what kind of items each report holds, and which companies they are about.
function compare() {
  const months = db.issues.map(i => i.issue).sort().slice(-12), n = (m, test) => issueEvents(m).filter(test).length;
  const points = k => months.map(m => ({ x: shortMonth(m), value: n(m, e => e.category === k), open: () => { location.hash = `report-${m}`; } }));
  const counts = (first, rows, test) => table([first, ...months.map(m => ({ t: shortMonth(m), n: 1, f: r => String(n(m, e => test(r, e))) }))], rows, 15);
  const named = db.companies.filter(c => months.some(m => n(m, e => about(e).includes(c.company_id))));
  return h('div', { class: 'panel' }, h('h2', {}, 'How the months compare'), h('p', { class: 'soft small' }, 'Number of items in each report. More items means more news was found, not more spending. An event about two companies counts once in the totals and is shown for both companies.'),
    h('div', { class: 'three', style: 'margin-bottom:0' },
      h('div', {}, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'sq' }), 'Defense'), h('span', {}, h('i', { class: 'sq b' }), 'Government security')),
        barChart([{ name: 'Defense', points: points('defense'), color: 'var(--gold)' }, { name: 'Government security', points: points('government security'), color: 'var(--ink)' }], 'Items by month', { digits: 0, width: 340 })),
      counts({ t: 'Kind of item', f: t => cap(t) }, ['all items', ...TYPES], (t, e) => t === 'all items' || e.event_type === t),
      counts({ t: 'Company', f: link }, named, (c, e) => about(e).includes(c.company_id))));
}
function reports() {
  const cell = i => {
    const items = issueEvents(i.issue), kinds = {};
    items.forEach(e => { kinds[e.category] = (kinds[e.category] ?? 0) + 1; });
    return h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, h('a', { href: `#report-${i.issue}` }, monthName(i.issue))), h('a', { href: `#report-${i.issue}` }, 'Open report')),
      h('p', { class: 'soft small' }, `${plural(items.length, 'item')}: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}.`),
      h('p', {}, i.summary),
      i.issue <= lastMonth() ? h('p', { class: 'small' }, `Contracts signed: ${yen(worth(db.contracts.filter(c => listed(c) && c.contract_date.startsWith(i.issue))))}, from the ministry’s lists.`) : null,
      h('h3', {}, 'Most recent items'), h('p', { class: 'soft small' }, RECENT),
      h('ul', {}, items.slice(0, 5).map(e => h('li', {}, cite(e), h('span', { class: 'soft small' }, ` ${about(e).map(id => db.company[id].name_en).join(' and ')}, ${e.event_date}`)))),
      items.length > 5 ? h('p', { class: 'small' }, `And ${items.length - 5} more in the report.`) : null);
  };
  return [h('h1', {}, 'Monthly reports'), compare(), db.issues.slice().sort((a, b) => a.issue < b.issue ? 1 : -1).map(cell)];
}
// Contracts the ministry lists for one month, largest first.
function signed(m) {
  const rows = db.contracts.filter(c => listed(c) && c.contract_date.startsWith(m)).sort((a, b) => b.value_jpy - a.value_jpy);
  const title = h('h2', {}, 'Contracts signed this month');
  if (m > lastMonth()) return h('section', { class: 'panel' }, title, h('p', {}, `The Ministry of Defense had not published its ${monthName(m)} contract lists when this was last checked. The latest is ${monthName(lastMonth())}.`));
  return h('section', { class: 'panel' }, h('div', { class: 'head' }, title, h('button', { class: 'link', onclick: () => openContracts([], '', m) }, 'Open in Contracts')),
    h('p', {}, `${yen(worth(rows))} in ${plural(rows.length, 'contract')} with ${plural(new Set(rows.map(c => c.company_id)).size, 'company', 'companies')} covered here. Largest first.`), contractTable(rows, true, 10));
}
function report(m) {
  const i = db.issues.find(x => x.issue === m);
  if (!i) return [h('h1', {}, 'Report not found')];
  const inc = issueEvents(m), late = inc.filter(e => e.event_date.slice(0, 7) < m), now = inc.filter(e => !late.includes(e)), check = issueEvents(m, 'needs check'), out = issueEvents(m, 'exclude');
  return [
    h('div', { class: 'head' }, h('h1', {}, monthName(m)), csvBtn(`jdib-report-${m}`, () => db.events.filter(e => e.issue === m))),
    h('p', { class: 'soft' }, `Items published ${i.covers_from} to ${i.covers_to}.`),
    i.summary ? h('p', {}, i.summary) : null,
    h('p', { class: 'soft small' }, 'An event about two companies appears once, under the first, with a link to the other.'),
    db.companies.filter(c => now.some(e => e.company_id === c.company_id)).map(c => h('section', { class: 'panel' }, h('h2', {}, link(c)), now.filter(e => e.company_id === c.company_id).map(e => eventRow(e, false)))),
    signed(m),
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
  const about = { companies: 'names, group, type, ownership', facts: 'finances, defense share, products, plants', platforms: 'each system or service, its category, type, status and customer', facilities: 'sites with map positions', subsidiaries: 'defense subsidiaries and their parents', source_checks: 'what was searched for each company, and when', news_items: 'every item on the companies’ own news lists, and what was decided', documents: 'policy documents and laws', sector_shares: 'air, land, sea and space', contracts: 'every award, from ministry lists and companies', contract_totals: 'ATLA’s yearly totals, used as a check', contracts_withheld: 'contracts whose supplier the ministry left blank', people: 'executives and board', shareholders: 'largest holders', holding_reports: 'reports by holders of more than 5%', owners: 'who the shareholders and investors are, and where they are based', relationships: 'investors and joint companies not in the shareholder lists', events: 'timeline items, including those left out', sources: 'every document used', issues: 'monthly reports', audit: 'where each company was found, and whether it was included' };
  return [
    h('h1', {}, 'Data and sources'),
    coverage(),
    checklist(),
    h('div', { class: 'panel' }, h('h2', {}, 'How figures are defined'), h('ul', {},
      [['Ministry of Defense share', 'sales to the ministry divided by company revenue, as published in annual reports. Used for comparisons. Companies may omit customers below 10% of sales.'],
        ['Defense & Space share', 'the company’s own Defense & Space revenue divided by company revenue. Calculated here, and it includes space.'],
        ['Contract award', 'the full value of a contract in the year it was signed. It is not revenue and is not added to revenue.'],
        ['Contract lists', 'read from the ministry’s own files and matched by corporate number. Values are as listed.'],
        ['Active or on order', 'a source says it is in use, in production, being built, ordered, kept in repair under a ministry contract, or now sold or provided. “Status not stated” means the company lists it but no source found says so. Select its name to see what was searched.'],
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
        ['Second reading', 'every published entry is read twice against its source, apart from contracts taken by program from the ministry’s lists. Those are tested against the ministry’s yearly totals.'],
        ['Original source', 'revenue, profit, defense share and contract totals are compared only when the source is an original document. A figure from a database or the press is labeled and left out.'],
        ['Full or short profile', 'a short profile means the company publishes no annual report, so most financial fields are N/A.'],
        ['EDINET filings', 'figures were selected and edited for this site from filings on EDINET.']].map(([k, v]) => h('li', {}, h('b', {}, `${k}: `), v)))),
    h('div', { class: 'panel' }, h('h2', {}, 'Download everything'), table([{ t: 'File', f: k => FILES[k] }, { t: 'Contains', f: k => about[k] }, { t: 'Rows, count', n: 1, f: k => String(db[k].length) }, { t: '', f: k => h('button', { class: 'btn quiet', onclick: () => download(`jdib-${k}`, db[k], !['sources', 'issues', 'contracts_withheld'].includes(k)) }, 'CSV') }], Object.keys(FILES))),
    h('div', { class: 'panel' }, h('h2', {}, `Sources (${db.sources.length})`), table([{ t: 'Document', f: s => h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title) }, { t: 'Type', f: s => cap(s.source_type) }, { t: 'Published', f: s => s.published }, { t: 'Checked', f: s => s.checked }], db.sources)),
    auditList(),
  ];
}

// Appendix: every company looked at, where it was found, and whether it is in the tracker.
function auditList() {
  const all = db.audit, n = test => all.filter(test).length, yes = r => r.included === 'yes', co = r => r.kind === 'Company', dsei = r => r.at_dsei === 'yes', japan = r => r.based_in === 'Japan';
  const contract = r => r.ministry_contracts === 'Yes', shown = { q: '', result: '', based: '' }, box = h('div'), results = [...new Set(all.map(r => r.result))];
  const tile = (v, text) => h('div', {}, h('b', {}, String(v)), text);
  const source = (id, text) => db.source[id] && h('a', { href: db.source[id].url, target: '_blank', rel: 'noopener', title: db.source[id].title }, text);
  const rows = () => all.filter(r => (!shown.result || r.result === shown.result) && (!shown.based || r.based_in === shown.based) && `${r.name_en} ${r.name_ja}`.toLowerCase().includes(shown.q.toLowerCase()));
  const draw = () => box.replaceChildren(h('p', { role: 'status', class: 'soft small' }, `${plural(rows().length, 'entry', 'entries')} shown.`), rows().length ? table([
    { t: 'Included', s: r => r.included, f: r => h('span', { class: `mark ${yes(r) ? 'yes' : 'none'}` }, h('i', { 'aria-hidden': 'true' }, yes(r) ? '✓' : '–'), yes(r) ? 'Yes' : 'No') },
    { t: 'Company', s: r => r.name_en.toLowerCase(), f: r => [r.company_id ? h('a', { href: `#company-${r.company_id}`, class: 'co' }, r.name_en) : r.name_en, r.name_ja ? h('span', { class: 'ja', lang: 'ja' }, r.name_ja) : null] },
    { t: 'Where it was found', s: r => r.found_in, f: r => [r.found_in, h('span', { class: 'docs' }, source(r.source_id, 'Source'), r.also_source_id !== r.source_id ? source(r.also_source_id, 'Second source') : null)] },
    { t: 'Based in', s: r => r.based_in, f: r => r.based_in === 'Japan' ? 'Japan' : r.country_label && r.country_label !== 'Japan' ? r.country_label : 'Outside Japan' },
    { t: 'Ministry contracts', s: r => r.ministry_contracts, f: r => r.contract_url ? h('a', { href: r.contract_url, target: '_blank', rel: 'noopener' }, 'Yes') : r.ministry_contracts },
    { t: 'Status', s: r => r.result, f: r => [r.result, r.reason ? h('span', { class: 'ja' }, r.reason) : null] }], rows()) : h('p', {}, 'No entry matches.'));
  draw();
  return h('div', { class: 'panel', id: 's-audit' }, h('div', { class: 'head' }, h('h2', {}, 'Appendix: every company looked at'), csvBtn('jdib-audit', () => rows())),
    h('p', {}, 'A record for auditing. It lists every name found while choosing companies, where it was found, and whether it is in the tracker.'),
    h('div', { class: 'tiles' }, tile(n(co), 'companies looked at'), tile(n(r => co(r) && dsei(r)), 'exhibited at DSEI Japan 2025'), tile(n(r => co(r) && dsei(r) && japan(r)), 'of those are companies in Japan'), tile(n(r => /ATLA FY\d{4} top 20/.test(r.found_in)), 'come from ATLA’s top 20 lists'), tile(n(contract), 'hold ministry contracts'), tile(n(yes), 'are included')),
    h('ul', {}, [
      `Of the ${n(yes)} included, ${n(r => r.result === 'In the tracker')} have their own company page and ${n(r => yes(r) && r.result !== 'In the tracker')} are counted under their parent.`,
      ...[[n(r => r.result === 'Next in line'), 'next in line to be researched'], [n(r => japan(r) && !yes(r) && contract(r)), 'not included']].filter(([k], i) => k && (!i || !n(r => r.result === 'Next in line'))).map(([k, what]) => `${k} exhibitors with ministry contracts are ${what}. The Status column gives the reason.`),
      `${n(r => co(r) && japan(r) && !yes(r) && r.ministry_contracts === 'None found')} companies in Japan were left out because no ministry contract was found, and ${n(r => r.ministry_contracts === 'Cannot tell')} because the company could not be identified.`,
      `${n(r => co(r) && !japan(r))} exhibitors are based outside Japan. They were not included, and their contracts were not checked.`,
      `${n(r => !co(r))} more entries are embassies, agencies, associations or shared stands, not companies.`].map(t => h('li', {}, t))),
    h('p', { class: 'soft small' }, `What may be missing: the official DSEI Japan 2025 list had 474 entries and is now offline. This record joins the parts that could still be read with the show magazine and the press release, which gives ${n(dsei)} exhibitors after repeated entries are merged. A few may be absent. Where the official country label could not be read, a company was sorted by its name. Ministry contracts were searched from April 2023 to ${monthName(lastMonth())}, for companies in Japan only.`),
    h('div', { class: 'filters' }, labelled('Search by name', h('input', { type: 'search', oninput: e => { shown.q = e.target.value.trim(); draw(); } })), labelled('Status', select(shown, 'result', results.map(x => [x, `${x} (${n(r => r.result === x)})`]), 'All', draw)), labelled('Based in', select(shown, 'based', ['Japan', 'Outside Japan'].map(x => [x, x]), 'Anywhere', draw))),
    box);
}

// The same six kinds of source for every company, so a gap shows as a gap.
const PROFILE = { full: 'Full profile', short: 'Short profile: publishes little', watchlist: 'Watchlist: not in counts or charts' };
const RESULT = { 'found': ['✓', 'Found', 'yes'], 'checked and nothing found': ['–', 'Nothing found', 'none'], 'could not open': ['!', 'Could not open', 'shut'], 'not checked': ['✕', 'Not checked', 'gap'], 'not applicable': ['', 'Does not apply', 'na'] };
const KIND = ['Ministry contract lists', 'Official gazette', 'Company announcements', 'Financial filings', 'Shareholder reports', 'Press'];
const LATE = 45, late = r => r.result !== 'not applicable' && (Date.now() - Date.parse(r.last_checked)) / 864e5 > LATE;
const resultMark = r => h('span', { class: `mark ${RESULT[r.result][2]}` }, h('i', { 'aria-hidden': 'true' }, RESULT[r.result][0]), RESULT[r.result][1]);
const span = r => [r.covers_from && `from ${r.covers_from}`, r.covers_to && `up to ${r.covers_to}`].filter(Boolean).join(' ');
function checkList(id) {
  return table([{ t: 'Kind of source', f: r => r.source_type }, { t: 'Result', f: resultMark }, { t: 'Period covered', f: r => span(r) ? cap(span(r)) : h('span', { class: 'soft small' }, 'None') }, { t: 'Last checked', f: r => [r.last_checked, late(r) ? h('span', { class: 'ja' }, 'Overdue') : null] },
    { t: 'Newest source', f: r => db.source[r.source_id] ? h('a', { href: db.source[r.source_id].url, target: '_blank', rel: 'noopener' }, db.source[r.source_id].title) : h('span', { class: 'soft small' }, 'None') }, { t: 'Note', f: r => r.note }],
  db.source_checks.filter(r => r.company_id === id));
}
function newsList(id) {
  const rows = db.news_items.filter(r => r.company_id === id), told = r => db.events.find(e => e.event_id === r.event_id);
  return rows.length ? h('details', {}, h('summary', {}, `All ${plural(rows.length, 'item')} on the company’s news list, ${monthName(db.issues.map(i => i.issue).sort()[0])} to ${monthName(db.issues.map(i => i.issue).sort().at(-1))}`),
    h('p', { class: 'soft small' }, 'Every item was sorted by its title, and opened if it could be about defense.'),
    table([{ t: 'Published', s: r => r.published, f: r => r.published }, { t: 'Item', f: r => r.title_en }, { t: 'Decision', s: r => r.decision, f: r => told(r) ? h('a', { href: `#report-${told(r).issue}` }, told(r).decision === 'exclude' ? 'Left out of the report, with a reason' : 'In the monthly report') : [cap(r.decision), r.reason ? h('span', { class: 'ja' }, r.reason) : null] }], rows)) : null;
}
function checklist() {
  const by = {}, n = k => db.source_checks.filter(r => r.result === k).length, dates = db.source_checks.map(r => r.last_checked).sort();
  for (const r of db.source_checks) (by[r.company_id] ??= {})[r.source_type] = r;
  const overdue = db.source_checks.filter(late).length, open = (c, r) => {
    const s = db.source[r.source_id], row = (k, v) => v ? [h('dt', {}, k), h('dd', {}, v)] : [];
    popup(`${c.name_en}: ${r.source_type.toLowerCase()}`, h('dl', {}, row('Result', RESULT[r.result][1]), row('Period covered', cap(span(r) || ' ').trim()), row('Last checked', r.last_checked), row('Newest source', s && h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title)), row('Note', r.note)),
      h('p', { class: 'small' }, h('a', { href: `#company-${c.company_id}`, onclick: () => detail.close() }, 'Open company page')));
  };
  return h('div', { class: 'panel', id: 's-checklist' }, h('h2', {}, 'What was checked for each company'),
    h('p', {}, `Every company is searched in the same six kinds of source. Of ${db.source_checks.length} checks, ${n('found')} found something, ${n('checked and nothing found')} found nothing, ${n('could not open')} hit a page that could not be opened, ${n('not checked')} were not done, and ${n('not applicable')} do not apply.`),
    h('p', { class: 'soft small' }, `Checks were made from ${dates[0]} to ${dates.at(-1)}. ${overdue ? `${overdue} are older than ${LATE} days and marked overdue.` : `None is older than ${LATE} days.`} “Nothing found” means the source was searched, not that nothing exists. Select a company’s result for dates, periods and notes.`),
    table([{ t: 'Company', s: c => c.name_en, f: c => link(c) }, ...KIND.map(k => ({ t: k, s: c => by[c.company_id]?.[k]?.result, f: c => { const r = by[c.company_id]?.[k]; return r ? h('button', { class: 'val plain', onclick: () => open(c, r) }, resultMark(r), late(r) ? h('span', { class: 'ja' }, 'Overdue') : null) : resultMark({ result: 'not checked' }); } })),
      { t: 'Oldest check', s: c => Object.values(by[c.company_id] ?? {}).map(r => r.last_checked).sort()[0], f: c => h('span', { class: 'd' }, Object.values(by[c.company_id] ?? {}).map(r => r.last_checked).sort()[0] ?? 'Never') }], db.companies));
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

// ---- Routing: #overview, #analysis, #contracts, #companies, #platforms, #relationships, #relationships-<id>, #company-<id>, #reports, #report-<yyyy-mm>, #documents, #data ----
function route() {
  const hash = decodeURIComponent(location.hash.slice(1)) || 'overview';
  const [view, nav] = hash.startsWith('company-') ? [() => company(hash.slice(8)), 'companies'] : hash.startsWith('report-') ? [() => report(hash.slice(7)), 'reports'] : hash.startsWith('relationships-') ? [() => relation(hash.slice(14)), 'relationships'] : [{ overview, analysis, contracts, companies, platforms, relationships, reports, documents, data }[hash] ?? overview, hash];
  main.replaceChildren(...view().flat().filter(Boolean));
  document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === `#${nav}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
try {
  [db, japan] = await Promise.all([load(), fetch('assets/japan.json').then(r => r.json())]);
  document.getElementById('version-top').textContent = `Version ${VERSION}, in progress`;
  document.getElementById('version').textContent = `Version ${VERSION}. ${db.companies.length} companies, ${db.issues.length} monthly reports. Sources last checked ${db.sources.map(s => s.checked).sort().at(-1)}.`;
  route();
  matchMedia('(max-width:860px)').addEventListener('change', route);
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
} catch (e) {
  main.replaceChildren(h('h1', {}, 'The data could not be loaded'), h('p', {}, String(e.message)));
}

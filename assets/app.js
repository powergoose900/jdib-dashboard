import { FILES, load, toCSV, withSources } from './data.js';
import { barChart, lineChart, shareBars } from './charts.js';

const main = document.getElementById('main');
const detail = document.getElementById('detail');
const MOD = 'Ministry of Defense share of revenue';
const LINE = 'Defense & Space share of revenue';
// Fields for the "has data" filter and the coverage table: label -> does this row count?
const FIELDS = {
  'Revenue': { file: 'facts', test: r => r.measure === 'Revenue' },
  'Defense share of revenue': { file: 'facts', test: r => r.measure === MOD || r.measure === LINE },
  'Defense segment finances': { file: 'facts', test: r => r.topic === 'defense finances' },
  'Foreign defense revenue': { file: 'facts', test: r => r.measure === 'Foreign defense revenue' },
  'Sector split': { file: 'sector_shares', test: () => true },
  'Contracts': { file: 'contracts', test: r => r.status !== 'N/A' || r.kind === 'award' },
  'Products': { file: 'facts', test: r => r.topic === 'products' },
  'Plants and capabilities': { file: 'facts', test: r => r.topic === 'plants' },
  'Executives and board': { file: 'people', test: () => true },
  'Shareholders': { file: 'shareholders', test: () => true },
};
let db;
const filters = { q: '', group: '', company_type: '', ownership_category: '', sector: '', has: '', year: '' };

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
const bnText = v => fmt(v, Math.abs(v) < 10 ? 2 : 1);
const bn = r => bnText(r.value_num / 1000);

// ---- Source details ----
function show(title, r) {
  const s = db.source[r.source_id];
  const row = (k, v) => v ? [h('dt', {}, k), h('dd', {}, v)] : [];
  detail.replaceChildren(
    h('h2', {}, title),
    h('dl', {},
      row('Status', r.status === 'N/A' ? `N/A: ${r.na_reason}` : cap(r.status ?? 'published')),
      row('Period', [r.period_label ?? r.as_of, r.period_start && r.period_end && r.period_label !== r.period_end ? `(${r.period_start} to ${r.period_end})` : ''].join(' ').trim()),
      row('Basis', r.basis), row('Tax', r.tax_basis), row('Note', r.footnote),
      row('Source', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title)),
      row('Where', r.location), row('Published', s.published + (s.date_note ? ` (${s.date_note.toLowerCase()})` : '')),
      row('Checked', s.checked), row('Source type', s.source_type),
      row('Second check', { matched: 'Read again and matched', 'not repeated': 'Read once' }[r.second_check])),
    h('button', { class: 'btn', onclick: () => detail.close() }, 'Close'));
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

// ---- Overview ----
function overview() {
  const count = g => db.companies.filter(c => c.group === g).length;
  const issue = db.issues.map(i => i.issue).sort().at(-1);
  const tile = (n, t) => h('div', {}, h('b', {}, String(n)), t);
  const bars = db.companies.map(c => ({ name: c.name_en, row: latest(c.company_id, MOD) ?? factsOf(c.company_id, MOD).at(-1) }))
    .sort((a, b) => (has(b.row) ? +b.row.value_num : -1) - (has(a.row) ? +a.row.value_num : -1));
  const list = g => h('div', { class: 'panel' }, h('h2', {}, g === 'Startup' ? 'Newcomers' : 'Established players'),
    db.companies.filter(c => c.group === g).map(c => h('div', { class: 'event' }, link(c), h('p', {}, c.makes),
      h('p', { class: 'soft small' }, `Included because: ${c.inclusion_basis}. `, src(c)))));
  return [
    h('h1', {}, 'Japan’s defense industrial base'),
    h('p', { class: 'soft' }, 'Test version with 3 of the 36 planned companies.'),
    h('div', { class: 'tiles' }, tile(count('Established'), 'established'), tile(count('Startup'), 'startups'),
      tile(`${bars.filter(b => has(b.row)).length} of ${bars.length}`, 'publish a Ministry of Defense share')),
    h('div', { class: 'panel' }, h('h2', {}, 'How much revenue comes from the Ministry of Defense'),
      h('p', { class: 'soft small' }, 'Latest year with a published figure. Exports and other government customers are not included.'),
      shareBars(bars.map(b => ({ name: b.name, value: has(b.row) ? +b.row.value_num : null, note: has(b.row) ? b.row.period_label : '', open: () => show(`${b.name}: ${MOD}`, b.row) })))),
    h('div', { class: 'grid' }, list('Established'), list('Startup')),
    h('div', { class: 'panel' }, h('div', { class: 'head' }, h('h2', {}, `Latest report: ${monthName(issue)}`), h('a', { href: `#report-${issue}` }, 'Open report')),
      issueEvents(issue).map(eventRow)),
  ];
}

// ---- Companies ----
function matches(c) {
  const f = filters;
  return (!f.q || `${c.name_en} ${c.name_ja} ${c.makes}`.toLowerCase().includes(f.q.toLowerCase()))
    && ['group', 'company_type', 'ownership_category'].every(k => !f[k] || c[k] === f[k])
    && (!f.sector || c.sectors.split(';').includes(f.sector))
    && (!f.has || rowsFor(c.company_id, f.has).some(r => (r.status ?? '') !== 'N/A' && (!f.year || !r.period_label || r.period_label === f.year)));
}
function companies() {
  const out = h('div');
  const uniq = k => [...new Set(db.companies.map(c => c[k]))].sort();
  const draw = () => {
    const rows = db.companies.filter(matches);
    out.replaceChildren(h('p', { class: 'soft', role: 'status' }, `${rows.length} of ${db.companies.length} companies`),
      rows.length ? table([
        { t: 'Company', f: c => [link(c), h('span', { class: 'ja', lang: 'ja' }, c.name_ja)] },
        { t: 'Group', f: c => c.group }, { t: 'Type', f: c => c.company_type },
        { t: 'Ownership', f: c => h('button', { class: 'val', onclick: () => show(`${c.name_en}: ownership`, { ...label(c), footnote: c.ownership_note }) }, c.ownership_category) },
        { t: 'Makes', f: c => c.makes },
        { t: 'Revenue, ¥bn', n: 1, f: c => cell(c, 'Revenue', bn) },
        { t: 'Ministry of Defense share', n: 1, f: c => cell(c, MOD, r => `${fmt(r.value_num)}%`) },
      ], rows) : h('p', {}, 'No company matches these filters.'));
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
    const o = { ...c };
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
      sel('ownership_category', 'Ownership', uniq('ownership_category')), sel('sector', 'Sector', ['air', 'land', 'sea', 'space']),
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
  const defTitle = useLine ? 'Defense & Space revenue, ¥bn' : 'Sales to Ministry of Defense, ¥bn';
  const sections = [];
  const add = (key, title, file, rows, ...kids) => { sections.push([key, title]); return h('section', { class: 'panel', id: `s-${key}` }, h('div', { class: 'head' }, h('h2', {}, title), rows.length ? h('button', { class: 'btn quiet', onclick: () => download(`jdib-${id}-${file}`, rows) }, 'CSV') : null), ...kids); };
  const facts = t => db.facts.filter(f => f.company_id === id && f.topic === t);
  const of = f => db[f].filter(r => r.company_id === id);
  const finRows = [...facts('finances'), ...facts('defense finances'), ...facts('defense share')];
  const yearly = [...new Set(finRows.filter(r => ys.includes(r.period_label)).map(r => r.measure))];
  const other = finRows.filter(r => !ys.includes(r.period_label));
  const show1 = r => r.value_text || (r.unit === 'JPY million' ? `${r.value_num < 0 ? '-' : ''}¥${bnText(Math.abs(r.value_num) / 1000)}bn` : r.unit === '%' ? `${fmt(r.value_num)}%` : `${Number(r.value_num).toLocaleString('en-US')} ${r.unit}`);
  const isPct = m => finRows.some(r => r.measure === m && r.unit === '%');
  const firsts = finRows.filter(r => r.basis === 'as first reported');

  const body = [
    add('finances', 'Finances by year', 'finances', finRows,
      h('p', { class: 'soft small' }, c.fiscal_note),
      table([{ t: '¥bn, or % where shown', f: m => isPct(m) && !m.includes('share') ? `${m}, %` : m }, ...ys.map(y => ({ t: y, n: 1, f: m => { const r = at(id, m, y); return r ? val(isPct(m) ? `${fmt(r.value_num)}%` : bn(r), name(`${m}, ${y}`), r) : blank(); } }))], yearly),
      firsts.length ? h('p', { class: 'small', style: 'margin-top:12px' }, 'FY2024 as first reported, before revenue was restated: ', firsts.flatMap((r, i) => [i ? '; ' : '', `${r.measure} `, val(show1(r), name(r.measure), r)]), '.') : null,
      other.length ? table([{ t: 'Other figures', f: r => r.measure }, { t: 'Period', f: r => r.period_label }, { t: 'Value', n: 1, f: r => val(show1(r), name(r.measure), r) }], other) : null),
    add('sector', 'Defense revenue by sector', 'sectors', of('sector_shares'),
      table([{ t: 'Year', f: r => r.period_label }, ...['air', 'land', 'sea', 'space', 'unassigned'].map(k => ({ t: cap(k), n: 1, f: r => r[`${k}_pct`] === '' ? val('', name(`${k} share`), { ...r, status: 'N/A', na_reason: r.na_reason || 'not disclosed' }) : val(`${r.approximate === 'yes' ? 'about ' : ''}${r[`${k}_pct`]}%`, name(`${k} share`), r) })), { t: 'Company’s own groups', f: r => r.company_groups }],
        of('sector_shares').filter(r => r.measure === 'defense revenue').sort((a, b) => a.period_label < b.period_label ? 1 : -1))),
    add('products', 'Products', 'products', facts('products'), h('ul', {}, facts('products').map(r => h('li', {}, r.subject === 'Defense products' ? '' : `${r.subject}: `, val(r.value_text, name(r.subject), r))))),
    add('plants', 'Plants and capabilities', 'plants', facts('plants'), plants(facts('plants'), name, show1)),
    add('contracts', 'Contracts', 'contracts', of('contracts'), h('p', { class: 'soft small' }, 'Contract awards are not revenue. Rows that repeat another award are marked and left out of totals.'),
      table([{ t: 'Date or year', f: r => r.award_date || r.period_label }, { t: 'Contract', f: r => [r.title, r.contract_count ? h('span', { class: 'ja' }, `${r.contract_count} contracts`) : null, r.status !== 'N/A' && r.counts_toward_total === 'no' ? h('span', { class: 'ja' }, 'Not counted in totals') : null] }, { t: 'Customer', f: r => r.customer }, { t: 'Role', f: r => cap(r.role) },
        { t: 'Value, ¥bn', n: 1, f: r => [val(bnText(r.value_jpy_million / 1000), name(r.title), r), r.tax_basis !== 'not stated' ? h('span', { class: 'ja' }, r.tax_basis) : null] }],
        of('contracts').sort((a, b) => (a.award_date || a.period_end) < (b.award_date || b.period_end) ? 1 : -1))),
    add('people', 'Executives and board', 'people', of('people'), table([{ t: 'Name', f: r => [r.name_en, r.name_ja ? h('span', { class: 'ja', lang: 'ja' }, r.name_ja) : null] }, { t: 'Role', f: r => val(r.role, name(r.name_en), r) }, { t: 'As of', f: r => r.as_of || '' }], of('people'))),
    add('owners', 'Largest shareholders', 'shareholders', of('shareholders'), h('p', { class: 'small' }, c.ownership_note), of('shareholders').length ? table([{ t: 'Shareholder', f: r => r.holder }, { t: 'Share', n: 1, f: r => val(`${fmt(r.percent, 2)}%`, name(r.holder), r) }, { t: 'As of', f: r => r.as_of }], of('shareholders')) : null),
    add('timeline', 'Timeline', 'timeline', of('events').filter(e => e.decision === 'include'), of('events').some(e => e.decision === 'include') ? of('events').filter(e => e.decision === 'include').sort((a, b) => a.event_date < b.event_date ? 1 : -1).map(e => eventRow(e, false)) : h('p', {}, 'No defense items found in the months covered so far.')),
  ];
  return [
    h('h1', {}, c.name_en, ' ', h('span', { lang: 'ja' }, c.name_ja)),
    h('p', { class: 'soft' }, `${c.group} · ${c.company_type} · ${c.ownership_category}`),
    h('p', {}, c.makes, '. ', src(c)),
    h('div', { class: 'jump' }, sections.map(([k, t]) => h('button', { onclick: () => document.getElementById(`s-${k}`).scrollIntoView() }, t))),
    h('div', { class: 'grid' },
      panel('rev', 'Company revenue, ¥bn', any(money('Revenue')) ? barChart(money('Revenue'), 'Company revenue') : none('Revenue')),
      panel('def', defTitle, useLine ? h('p', { class: 'soft small' }, 'Includes space; excludes civil aircraft.') : null, any(useLine ? def : modSales) ? barChart(useLine ? def : modSales, defTitle) : none(MOD))),
    any(mod) || any(line) ? h('div', { class: 'panel' }, h('h2', {}, 'Defense share of company revenue'),
      any(line) ? h('div', { class: 'key' }, h('span', {}, h('i'), 'Defense & Space (calculated)'), h('span', {}, h('i', { class: 'dash' }), 'Ministry of Defense (published)')) : h('p', { class: 'soft small' }, 'Ministry of Defense sales, as published.'),
      lineChart(any(line) ? [{ points: line, color: 'var(--gold)' }, { points: mod, color: 'var(--ink)', dash: true }] : [{ points: mod, color: 'var(--gold)' }], 'Defense share of company revenue')) : null,
    ...body,
  ];
}
function plants(rows, name, show1) {
  const sites = [...new Set(rows.filter(r => r.measure === 'Main equipment').map(r => r.subject))];
  const get = (s, m) => rows.find(r => r.subject === s && r.measure === m);
  const rest = rows.filter(r => !sites.includes(r.subject));
  const c = (s, m) => { const r = get(s, m); return r ? val(show1(r), name(`${s}, ${m.toLowerCase()}`), r) : blank(); };
  return h('div', {}, sites.length ? [h('p', { class: 'soft small' }, 'Book value and employees cover the whole site, not only defense.'), table([{ t: 'Site', f: s => s }, { t: 'Main equipment', f: s => c(s, 'Main equipment') }, { t: 'Book value', n: 1, f: s => c(s, 'Book value') }, { t: 'Employees', n: 1, f: s => c(s, 'Employees') }], sites)] : [],
    rest.length ? table([{ t: 'Capability', f: r => [r.subject, r.measure].filter(Boolean).join(': ') }, { t: 'Period', f: r => r.period_label }, { t: 'Value', f: r => val(show1(r), name(r.measure), r) }], rest) : []);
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
  return [h('h1', {}, 'Monthly reports'), db.issues.slice().reverse().map(i => h('div', { class: 'panel' }, h('h2', {}, h('a', { href: `#report-${i.issue}` }, monthName(i.issue))), h('p', { class: 'small' }, `${issueEvents(i.issue).length} items${i.status === 'test' ? '. Test issue covering three companies.' : ''}`)))];
}
function report(m) {
  const i = db.issues.find(x => x.issue === m);
  if (!i) return [h('h1', {}, 'Report not found')];
  const inc = issueEvents(m), late = inc.filter(e => e.event_date.slice(0, 7) < m), now = inc.filter(e => !late.includes(e)), check = issueEvents(m, 'needs check'), out = issueEvents(m, 'exclude');
  return [
    h('div', { class: 'head' }, h('h1', {}, monthName(m)), csvBtn(`jdib-report-${m}`, () => db.events.filter(e => e.issue === m))),
    h('p', { class: 'soft' }, `Items published ${i.covers_from} to ${i.covers_to}.${i.status === 'test' ? ' This is a test issue covering three companies.' : ''}`),
    db.companies.filter(c => now.some(e => e.company_id === c.company_id)).map(c => h('section', { class: 'panel' }, h('h2', {}, link(c)), now.filter(e => e.company_id === c.company_id).map(e => eventRow(e, false)))),
    late.length ? h('section', { class: 'panel' }, h('h2', {}, 'Late additions'), h('p', { class: 'soft small' }, 'Older events first published this month.'), late.map(eventRow)) : null,
    check.length ? h('section', { class: 'panel' }, h('h2', {}, 'Needs check'), check.map(e => eventRow(e, 'reason'))) : null,
    i.note ? h('p', { class: 'small' }, i.note) : null,
    out.length ? h('details', {}, h('summary', {}, `${out.length} items left out, with reasons`), out.map(e => eventRow(e, 'reason'))) : null,
  ];
}

// ---- Data and sources ----
function data() {
  const about = { companies: 'names, group, type, ownership', facts: 'finances, defense share, products, plants', sector_shares: 'air, land, sea and space', contracts: 'awards and yearly totals', people: 'executives and board', shareholders: 'largest holders', events: 'timeline items, including those left out', sources: 'every document used', issues: 'monthly reports' };
  return [
    h('h1', {}, 'Data and sources'),
    h('div', { class: 'panel' }, h('h2', {}, 'Which companies have data'), h('p', { class: 'soft small' }, 'Rows with data, out of all rows looked for.'),
      table([{ t: 'Field', f: f => f }, ...db.companies.map(c => ({ t: c.name_en, n: 1, f: f => { const r = rowsFor(c.company_id, f), n = r.filter(x => x.status !== 'N/A').length; return n ? `${n} of ${r.length}` : h('span', { class: 'na' }, 'N/A'); } }))], Object.keys(FIELDS))),
    h('div', { class: 'panel' }, h('h2', {}, 'How figures are defined'), h('ul', {},
      [['Ministry of Defense share', 'sales to the ministry divided by company revenue, as published in annual reports. Used for comparisons. Companies may omit customers below 10% of sales.'],
        ['Defense & Space share', 'the company’s own Defense & Space revenue divided by company revenue. Calculated here, and it includes space.'],
        ['Restated figures', 'charts and tables use the latest version. The figure as first reported is kept beside it.'],
        ['N/A', 'always has a reason: not disclosed, not found, source not readable, or not applicable.'],
        ['Ownership', 'based on headquarters and parent company, not on where shareholders are.'],
        ['Sector on the Companies page', 'based on what the company makes, not on its share of revenue.'],
        ['SIPRI figures', 'a third-party estimate. Information from the Stockholm International Peace Research Institute (SIPRI), sipri.org.'],
        ['EDINET filings', 'figures were selected and edited for this site from filings on EDINET.']].map(([k, v]) => h('li', {}, h('b', {}, `${k}: `), v)))),
    h('div', { class: 'panel' }, h('h2', {}, 'Download everything'), table([{ t: 'File', f: k => FILES[k] }, { t: 'Contains', f: k => about[k] }, { t: 'Rows', n: 1, f: k => String(db[k].length) }, { t: '', f: k => h('button', { class: 'btn quiet', onclick: () => download(`jdib-${k}`, db[k], !['sources', 'issues'].includes(k)) }, 'CSV') }], Object.keys(FILES))),
    h('div', { class: 'panel' }, h('h2', {}, `Sources (${db.sources.length})`), table([{ t: 'Document', f: s => h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title) }, { t: 'Type', f: s => cap(s.source_type) }, { t: 'Published', f: s => s.published }, { t: 'Checked', f: s => s.checked }], db.sources)),
  ];
}

// ---- Routing: #overview, #companies, #company-<id>, #reports, #report-<yyyy-mm>, #data ----
function route() {
  const hash = decodeURIComponent(location.hash.slice(1)) || 'overview';
  const [view, nav] = hash.startsWith('company-') ? [() => company(hash.slice(8)), 'companies'] : hash.startsWith('report-') ? [() => report(hash.slice(7)), 'reports'] : [{ overview, companies, reports, data }[hash] ?? overview, hash];
  main.replaceChildren(...view().flat().filter(Boolean));
  document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === `#${nav}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
try {
  db = await load();
  route();
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
} catch (e) {
  main.replaceChildren(h('h1', {}, 'The data could not be loaded'), h('p', {}, String(e.message)));
}

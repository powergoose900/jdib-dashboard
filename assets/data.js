// Loads the CSV files in data/ and exports rows back to CSV.
export const FILES = {
  companies: 'Companies', facts: 'Facts', platforms: 'Systems and services', facilities: 'Facilities', subsidiaries: 'Defense subsidiaries', sector_shares: 'Sector shares', contracts: 'Contracts', contract_totals: 'ATLA yearly totals', contracts_withheld: 'Contracts with no named supplier',
  people: 'People', shareholders: 'Shareholders', holding_reports: 'Large-shareholding reports', owners: 'Owners', relationships: 'Investors and joint companies', events: 'Events', source_checks: 'Source checklist', news_items: 'News lists, item by item', sources: 'Sources', issues: 'Monthly issues', documents: 'Essential documents', audit: 'Record of every company looked at',
};

export function parseCSV(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += ch;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  const head = rows.shift();
  return rows.map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}

export function toCSV(rows) {
  if (!rows.length) return '';
  const q = v => /[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : String(v ?? '');
  const cols = Object.keys(rows[0]);
  return '\uFEFF' + [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n') + '\n';
}

export async function load() {
  const names = Object.keys(FILES);
  const lists = await Promise.all(names.map(async n => {
    const res = await fetch(`data/${n}.csv`);
    if (!res.ok) throw new Error(`data/${n}.csv: ${res.status}`);
    return parseCSV(await res.text());
  }));
  const db = Object.fromEntries(names.map((n, i) => [n, lists[i]]));
  db.source = Object.fromEntries(db.sources.map(s => [s.source_id, s]));
  db.company = Object.fromEntries(db.companies.map(c => [c.company_id, c]));
  // Facts by company and measure, newest version only, so long tables stay fast.
  db.factsOf = {};
  for (const f of db.facts) if (f.basis !== 'as first reported') (db.factsOf[`${f.company_id}|${f.measure}`] ??= []).push(f);
  return db;
}

// Adds the company name and the full source to each row, so a download stands on its own.
export function withSources(db, rows) {
  return rows.map(r => {
    const s = db.source[r.source_id] ?? {};
    const c = db.company[r.company_id];
    return {
      ...(c && !('name_ja' in r && 'group' in r) ? { company: c.name_en, company_ja: c.name_ja } : {}), ...r,
      source_title: s.title ?? '', source_url: s.url ?? '', source_published: s.published ?? '', source_checked: s.checked ?? '',
    };
  });
}

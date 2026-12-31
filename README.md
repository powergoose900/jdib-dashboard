# Magpie JDIB Tracker

An interactive dashboard based off of open-source information to analyse Japan's defense industrial base (JDIB). It covers 56 companies, 36 established and 20 startups or newcomers, with monthly reports for September to November 2026.

The version number shown at the top and bottom of the page is `VERSION` in `assets/app.js`.

Every figure has a source and a date checked. Where nothing is published, the value is N/A with a reason. Nothing is estimated.

- **Data:** CSV files in `data/`, joined by `company_id` and `source_id`.
- **Analysis:** charts that compare groups of companies go on the Analysis tab, not the Overview.
- **Startup fields:** `field` in `data/companies.csv` is our own grouping of startups by main product. Leave it blank for established companies.
- **Contracts:** `data/contracts.csv` has one row per award. It is written by `scripts/import_contracts.py`, so do not edit it by hand. `data/contract_totals.csv` holds ATLA's yearly totals, which the checks compare with the sum of the lists. Its `subsidiary` column names the group company that a total belongs to, and `known_gap` explains a total that the lists cannot match.
- **Systems:** `data/platforms.csv` has one row per distinct system or service. `lifecycle` is `Active or on order` only when a source says so (`lifecycle_basis`, `lifecycle_source_id`): in use, in production, ordered (ships being built included), kept in repair under a ministry contract, or now sold or provided. A row marked `Status not stated` needs `lifecycle_search`: the company announcements, product pages and other sources that were read. Open the product's own page and its sales page, not only the company profile. `lifecycle_checked` is the date the status was last compared with contracts and news. For systems that are in development or have no stated status, `contract_words` holds the words that name the system in Japanese contract titles, and `newest_contract` the newest central procurement order found with them. Publishing stops when a newer order appears, until someone checks the status. A status older than a year is listed as overdue. Units built are not counted.
- **Map:** `data/facilities.csv` holds sites. Positions are the center of the municipality, and each site has its prefecture. `assets/japan.json` holds coastline and prefecture lines simplified from Global Map Japan 2016 (Geospatial Information Authority of Japan) through [jpn-atlas](https://github.com/biskwikman/jpn-atlas) (BSD-3-Clause, license in `assets/japan-LICENSE`).
- **Subsidiaries:** `data/subsidiaries.csv` lists defense subsidiaries. Rows in other files name one in their `subsidiary` column. Subsidiary figures are never added to the parent's. `until` is the last day a company that was sold counts as a subsidiary; later contracts are not added.
- **Relationships:** the map joins `data/subsidiaries.csv`, `data/shareholders.csv` and `data/relationships.csv` (investors and joint companies that are in neither). `data/owners.csv` says who each outside owner is and where it is based. `data/holding_reports.csv` has the latest report from each holder of more than 5%; it replaces an older figure for the same pair. In `owners.csv`, `finance` marks financial firms (the major groups are those on the Financial Services Agency list; trading houses are the seven the Japan Foreign Trade Council names, cited in `type_source_id`) and `group_owner` draws a bank as part of its group. A blank `owner` in `shareholders.csv` means a trust bank or custodian holding shares for others; those are listed on company pages but not drawn. Do not add a link without a source that names both sides.
- **Essential documents:** `data/documents.csv` lists policy documents and laws.
- **Reports:** `data/events.csv` holds the items, once each. A second company goes in `also_company_ids`. Items carry an `event_type` for month-to-month comparison. `data/issues.csv` holds each month's summary.
- **Source checklist:** `data/source_checks.csv` has one row per company and kind of source: result, period covered and date last checked. The result is `found`, `checked and nothing found`, `could not open`, `not checked` or `not applicable`. A company with anything `not checked` must be on the watchlist (`profile` in `data/companies.csv`).
- **Record of every company looked at:** `data/audit.csv` is the appendix on the Data and sources page. It has one row for each name found while choosing companies: where it was found, whether it is in the tracker (`included`), and why not. When a company is added, change its row to `In the tracker` and set `company_id`. Publishing stops if this file and `data/companies.csv` disagree.
- **Second reading:** set `second_check` to `matched` only after opening the source again and getting the same answer. Rows that are not matched stop publishing. Contracts taken from the ministry's lists are tested against its yearly totals instead.
- **Corrections to the ministry's lists:** `data/contract_fixes.csv` holds the corporate numbers the ministry printed wrongly. The import stops if a correction no longer matches its line.
- **Contracts signed by an agent:** where the ministry's list says 三菱重工業株式会社 代理 株式会社ヨネイ, the number printed is the agent's. The import uses the company named first and says so in a footnote.
- **Names that were not added:** the import searches every row for the tracked names. It stops if one appears on a row that was not added. Add the company to `data/contractors.csv`, or the row to `data/contracts_set_aside.csv` with a reason. A subsidiary whose name does not contain the group's name (such as ジー・サーチ, part of Fujitsu) can only be found by reading the list of contractor names. Do that when adding a company and once a year.
- **Site:** `index.html` and `assets/`, with no build step or dependencies.
- **Checks:** `python3 scripts/validate.py` runs on every change. A failed check stops publishing. It blocks missing sources, entries read once, incomplete checklists, company news that was only searched for, news list items without a decision, invalid corporate numbers, possible duplicates, announced orders without an explanation, press amounts in totals, ratios that do not match their parts, changes that look like a slipped unit, and contract sums that miss the ministry's yearly totals. Overdue checks are shown but do not block.
- **Local preview:** `python3 -m http.server`, then open http://localhost:8000.

Figures from EDINET filings were selected and edited for this site. SIPRI figures are third-party estimates: Information from the Stockholm International Peace Research Institute (SIPRI), https://www.sipri.org.

## Adding a month of news

1. Open each company's own news list and read back, page by page, to the last date covered. A web search alone misses items.
2. Read a defense trade list for the same period, such as the [J Defense News company page](https://j-defense.ikaros.jp/category/others/industries/), and search for each company's partners and customers. The other side sometimes announces first.
3. For listed companies, check the results published that month.
4. Add each defense item to `data/events.csv`. Keep near misses with `exclude` and a reason. Take results figures from the company's own slides.
5. Record every item on each list in `data/news_items.csv`, defense or not: `event` with its `event_id`, `about defense, not an event` with a reason, or `not about defense`. Put the number of items on the list in `news_items` in `data/source_checks.csv`. Publishing stops if the two do not match.
6. In `data/source_checks.csv`, "Company announcements" is `found` only if the news list was read. The note must say so. Otherwise use `could not open`.

## Adding a month of contracts

The Ministry of Defense publishes each month's lists several weeks later.

1. `pip install openpyxl pdfplumber`
2. `python3 scripts/import_contracts.py --to 2026-11 --cache ~/atla-cache` (change the month). It downloads new lists, matches companies by the corporate numbers in `data/contractors.csv`, downloads again any list the ministry has changed, updates the source checklist, and prints rows that need a person to look at them.
3. Add English titles to `data/contract_titles.csv`. Titles without one are shown in Japanese.
4. Add contracts that only a company announced to `data/contracts_announced.csv`. If the contract is already in a list, put its `contract_id` in `matches` so it is not counted twice.
5. Run step 2 again, then `python3 scripts/validate.py`.

The lists leave out Self-Defense Force units, regional defense bureaus and test stations.

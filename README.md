# Magpie JDIB Tracker

An interactive dashboard based off of open-source information to analyse Japan's defense industrial base (JDIB). It covers 25 companies, 5 established and 20 startups or newcomers, with monthly reports for September to November 2026.

The version number shown at the top and bottom of the page is `VERSION` in `assets/app.js`.

Every figure has a source and a date checked. Where nothing is published, the value is N/A with a reason. Nothing is estimated.

- **Data:** CSV files in `data/`, joined by `company_id` and `source_id`.
- **Analysis:** charts that compare groups of companies go on the Analysis tab, not the Overview.
- **Startup fields:** `field` in `data/companies.csv` is our own grouping of startups by main product. Leave it blank for established companies.
- **Contracts:** `data/contracts.csv` has one row per award. It is written by `scripts/import_contracts.py`, so do not edit it by hand. `data/contract_totals.csv` holds ATLA's yearly totals, which the checks compare with the sum of the lists.
- **Systems:** `data/platforms.csv` has one row per distinct system or service. `lifecycle` is Active only when a source says so (`lifecycle_basis`, `lifecycle_source_id`). Units built are not counted.
- **Map:** `data/facilities.csv` holds sites. Positions are the center of the municipality, and each site has its prefecture. `assets/japan.json` holds coastline and prefecture lines simplified from Global Map Japan 2016 (Geospatial Information Authority of Japan) through [jpn-atlas](https://github.com/biskwikman/jpn-atlas) (BSD-3-Clause, license in `assets/japan-LICENSE`).
- **Subsidiaries:** `data/subsidiaries.csv` lists defense subsidiaries. Rows in other files name one in their `subsidiary` column. Subsidiary figures are never added to the parent's.
- **Relationships:** the map joins `data/subsidiaries.csv`, `data/shareholders.csv` and `data/relationships.csv` (investors and joint companies that are in neither). `data/owners.csv` says who each outside owner is and where it is based. `data/holding_reports.csv` has the latest report from each holder of more than 5%; it replaces an older figure for the same pair. In `owners.csv`, `finance` marks financial firms (the major groups are those on the Financial Services Agency list; trading houses are the seven the Japan Foreign Trade Council names, cited in `type_source_id`) and `group_owner` draws a bank as part of its group. A blank `owner` in `shareholders.csv` means a trust bank or custodian holding shares for others; those are listed on company pages but not drawn. Do not add a link without a source that names both sides.
- **Essential documents:** `data/documents.csv` lists policy documents and laws.
- **Reports:** `data/events.csv` holds the items, once each. A second company goes in `also_company_ids`. Items carry an `event_type` for month-to-month comparison. `data/issues.csv` holds each month's summary.
- **Site:** `index.html` and `assets/`, with no build step or dependencies.
- **Checks:** `python3 scripts/validate.py` runs on every change. A failed check stops publishing.
- **Local preview:** `python3 -m http.server`, then open http://localhost:8000.

Figures from EDINET filings were selected and edited for this site. SIPRI figures are third-party estimates: Information from the Stockholm International Peace Research Institute (SIPRI), https://www.sipri.org.

## Adding a month of contracts

The Ministry of Defense publishes each month's lists several weeks later.

1. `pip install openpyxl pdfplumber`
2. `python3 scripts/import_contracts.py --to 2026-11 --cache ~/atla-cache` (change the month). It downloads new lists, matches companies by the corporate numbers in `data/contractors.csv`, and prints rows that need a person to look at them.
3. Add English titles to `data/contract_titles.csv`. Titles without one are shown in Japanese.
4. Add contracts that only a company announced to `data/contracts_announced.csv`. If the contract is already in a list, put its `contract_id` in `matches` so it is not counted twice.
5. Run step 2 again, then `python3 scripts/validate.py`.

The lists leave out Self-Defense Force units, regional defense bureaus and test stations.

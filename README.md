# Magpie JDIB Tracker

An interactive dashboard based off of open-source information to analyse Japan's defense industrial base (JDIB). It covers 15 companies, 5 established and 10 startups or newcomers, with monthly reports for September to November 2026.

The version number shown at the bottom of the page is `VERSION` in `assets/app.js`.

Every figure has a source and a date checked. Where nothing is published, the value is N/A with a reason. Nothing is estimated.

- **Data:** CSV files in `data/`, joined by `company_id` and `source_id`.
- **Systems:** `data/platforms.csv` has one row per distinct system or service. `lifecycle` is Active only when a source says so (`lifecycle_basis`, `lifecycle_source_id`). Units built are not counted.
- **Map:** `data/facilities.csv` holds sites. Positions are the center of the municipality, and each site has its prefecture. `assets/japan.json` holds coastline and prefecture lines simplified from Global Map Japan 2016 (Geospatial Information Authority of Japan) through [jpn-atlas](https://github.com/biskwikman/jpn-atlas) (BSD-3-Clause, license in `assets/japan-LICENSE`).
- **Subsidiaries:** `data/subsidiaries.csv` lists defense subsidiaries. Rows in other files name one in their `subsidiary` column. Subsidiary figures are never added to the parent's.
- **Essential documents:** `data/documents.csv` lists policy documents and laws.
- **Reports:** `data/events.csv` holds the items, with `event_type` for month-to-month comparison. `data/issues.csv` holds each month's summary.
- **Site:** `index.html` and `assets/`, with no build step or dependencies.
- **Checks:** `python3 scripts/validate.py` runs on every change. A failed check stops publishing.
- **Local preview:** `python3 -m http.server`, then open http://localhost:8000.

Figures from EDINET filings were selected and edited for this site. SIPRI figures are third-party estimates: Information from the Stockholm International Peace Research Institute (SIPRI), https://www.sipri.org.

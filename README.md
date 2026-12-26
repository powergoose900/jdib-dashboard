# JDIB Tracker

Sourced data on Japanese defense industrial base companies, with a dashboard and monthly reports. This test version covers Mitsubishi Heavy Industries, Synspective and Infostellar.

Every figure has a source and a date checked. Where nothing is published, the value is N/A with a reason. Nothing is estimated.

- **Data:** CSV files in `data/`, joined by `company_id` and `source_id`.
- **Site:** `index.html` and `assets/`, with no build step or dependencies.
- **Checks:** `python3 scripts/validate.py` runs on every change. A failed check stops publishing.
- **Local preview:** `python3 -m http.server`, then open http://localhost:8000.

Figures from EDINET filings were selected and edited for this site. SIPRI figures are third-party estimates: Information from the Stockholm International Peace Research Institute (SIPRI), https://www.sipri.org.

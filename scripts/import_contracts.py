#!/usr/bin/env python3
"""Rebuild data/contracts.csv from the Ministry of Defense's published contract lists.

    pip install openpyxl pdfplumber
    python3 scripts/import_contracts.py --to 2026-10 --cache ~/atla-cache

Reads these:
  - the ministry's monthly lists, downloaded into the cache folder once each
  - data/contractors.csv: corporate numbers of the companies to look for
  - data/contracts_announced.csv: contracts known only from the companies
  - data/contract_titles.csv: English titles, keyed by the Japanese title
  - data/contract_fixes.csv: rows where the ministry printed a wrong corporate number
  - data/contracts_set_aside.csv: rows that show a tracked company's name but are not its contracts

Writes data/contracts.csv, data/contracts_withheld.csv and the list entries in
data/sources.csv. Rows are matched by corporate number, never by a similar
name. Anything doubtful is printed for review and left out. After checking such
a row by hand, add it to data/contract_fixes.csv to keep it. A company with no
number in contractors.csv is only looked for by name, and its rows are printed.

Where an agent signed (三菱重工業株式会社 代理 株式会社ヨネイ), the ministry prints the
agent's number, so the company named before 代理 is used. Every row is then
searched for the tracked names. The import stops if one appears on a row that
was neither added nor set aside.
"""
import argparse, csv, datetime, json, re, sys, time, unicodedata, urllib.error, urllib.request
from pathlib import Path

import openpyxl
import pdfplumber

DATA = Path(__file__).resolve().parent.parent / "data"
BASE = "https://www.mod.go.jp/"
CENTRAL, LOCAL = BASE + "atla/souhon/supply/jisseki/rakusatu/", BASE + "atla/data/info/"
INTERNAL = BASE + "j/budget/chotatsu/naikyoku/keiyaku/"
MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]
METHOD = {"kyoso": "Competitive", "kyousou": "Competitive", "k": "Competitive",
          "zuikei": "Negotiated", "z": "Negotiated", "tokutei": "Support payment"}
OFFICE = {
    "honbu": ("ny_honbu", "h", "ATLA headquarters"),
    "koukuu": ("ny_kenkyu_koukuu", "ko", "ATLA air systems research center"),
    "riku": ("ny_kenkyu_riku", "r", "ATLA ground systems research center"),
    "kantei": ("ny_kenkyu_kantei", "ka", "ATLA naval systems research center"),
    "shinsedai": ("ny_kenkyu_shinsedai", "shi", "ATLA next-generation systems research center"),
    "disti": ("ny_disti", "disti", "ATLA defense innovation institute"),
}
# FY2024 internal bureau files whose names carry a date
DATED = {(2024, 4): "_20240628", (2024, 5): "_20240709", (2024, 6): "_20240809"}
AGENTS = {"株式会社ヨネイ": "Yonei (株式会社ヨネイ)"}
FIELDS = ["contract_id", "company_id", "subsidiary", "contract_date", "date_basis", "fiscal_year", "title_en", "title_ja",
          "customer", "role", "method", "value_jpy", "tax_basis", "value_original", "status", "na_reason", "footnote",
          "source_id", "location", "announced_source_id", "counts_toward_total", "second_check"]


def catalogue(last):
    """Yield (cache name, web address, office, method, title) for every list up to `last` (year, month)."""
    for fy in range(2023, last[0] + 1):
        era = f"{fy - 2018:02d}"
        for m in MONTHS:
            year = fy + (m < 4)
            if (year, m) > last:
                continue
            when = f"{datetime.date(year, m, 1):%B %Y}"
            kinds = ["kyoso", "zuikei", "tokutei"] if fy >= 2025 else [f"{k}_{t}" for k in ("kyoso", "zuikei") for t in ("kijunijo", "kijunmiman")]
            for kind in kinds:
                name = f"{era}_{kind}-{m:02d}.xlsx"
                yield name, f"{CENTRAL}kohyo_r{era}/{name}", "ATLA central procurement", METHOD[kind.split("_")[0]], when
            if fy < 2024:
                continue
            for key, (folder, code, office) in OFFICE.items():
                if key == "disti" and (year, m) < (2024, 10):
                    continue
                suffix = "ji" if key == "shinsedai" and (year, m) < (2024, 10) else code
                for kind in ("kyousou", "zuikei"):
                    name = f"{era}-ekimu-{kind}-{suffix}-{m:02d}.pdf"
                    yield f"{key}_{name}", f"{LOCAL}{folder}/pdf_ichiran/r{era}/{name}", office, METHOD[kind], when
            for kind in ("k", "z"):
                folder = f"fy{fy}/{m:02d}/" if fy == 2024 else f"fy{fy}/"
                name = f"{m:02d}_buppin_{kind}{DATED.get((fy, m), '')}.xlsx"
                yield f"naikyoku_fy{fy}-{m:02d}_{kind}.xlsx", INTERNAL + folder + name, "Ministry of Defense internal bureau", METHOD[kind], when


def fetch(name, url, cache):
    """Return the list, or None if the ministry has not published it.

    Each file is compared with the ministry's site once a day. A file the ministry has changed is downloaded again.
    """
    path, meta = cache / name, cache / (name + ".json")
    today = f"{datetime.date.today()}"
    known = json.loads(meta.read_text()) if path.exists() and meta.exists() else {}
    if known.get("checked") == today:
        return path
    ask = lambda method: urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "contract-list-import"}, method=method), timeout=60)
    try:
        with ask("HEAD" if known else "GET") as answer:
            changed = answer.headers.get("Last-Modified", "")
            body = None if known else answer.read()
        if known and changed != known["last_modified"]:
            with ask("GET") as answer:
                body = answer.read()
            if body != path.read_bytes():
                print(f"The ministry changed {name}: {known['last_modified']} is now {changed}")
        if body is not None:
            if body[:2] != b"PK" and body[:4] != b"%PDF":
                sys.exit(f"{url} did not return a list. Stopping.")
            path.write_bytes(body)
        meta.write_text(json.dumps({"url": url, "last_modified": changed, "checked": today}))
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        if known:
            print(f"The ministry has removed {name}. The copy from {known.get('checked', 'an earlier run')} is used.")
            return path
        return None
    finally:
        time.sleep(0.4)
    return path


def flat(value):
    return unicodedata.normalize("NFKC", str(value if value is not None else ""))


def tight(value):
    return re.sub(r"\s+", "", flat(value))


def iso(value):
    if isinstance(value, datetime.datetime):
        return value.date().isoformat()
    if isinstance(value, (int, float)):
        return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(value))).isoformat()
    text = tight(value)
    if m := re.search(r"(?:令和|R)(元|\d+)[年.](\d+)[月.](\d+)", text):
        return datetime.date(2018 + (1 if m[1] == "元" else int(m[1])), int(m[2]), int(m[3])).isoformat()
    if m := re.search(r"(20\d\d)[年/.-](\d+)[月/.-](\d+)", text):
        return datetime.date(int(m[1]), int(m[2]), int(m[3])).isoformat()
    return ""


def tables(path):
    """Yield (location, cells) for each row of each visible sheet or PDF page, and None between tables."""
    if path.suffix == ".xlsx":
        for sheet in openpyxl.load_workbook(path, data_only=True):
            if sheet.sheet_state != "visible":
                continue
            yield None
            blank = 0
            for n, row in enumerate(sheet.iter_rows(values_only=True, max_col=30), 1):
                blank = 0 if any(c is not None for c in row) else blank + 1
                if blank > 200:
                    break
                yield f"row {n}", row
    else:
        with pdfplumber.open(path) as pdf:
            for n, page in enumerate(pdf.pages, 1):
                for table in page.extract_tables():
                    for row in table:
                        yield f"p.{n}", row


def rows(path):
    """Yield one dictionary per contract in a list."""
    head = None
    for item in tables(path):
        if item is None:
            head = None
            continue
        where, cells = item
        words = [tight(c) for c in cells]
        if any("契約金額" in w for w in words) and any("相手方" in w for w in words):
            find = lambda *keys: next((i for i, w in enumerate(words) if any(k in w for k in keys)), None)
            head = {"title": find("名称及び数量", "物品役務等の名称"), "date": find("締結"), "party": find("相手方"), "number": find("法人番号"), "value": find("契約金額")}
            if None in head.values():
                sys.exit(f"{path.name}: a column is missing: {head}")
            continue
        if not head or len(cells) <= max(head.values()):
            continue
        row = {k: cells[i] for k, i in head.items()}
        if tight(row["title"]) in ("", "該当なし") or not tight(row["value"]):
            continue
        digits = re.sub(r"[^\d.]", "", flat(row["value"]))
        lines = flat(row["title"]).strip().split("\n")
        if len(lines) > 1 and re.fullmatch(r"[\d,]+\s*\D{1,3}(他.*)?", lines[-1].strip()):
            lines.pop()  # the research centers put the quantity under the title
        row["title"] = "\n".join(lines)
        yield {"where": where, "title": re.sub(r"\s+", " " if path.suffix == ".xlsx" else "", flat(row["title"])).strip(), "date": iso(row["date"]),
               "party": flat(row["party"]).strip(), "number": re.sub(r"\D", "", flat(row["number"])), "value": round(float(digits)) if digits else None}


def read(name):
    with open(DATA / f"{name}.csv", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write(name, fields, records):
    with open(DATA / f"{name}.csv", "w", encoding="utf-8", newline="") as f:
        out = csv.DictWriter(f, fields, lineterminator="\n")
        out.writeheader()
        out.writerows(records)


def year_of(date):
    y, m = int(date[:4]), int(date[5:7])
    return f"FY{y - (m < 4)}"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--to", required=True, help="last month to read, such as 2026-10")
    parser.add_argument("--cache", required=True, type=Path)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    last = tuple(int(x) for x in args.to.split("-"))

    contractors = read("contractors")
    by_number = {c["corporate_number"]: c for c in contractors if c["corporate_number"]}
    by_name = {tight(c["name_ja"]): c for c in contractors}
    company_name = lambda party: re.sub(r"^(株式会社|\(株\))|(株式会社|\(株\)).*$", "", tight(party.split("\n")[0]))
    until = {(s["company_id"], s["name_en"]): s["until"] for s in read("subsidiaries") if s["until"]}
    plain = lambda name: re.sub(r"株式会社|\(株\)", "", tight(name)).upper()
    tracked = {plain(r["name_ja"]) for f in ("companies", "subsidiaries", "contractors") for r in read(f) if r["company_id"] and r["name_ja"]}
    aside = {a["contract_id"]: a["contractor_ja"] for a in read("contracts_set_aside")}
    english = {t["title_ja"]: t["title_en"] for t in read("contract_titles")}
    announced = read("contracts_announced")
    extra = {a["matches"]: a for a in announced if a["matches"]}
    fixes = {f["contract_id"]: f for f in read("contract_fixes")}

    # A list keeps its id from run to run, because other files cite these ids.
    sources, kept = [], {}
    for s in read("sources"):
        if s["source_type"] == "contract list":
            kept[s["url"]] = s["source_id"]
        else:
            sources.append(s)
    spare = max((int(i[1:]) for i in kept.values()), default=0)
    used, found, withheld, unreadable, review, missing, total, skipped = {}, [], {}, {}, [], [], 0, []
    for name, url, office, method, when in catalogue(last):
        path = fetch(name, url, args.cache)
        if path is None:
            missing.append(name)
            continue
        for n, row in enumerate(rows(path), 1):
            total += 1
            key = f"{name.rsplit('.', 1)[0]}-{n}"
            fix = fixes.pop(key, None)
            if fix:
                if fix["printed_number"] != row["number"] or fix["title_ja"] != row["title"]:
                    sys.exit(f"{key} no longer matches its line in contract_fixes.csv.")
                row["number"] = fix["corporate_number"]
            if not row["party"]:
                w = withheld.setdefault((year_of(row["date"]), office), [0, 0])
                w[0] += 1
                w[1] += row["value"] or 0
                continue
            who, named = by_number.get(row["number"]), by_name.get(company_name(row["party"]))
            principal, _, agent = tight(row["party"]).partition("代理")
            signed_by = ""
            if agent and company_name(principal) in by_name:
                who = named = by_name[company_name(principal)]
                agent = re.match(r'(株式会社)?.+?(?=東京都|北海道|大阪府|京都府|.{2,3}県|株式会社|$)(株式会社)?', agent)[0]
                signed_by = f"Signed for the company by an agent, {AGENTS.get(agent, agent)}."
            if who is None and named and named["corporate_number"] and len(row["number"]) != 13:
                who = named
            if who and row["date"] > until.get((who["company_id"], who["subsidiary"]), "9999"):
                continue  # signed after the company was sold
            if who is None:
                if key in aside:
                    if aside.pop(key) not in tight(row["party"]):
                        sys.exit(f"{key} no longer matches its line in contracts_set_aside.csv.")
                elif any(name_ja in tight(row["party"]).upper() for name_ja in tracked):
                    skipped.append(f"{key} {row['where']}: {tight(row['party'])}, {row['number']}: {row['title']}, {row['value']}")
                if named:
                    review.append(f"{name} {row['where']}: {company_name(row['party'])} has another company's number {row['number']}: {row['title']}, {row['value']}")
                continue
            if not row["date"] or not row["value"]:
                review.append(f"{name} {row['where']}: no date or value: {row['title']}")
                unreadable.setdefault(who["company_id"], []).append(" or ".join(k for k, bad in (("date", not row["date"]), ("title", "#REF!" in row["title"]), ("amount", not row["value"])) if bad))
                continue
            if not who["company_id"] and key not in extra:
                continue
            if name not in used:
                meta = json.loads((args.cache / (name + ".json")).read_text())
                stamp = datetime.datetime.strptime(meta["last_modified"], "%a, %d %b %Y %H:%M:%S %Z").date().isoformat() if meta["last_modified"] else "undated"
                if url not in kept:
                    spare += 1
                    kept[url] = f"L{spare:03d}"
                used[name] = kept[url]
                sources.append({"source_id": used[name], "title": f"{office}: {method.lower()} contracts, {when}" + (" (small)" if "kijunmiman" in name else ""), "url": url, "published": stamp,
                                "date_note": "Date the ministry last changed the file", "checked": meta["checked"], "source_type": "contract list", "language": "ja"})
            press = extra.pop(key, {})
            found.append({"contract_id": key, "company_id": who["company_id"], "subsidiary": who["subsidiary"], "contract_date": row["date"], "date_basis": "signed",
                          "fiscal_year": year_of(row["date"]), "title_en": press.get("title_en") or english.get(row["title"], ""), "title_ja": row["title"], "customer": office, "role": "prime",
                          "method": method, "value_jpy": row["value"], "tax_basis": "as listed", "value_original": "", "status": "published", "na_reason": "",
                          "footnote": press.get("footnote", "") or (fix["footnote"] if fix else signed_by), "source_id": used[name], "location": row["where"], "announced_source_id": press.get("source_id", ""), "counts_toward_total": "yes"})
    for a in announced:
        if a["matches"]:
            continue
        found.append({**{f: a.get(f, "") for f in FIELDS}, "method": "Company announcement", "fiscal_year": a["fiscal_year"] or year_of(a["contract_date"])})
    if skipped:
        sys.exit("\n  ".join(["These rows show a tracked name but were not added. Add the company to contractors.csv, or the row to contracts_set_aside.csv:", *skipped]))
    if aside:
        sys.exit(f"Rows set aside that match nothing in the lists: {list(aside)}")
    if fixes:
        sys.exit(f"Corrections that match nothing in the lists: {list(fixes)}")
    if extra:
        sys.exit(f"Announced contracts that match nothing in the lists: {list(extra)}")
    ids = [f["contract_id"] for f in found]
    if len(ids) != len(set(ids)):
        sys.exit("Two contracts have the same id.")

    found.sort(key=lambda f: (f["contract_date"], f["contract_id"]), reverse=True)
    write("contracts", FIELDS, found)
    write("contracts_withheld", ["fiscal_year", "customer", "contract_count", "value_jpy"],
          [{"fiscal_year": y, "customer": o, "contract_count": c, "value_jpy": v} for (y, o), (c, v) in sorted(withheld.items())])
    write("sources", list(sources[0]), sources)
    checklist = read("source_checks")
    for r in checklist:
        if r["source_type"] != "Ministry contract lists":
            continue
        mine = [f for f in found if f["company_id"] == r["company_id"] and f["method"] != "Company announcement"]
        r["last_checked"], r["covers_to"] = f"{datetime.date.today()}", f"{datetime.date(last[0] + last[1] // 12, last[1] % 12 + 1, 1) - datetime.timedelta(days=1)}"
        r["result"], r["source_id"] = ("found", mine[0]["source_id"]) if mine else ("checked and nothing found", "")
        if mine:
            r["note"] = f"{len(mine):,} contract{'s' * (len(mine) > 1)}, subsidiaries included. The latest was signed on {mine[0]['contract_date']}."
            if r["company_id"] in unreadable:
                lost = unreadable[r["company_id"]]
                r["note"] += f" The lists show {len(lost)} more without a readable {' or '.join(sorted(set(lost)))}, so {'it is' if len(lost) == 1 else 'they are'} left out."
    write("source_checks", list(checklist[0]), checklist)
    print(f"{total} contracts read, {len(found)} kept, {len(used)} lists cited.")
    print(f"{len(missing)} lists not published:", ", ".join(missing))
    print(f"{len(review)} rows to review by hand:", *review, sep="\n  ")


if __name__ == "__main__":
    main()

"""Blocks publishing when a row breaks the sourcing rules. Uses only the standard library."""
import csv
import re
import sys
from pathlib import Path

DATA = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data"
REASONS = {"not disclosed", "not found", "source not readable", "not applicable"}
STATUS = {"published", "calculated", "classified", "N/A"}
LIFECYCLE = {"Active", "In development", "Status not stated", "Ended"}
DOMAINS = {"air", "land", "sea", "space", "cyber"}
EVENT_TYPES = {"contract", "delivery or launch", "results", "partnership", "company change"}
OWNER_KINDS = {"Company", "Fund or venture firm", "Government", "Joint company", "Person", "Employee or partner group"}
DATE = re.compile(r"\d{4}(-\d{2}(-\d{2})?)?")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
VALUES = {  # columns that hold the row's value
    "facts": ["value_num", "value_text"],
    "contracts": ["value_jpy"],
    "contract_totals": ["value_jpy_million"],
    "sector_shares": ["air_pct", "land_pct", "sea_pct", "space_pct"],
    "people": ["name_ja"],
    "shareholders": ["percent"],
    "platforms": ["name_en"],
    "facilities": ["site"],
    "subsidiaries": ["name_en"],
    "relationships": ["percent"],
    "holding_reports": ["percent"],
}


def read(name):
    with open(DATA / f"{name}.csv", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def is_number(value):
    try:
        float(value)
        return True
    except ValueError:
        return False


def check():
    errors = []
    sources = read("sources")
    companies = read("companies")
    issues = {r["issue"] for r in read("issues")}
    ids = {s["source_id"] for s in sources}
    company_ids = {c["company_id"] for c in companies}
    if len(ids) != len(sources):
        errors.append("sources: duplicate source_id")

    for s in sources:
        where = f"sources {s['source_id']}"
        if not s["url"].startswith("https://"):
            errors.append(f"{where}: link must start with https://")
        if not s["title"]:
            errors.append(f"{where}: no title")
        if s["published"] == "undated":
            if not s["date_note"]:
                errors.append(f"{where}: undated without a note")
        elif not DATE.fullmatch(s["published"]):
            errors.append(f"{where}: publication date must be a date or 'undated'")
        if not DAY.fullmatch(s["checked"]):
            errors.append(f"{where}: no date checked")

    for c in companies:
        if not c["hq_country"] or c["group"] not in ("Established", "Startup"):
            errors.append(f"companies {c['company_id']}: needs a headquarters country and a group")

    for name in ["companies", "events", *VALUES]:
        for i, r in enumerate(read(name), start=2):
            where = f"{name} line {i}"
            if name != "relationships" and r["company_id"] not in company_ids:
                errors.append(f"{where}: unknown company {r['company_id']!r}")
            if r["source_id"] not in ids:
                errors.append(f"{where}: no source")
            if name not in VALUES:
                continue
            if r["status"] not in STATUS:
                errors.append(f"{where}: unknown status {r['status']!r}")
            filled = [c for c in VALUES[name] if r[c]]
            if r["status"] == "N/A":
                if r.get("na_reason") not in REASONS:
                    errors.append(f"{where}: N/A without a valid reason")
                if filled:
                    errors.append(f"{where}: N/A row has a value")
            elif not filled:
                errors.append(f"{where}: no value and not marked N/A")
            elif r.get("na_reason"):
                errors.append(f"{where}: has a value and an N/A reason")
            for c in filled:
                if c not in ("value_text", "name_ja", "name_en", "site") and not is_number(r[c]):
                    errors.append(f"{where}: {c} is not a number")
            if r["status"] == "calculated" and not r["footnote"]:
                errors.append(f"{where}: calculated without a footnote")

    seen = set()
    for i, r in enumerate(read("facts"), start=2):
        key = tuple(r[k] for k in ("company_id", "measure", "subject", "period_label", "basis"))
        if key in seen:
            errors.append(f"facts line {i}: repeats {key}")
        seen.add(key)

    names = set()
    for i, r in enumerate(read("platforms"), start=2):
        where = f"platforms line {i}"
        if r["lifecycle"] not in LIFECYCLE or r["domain"] not in DOMAINS or r["kind"] not in ("system", "service"):
            errors.append(f"{where}: unknown lifecycle, domain or kind")
        if not r["category"] or not r["system_type"] or not r["lifecycle_basis"]:
            errors.append(f"{where}: needs a category, a type and a reason for its lifecycle")
        if r["lifecycle_source_id"] not in ids:
            errors.append(f"{where}: no source for its lifecycle")
        if (r["company_id"], r["name_en"]) in names:
            errors.append(f"{where}: repeats {r['name_en']!r}, which would count it twice")
        names.add((r["company_id"], r["name_en"]))

    owned = {(r["company_id"], r["name_en"]) for r in read("subsidiaries")}
    for name in ("platforms", "facilities", "contracts", "people", "events"):
        for i, r in enumerate(read(name), start=2):
            if r["subsidiary"] and (r["company_id"], r["subsidiary"]) not in owned:
                errors.append(f"{name} line {i}: subsidiary {r['subsidiary']!r} is not in subsidiaries.csv")

    # Every end of an ownership link must be a tracked company, a subsidiary or a named owner.
    owners = read("owners")
    named = {r["owner"] for r in owners}
    clash = named & (company_ids | {c["name_en"] for c in companies} | {n for _, n in owned if n})
    if len(named) != len(owners) or clash:
        errors.append(f"owners: a name is repeated or already used by a company or subsidiary {sorted(clash)}")
    for i, r in enumerate(owners, start=2):
        if r["source_id"] not in ids or r["kind"] not in OWNER_KINDS or not r["country"]:
            errors.append(f"owners line {i}: needs a source, a known kind and a country or 'Not stated'")
        if (r["country"] == "Not stated") == bool(r["country_basis"]):
            errors.append(f"owners line {i}: a country needs a basis, and 'Not stated' has none")
        if r["group_owner"] and (r["group_owner"] not in named or r["group_source_id"] not in ids):
            errors.append(f"owners line {i}: its group needs its own row and a source")
    filed = set()
    for i, r in enumerate(read("holding_reports"), start=2):
        if r["owner"] not in named | company_ids or not DAY.fullmatch(r["as_of"]) or not DAY.fullmatch(r["filed"]) or r["current"] not in ("yes", "no"):
            errors.append(f"holding_reports line {i}: needs a known owner, full dates and current yes or no")
        if r["current"] == "yes" and (r["company_id"], r["owner"]) in filed:
            errors.append(f"holding_reports line {i}: keep only the latest report per holder")
        if r["current"] == "yes":
            filed.add((r["company_id"], r["owner"]))
        elif not r["footnote"]:
            errors.append(f"holding_reports line {i}: say why it is not drawn")
    links = set()
    for i, r in enumerate(read("relationships"), start=2):
        if not {r["owner"], r["owned"]} <= named | company_ids or r["owner"] == r["owned"]:
            errors.append(f"relationships line {i}: unknown owner or company")
        if (r["owner"], r["owned"]) in links or not DATE.fullmatch(r["as_of"]):
            errors.append(f"relationships line {i}: repeated link or no date")
        links.add((r["owner"], r["owned"]))
    for i, r in enumerate(read("shareholders"), start=2):
        if r["owner"] and r["owner"] not in named | company_ids:
            errors.append(f"shareholders line {i}: owner {r['owner']!r} is not in owners.csv")
        if not r["owner"] and r["status"] != "N/A" and not r["footnote"]:
            errors.append(f"shareholders line {i}: an account held for others needs a footnote")
        if (r["owner"], r["company_id"]) in links:
            errors.append(f"shareholders line {i}: this link is also in relationships.csv")
    for i, r in enumerate(read("subsidiaries"), start=2):
        if r["status"] != "N/A" and (not r["country"] or bool(r["owned_pct"]) != (r["owned_source_id"] in ids)):
            errors.append(f"subsidiaries line {i}: needs a country, and a source for the share owned")

    contracts = read("contracts")
    seen = set()
    for i, r in enumerate(contracts, start=2):
        where = f"contracts line {i}"
        if r["contract_id"] in seen:
            errors.append(f"{where}: repeats {r['contract_id']}")
        seen.add(r["contract_id"])
        if not r["title_en"] and not r["title_ja"]:
            errors.append(f"{where}: no title")
        if r["contract_date"]:
            if not DAY.fullmatch(r["contract_date"]):
                errors.append(f"{where}: bad date")
            elif r["fiscal_year"] != f"FY{int(r['contract_date'][:4]) - (r['contract_date'][5:7] < '04')}":
                errors.append(f"{where}: fiscal year does not match its date")
        elif r["date_basis"] not in ("year only", "not stated"):
            errors.append(f"{where}: no date and no reason")
        if r["announced_source_id"] and r["announced_source_id"] not in ids:
            errors.append(f"{where}: unknown announcement source")
        if r["value_jpy"] and is_number(r["value_jpy"]) and float(r["value_jpy"]) <= 0:
            errors.append(f"{where}: value must be positive")

    # The monthly lists must add up to the agency's own yearly totals.
    for t in read("contract_totals"):
        if t["status"] == "N/A":
            continue
        rows = [r for r in contracts if r["company_id"] == t["company_id"] and not r["subsidiary"]
                and r["fiscal_year"] == t["fiscal_year"] and r["customer"] == "ATLA central procurement"]
        total, listed = float(t["value_jpy_million"]) * 1e6, sum(float(r["value_jpy"]) for r in rows)
        if abs(listed / total - 1) > 0.03 or abs(len(rows) - int(t["contract_count"])) > 3:
            errors.append(f"contracts: {t['company_id']} {t['fiscal_year']} is {listed:.0f} in {len(rows)} contracts, but the yearly total is {total:.0f} in {t['contract_count']}")

    for r in read("events"):
        for other in filter(None, r["also_company_ids"].split(";")):
            if other not in company_ids or other == r["company_id"]:
                errors.append(f"events {r['event_id']}: unknown second company {other!r}")

    for i, r in enumerate(read("documents"), start=2):
        where = f"documents line {i}"
        if r["source_id"] not in ids:
            errors.append(f"{where}: no source")
        if not all(r[c] for c in ("name_en", "name_ja", "kind", "issuer", "about")) or not DATE.fullmatch(r["first_date"]):
            errors.append(f"{where}: needs names, a type, an issuer, a first date and a reason it matters")
        if not r["url_ja"].startswith("https://") or (r["url_en"] and not r["url_en"].startswith("https://")):
            errors.append(f"{where}: links must start with https://")

    for r in read("issues"):
        if not r["summary"]:
            errors.append(f"issues {r['issue']}: no summary")

    for i, r in enumerate(read("facilities"), start=2):
        where = f"facilities line {i}"
        if not (is_number(r["lat"]) and is_number(r["lon"]) and 20 < float(r["lat"]) < 46 and 122 < float(r["lon"]) < 154):
            errors.append(f"{where}: position is not in Japan")
        if r["position_source_id"] not in ids or not r["position_basis"]:
            errors.append(f"{where}: no source for its position")
        if not r["prefecture"] or not r["prefecture_ja"]:
            errors.append(f"{where}: no prefecture")
        if r["site_status"] not in ("Operating", "Planned"):
            errors.append(f"{where}: unknown site status")

    for i, r in enumerate(read("events"), start=2):
        where = f"events line {i}"
        for c in ("event_date", "published_date"):
            if not DAY.fullmatch(r[c]):
                errors.append(f"{where}: {c} is not a full date")
        if r["issue"] not in issues:
            errors.append(f"{where}: unknown issue")
        if r["decision"] not in ("include", "exclude", "needs check") or not r["reason"]:
            errors.append(f"{where}: needs a decision and a reason")
        if r["decision"] == "include" and not (r["category"] and r["summary"] and r["event_type"] in EVENT_TYPES):
            errors.append(f"{where}: included without a category, type or summary")
    return errors


if __name__ == "__main__":
    problems = check()
    print("\n".join(problems) or "All rows have a source, a date and a value or an N/A reason.")
    sys.exit(bool(problems))

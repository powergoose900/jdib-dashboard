"""Blocks publishing when a row breaks the sourcing rules. Uses only the standard library."""
import csv
import datetime
import re
import sys
import unicodedata
from pathlib import Path

DATA = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data"
REASONS = {"not disclosed", "not found", "source not readable", "not applicable"}
STATUS = {"published", "calculated", "classified", "N/A"}
LIFECYCLE = {"Active or on order", "In development", "Status not stated", "Ended"}
DOMAINS = {"air", "land", "sea", "space", "cyber"}
# Items on the same day about the same company that were checked and are two different things.
SEPARATE_ITEMS = [{"E018", "E019"}, {"E021", "E048"}, {"E049", "E065"}]
EVENT_TYPES = {"contract", "delivery or launch", "results", "partnership", "company change", "safety"}
OWNER_KINDS = {"Company", "Fund or venture firm", "Government", "Joint company", "Person", "Employee or partner group"}
SOURCE_TYPES = ["Ministry contract lists", "Official gazette", "Company announcements", "Financial filings", "Shareholder reports", "Press"]
NEWS_DECISIONS = {"event", "about defense, not an event", "not about defense"}
RESULTS = {"found", "checked and nothing found", "could not open", "not checked", "not applicable"}
AUDIT_RESULTS = {"In the tracker", "In the tracker, under its parent", "Next in line", "Not included"}
PROFILES = {"full", "short", "watchlist"}
READ_TWICE = ["facts", "platforms", "facilities", "people", "shareholders", "relationships", "holding_reports", "subsidiaries", "contract_totals", "events", "contracts_announced"]
COPIES = {"press", "third-party copy"}
OVERDUE_DAYS = 45
STATUS_DAYS = 365  # a system's status is looked at again after a year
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
        if r["lifecycle"] == "Status not stated" and not (r["lifecycle_search"] and r["lifecycle_checked"]):
            errors.append(f"{where}: say what was searched for its status, and when")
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
        if r["until"] and (not DAY.fullmatch(r["until"]) or not r["footnote"] or r["owned_pct"]):
            errors.append(f"subsidiaries line {i}: a former subsidiary needs its last day and a footnote, and no share owned")
    until = {(r["company_id"], r["name_en"]): r["until"] for r in read("subsidiaries") if r["until"]}

    contracts = read("contracts")
    seen = set()
    for i, r in enumerate(contracts, start=2):
        where = f"contracts line {i}"
        if r["contract_id"] in seen:
            errors.append(f"{where}: repeats {r['contract_id']}")
        seen.add(r["contract_id"])
        if r["contract_date"] > until.get((r["company_id"], r["subsidiary"]), "9999"):
            errors.append(f"{where}: signed after {r['subsidiary']} left the group")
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
        rows = [r for r in contracts if r["company_id"] == t["company_id"] and r["subsidiary"] == t["subsidiary"]
                and r["fiscal_year"] == t["fiscal_year"] and r["customer"] == "ATLA central procurement"]
        total, listed = float(t["value_jpy_million"]) * 1e6, sum(float(r["value_jpy"]) for r in rows)
        off = abs(listed / total - 1) > 0.03 or abs(len(rows) - int(t["contract_count"])) > 3
        if t["known_gap"] and not off:
            errors.append(f"contracts: {t['company_id']} {t['fiscal_year']} is marked as a known gap, but the lists now match the yearly total")
        if t["known_gap"] and "lists" not in t["footnote"]:
            errors.append(f"contracts: {t['company_id']} {t['fiscal_year']} needs a footnote on what the lists are missing")
        if off and not t["known_gap"]:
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
    return errors + checklist_errors(companies, ids) + audit_errors(companies, ids) + news_errors(company_ids) + outdated_statuses() + second_read_errors() + identity_errors(companies) + twin_errors(contracts) + arithmetic_errors()


def checklist_errors(companies, ids):
    """Every company needs a result and a date for every kind of source."""
    errors, rows = [], {}
    for i, r in enumerate(read("source_checks"), start=2):
        where, key = f"source_checks line {i}", (r["company_id"], r["source_type"])
        if key in rows:
            errors.append(f"{where}: repeats {key}")
        rows[key] = r
        if r["source_type"] not in SOURCE_TYPES or r["result"] not in RESULTS:
            errors.append(f"{where}: unknown source type or result")
        if r["result"] != "not checked" and not DAY.fullmatch(r["last_checked"]):
            errors.append(f"{where}: no date checked")
        if r["last_checked"] > f"{datetime.date.today()}":
            errors.append(f"{where}: checked in the future")
        if (r["result"] == "found") != (r["source_id"] in ids) and r["result"] != "could not open":
            errors.append(f"{where}: 'found' needs a source, and other results have none")
        if r["result"] != "found" and not r["note"]:
            errors.append(f"{where}: say what was searched or why it does not apply")
        # A web search alone misses items, so it does not count as having checked a company's news.
        if r["source_type"] == "Company announcements" and r["result"] in ("found", "checked and nothing found") and "news list was read" not in r["note"]:
            errors.append(f"{where}: read the company's own news list, or record it as 'could not open'")
    known = {c["company_id"] for c in companies}
    errors += [f"source_checks: unknown company {c!r}" for c in {k[0] for k in rows} - known]
    for c in companies:
        if c["profile"] not in PROFILES:
            errors.append(f"companies {c['company_id']}: unknown profile {c['profile']!r}")
        for kind in SOURCE_TYPES:
            r = rows.get((c["company_id"], kind))
            if not r or (r["result"] == "not checked" and c["profile"] != "watchlist"):
                errors.append(f"{c['company_id']}: {kind} not checked. Check it, or move the company to the watchlist")
    return errors


def audit_errors(companies, source_ids):
    """The record of every company looked at must agree with the companies that are in the tracker."""
    errors, own, ids = [], {}, {c["company_id"] for c in companies}
    for r in read("audit"):
        where = f"audit {r['name_en']}"
        if r["result"] not in AUDIT_RESULTS:
            errors.append(f"{where}: unknown result {r['result']!r}")
        if r["result"] == "In the tracker":
            own[r["company_id"]] = own.get(r["company_id"], 0) + 1
        elif not r["reason"]:
            errors.append(f"{where}: no reason")
        if (r["included"] == "yes") != r["result"].startswith("In the tracker") or (r["included"] == "yes") != (r["company_id"] in ids):
            errors.append(f"{where}: 'included' does not match its result or company")
        if not r["found_in"] or r["source_id"] not in source_ids or (r["also_source_id"] and r["also_source_id"] not in source_ids):
            errors.append(f"{where}: say where it was found, with a source")
        if r["contract_url"] and not r["contract_url"].startswith("https://"):
            errors.append(f"{where}: link must start with https://")
    return errors + [f"audit: {c} must be listed once as 'In the tracker'" for c in ids if own.get(c) != 1]


def news_errors(company_ids):
    """Every item on a company's own news list needs a decision, so that a missed one shows."""
    errors, count, events = [], {}, {r["event_id"]: r for r in read("events")}
    first, last = min(r["covers_from"] for r in read("issues")), max(r["covers_to"] for r in read("issues"))
    for i, r in enumerate(read("news_items"), start=2):
        where, event = f"news_items line {i}", events.get(r["event_id"])
        count[r["company_id"]] = count.get(r["company_id"], 0) + 1
        if r["company_id"] not in company_ids or not r["title_en"]:
            errors.append(f"{where}: unknown company or no title")
        if not DAY.fullmatch(r["published"]) or not first <= r["published"] <= last:
            errors.append(f"{where}: published outside the monthly reports")
        if r["decision"] not in NEWS_DECISIONS:
            errors.append(f"{where}: needs a decision")
        if (r["decision"] == "event") != (event is not None and r["company_id"] in [event["company_id"], *event["also_company_ids"].split(";")]):
            errors.append(f"{where}: an event needs a row about this company in events.csv, and other items have none")
        if r["decision"] == "about defense, not an event" and not r["reason"]:
            errors.append(f"{where}: say why it is not an event")
    for r in read("source_checks"):
        listed = r["source_type"] == "Company announcements" and r["result"] == "found"
        if listed != r["news_items"].isdigit() or listed and int(r["news_items"]) != count.get(r["company_id"], 0):
            errors.append(f"{r['company_id']}: {r['news_items'] or 'no count of'} items on the news list, but {count.get(r['company_id'], 0)} with a decision")
    return errors


def overdue():
    limit = f"{datetime.date.today() - datetime.timedelta(days=OVERDUE_DAYS)}"
    late = [f"{r['company_id']}: {r['source_type']} last checked {r['last_checked']}" for r in read("source_checks") if r["result"] != "not applicable" and r["last_checked"] < limit]
    limit = f"{datetime.date.today() - datetime.timedelta(days=STATUS_DAYS)}"
    dates = {s["source_id"]: s["checked"] if s["published"] == "undated" else s["published"] for s in read("sources")}
    return late + [f"{r['company_id']}: status of {r['system_id']} {r['name_en']} rests on a source from {dates[r['lifecycle_source_id']]} and was not checked again"
                   for r in read("platforms") if r["status"] != "N/A" and r["lifecycle"] != "Ended" and max(dates[r["lifecycle_source_id"]], r["lifecycle_checked"]) < limit]


def outdated_statuses():
    """A system that is not yet active or on order needs another look whenever the ministry orders something with its name."""
    errors, plain = [], lambda text: unicodedata.normalize("NFKC", text).upper()
    orders = sorted((c for c in read("contracts") if c["customer"] == "ATLA central procurement"), key=lambda c: (c["contract_date"], c["contract_id"]))
    for r in read("platforms"):
        words = [plain(w) for w in r["contract_words"].split(";") if w]
        if r["lifecycle"] not in ("In development", "Status not stated"):
            continue
        named = [c["contract_id"] for c in orders if c["company_id"] == r["company_id"] and any(w in plain(c["title_ja"]) for w in words)]
        if (named[-1] if named else "") != r["newest_contract"]:
            errors.append(f"platforms {r['system_id']} {r['name_en']} is {r['lifecycle']!r}, but the newest order naming it is {named[-1] if named else 'none'}. Check the status, then update newest_contract")
    return errors


def second_read_errors():
    """A figure read only once is not published."""
    errors = []
    for name in READ_TWICE:
        for i, r in enumerate(read(name), start=2):
            held = r.get("status") == "N/A" or r.get("decision") == "needs check" or r.get("matches")
            if not held and r["second_check"] != "matched":
                errors.append(f"{name} line {i}: not read a second time ({r['company_id'] if 'company_id' in r else r['owned']})")
    for i, r in enumerate(read("documents"), start=2):
        if r["second_check"] not in ("matched", "could not reopen"):
            errors.append(f"documents line {i}: not read a second time")
    return errors


def identity_errors(companies):
    """Contracts are matched by corporate number, so every company needs a valid one."""
    errors, own, seen = [], set(), set()
    for i, r in enumerate(read("contractors"), start=2):
        n = r["corporate_number"]
        if n:
            digits = [int(d) for d in n[:0:-1]] if n.isdigit() else []
            if len(n) != 13 or not digits or int(n[0]) != 9 - sum(d * (1 + k % 2) for k, d in enumerate(digits)) % 9:
                errors.append(f"contractors line {i}: {n} is not a valid corporate number")
            if n in seen:
                errors.append(f"contractors line {i}: repeats {n}")
            seen.add(n)
            if not r["subsidiary"] or r["company_id"] == "astroscale" or r["company_id"] == "qps":
                own.add(r["company_id"])
    return errors + [f"contractors: {c['company_id']} has no corporate number" for c in companies if c["company_id"] not in own]


def twin_errors(contracts):
    """The same contract or news item must not be counted twice."""
    errors, first, sources = [], {}, {s["source_id"]: s for s in read("sources")}
    listed = lambda r: r["source_id"].startswith("L")
    # Two lists can show the same order. Both are kept only if ATLA's own yearly count includes both.
    central = [(r["company_id"], r["subsidiary"], r["fiscal_year"]) for r in contracts if listed(r) and r["customer"] == "ATLA central procurement"]
    agreed = {k for t in read("contract_totals") if t["contract_count"] for k in [(t["company_id"], t["subsidiary"], t["fiscal_year"])] if central.count(k) == int(t["contract_count"])}
    for r in contracts:
        key = (r["company_id"], r["subsidiary"], r["contract_date"], r["value_jpy"], r["title_ja"] or r["title_en"])
        # The ministry sometimes lists two identical orders on separate lines of one list. Those are real.
        separate = any(x["footnote"].startswith("A separate order") for x in (r, first.get(key, r)))
        if r["value_jpy"] and key in first and not separate and (first[key]["source_id"] != r["source_id"] or first[key]["location"] == r["location"]) and (r["company_id"], r["subsidiary"], r["fiscal_year"]) not in agreed:
            errors.append(f"contracts: {r['contract_id']} looks the same as {first[key]['contract_id']}")
        first.setdefault(key, r)
    for a in contracts:
        if listed(a):
            continue
        if not a["footnote"]:
            errors.append(f"contracts_announced {a['contract_id']}: no matching contract on the ministry's lists. Say why")
        if a["value_jpy"] and a["counts_toward_total"] == "yes" and sources[a["source_id"]]["source_type"] in COPIES:
            errors.append(f"contracts_announced {a['contract_id']}: an amount known only from the press cannot count toward totals")
        if not a["value_jpy"] or not DAY.fullmatch(a["contract_date"]) or "lists" in a["footnote"]:
            continue
        for r in contracts:
            if listed(r) and r["company_id"] == a["company_id"] and abs(float(r["value_jpy"]) / float(a["value_jpy"]) - 1) < 0.12 \
                    and abs((datetime.date.fromisoformat(r["contract_date"]) - datetime.date.fromisoformat(a["contract_date"])).days) <= 45:
                errors.append(f"contracts_announced {a['contract_id']}: may be the same contract as {r['contract_id']}")
    seen = {}
    for r in read("events"):
        key = (r["company_id"], r["event_date"], r["event_type"])
        if r["decision"] == "include" and key in seen and {r["event_id"], seen[key]} not in SEPARATE_ITEMS:
            errors.append(f"events {r['event_id']}: same company, day and type as {seen[key]}")
        seen[key] = r["event_id"]
    return errors


def arithmetic_errors():
    """Work out ratios again, and stop on changes that look like a slipped unit."""
    errors, facts = [], [r for r in read("facts") if r["status"] != "N/A" and r["value_num"] and r["basis"] != "as first reported"]
    get = {(r["company_id"], r["measure"], r["period_label"]): float(r["value_num"]) for r in facts}
    ratios = {"Net profit margin": "Net profit", "Ministry of Defense share of revenue": "Sales to Ministry of Defense", "Defense & Space share of revenue": "Defense & Space revenue"}
    for r in facts:
        co, year, value = r["company_id"], r["period_label"], float(r["value_num"])
        top, bottom = get.get((co, ratios.get(r["measure"]), year)), get.get((co, "Revenue", year))
        if top is not None and bottom and abs(top / bottom * 100 - value) > 0.15:
            errors.append(f"facts: {co} {r['measure']} {year} is {value}, but its parts give {top / bottom * 100:.1f}")
        if r["unit"] == "%" and "share" in r["measure"] and not 0 <= value <= 100:
            errors.append(f"facts: {co} {r['measure']} {year} is outside 0 to 100%")
        if r["measure"] in ("Revenue", "Total assets", "Sales to Ministry of Defense", "Defense & Space revenue") and re.fullmatch(r"FY\d{4}", year):
            before = get.get((co, r["measure"], f"FY{int(year[2:]) - 1}"))
            if before and value and not 0.1 <= value / before <= 10 and "Large change confirmed" not in r["footnote"]:
                errors.append(f"facts: {co} {r['measure']} {year} went from {before} to {value}. Confirm it in the note, or fix the unit")
        assets = get.get((co, "Total assets", year))
        if r["measure"] == "Net assets" and assets and value > assets:
            errors.append(f"facts: {co} net assets {year} are larger than its total assets")
    held = {}
    for name, company in (("shareholders", "company_id"), ("relationships", "owned")):
        for r in read(name):
            if r["percent"]:
                held[r[company]] = held.get(r[company], 0) + float(r["percent"])
    return errors + [f"shareholders: {c} adds up to {total:.1f}%" for c, total in held.items() if total > 100.5]


if __name__ == "__main__":
    problems = check()
    print("\n".join(problems) or "Passed: every row has a source and a date, was read twice or is marked N/A, and every company has a complete source checklist.")
    late = overdue()
    if late:
        print(f"Overdue, shown on the site but not blocking ({len(late)}):", *late, sep="\n  ")
    sys.exit(bool(problems))

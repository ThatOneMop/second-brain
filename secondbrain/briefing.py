"""Daily briefing: open tasks, upcoming dates, recent decisions."""
import re, datetime as dt
from . import areas as _areas


def clean(t):
    t = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1", t)
    t = re.sub(r"\*\*|__|`", "", t)
    return t.strip(" -*>#|")


def _item(text, ref):
    a = _areas.classify(text, ref.get("section", ""))
    return {"text": clean(text), **ref, "area": a if a != "Other" else ref["area"]}


MONTHS = {m: i + 1 for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                          "september", "october", "november", "december"])}
MON3 = {k[:3]: v for k, v in MONTHS.items()}
TASK_RE = [re.compile(r"^\s*[-*]\s*\[ \]\s*(.+)$"), re.compile(r"^\s*(?:[-*]\s*)?(?:\*\*)?(?:TODO|To do|Next action|Next step)s?(?:\*\*)?\s*[:\-]\s*(.+)$", re.I)]
CSV_TITLE = re.compile(r"(?:^|\| )title: ([^|]+)")
CSV_STATUS = re.compile(r"(?:^|\| )status: ([^|]+)")
CSV_NEXT = re.compile(r"(?:^|\| )next_action: ([^|]+)")
SKIP_DATE_LINE = re.compile(r"\b(export(ed)?|snapshot|as of|asked|saved|written|updated|generated)\b", re.I)
DONE_STATUS = re.compile(r"\b(done|complete|completed|closed|cancelled|canceled|superseded)\b", re.I)
DECISION_RE = re.compile(r"^\s*[-*]?\s*(?:\*\*)?(Decision|Decided|Agreed|Rule|We will|[A-Z][a-z]+ wants|[A-Z][a-z]+ approved)\b(?:\*\*)?\s*[:\-]\s*(.{12,})$", re.I)
DATE_RES = [
    (re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|–|to)?\s*(?:\d{1,2}\s*)?(" + "|".join(MONTHS) + r"|" + "|".join(MON3) + r")\.?,?\s+(20\d\d)\b", re.I), "dmy"),
    (re.compile(r"\b(" + "|".join(MONTHS) + r"|" + "|".join(MON3) + r")\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b", re.I), "mdy"),
    (re.compile(r"\b(20\d\d)-(\d\d)-(\d\d)\b"), "iso"),
]


def _date(m, kind):
    try:
        if kind == "dmy":
            d, mo, y = int(m.group(1)), m.group(2).lower(), int(m.group(3))
        elif kind == "mdy":
            mo, d, y = m.group(1).lower(), int(m.group(2)), int(m.group(3))
        else:
            return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        return dt.date(y, MONTHS.get(mo) or MON3[mo[:3]], d)
    except Exception:
        return None


def build(store, today=None, horizon_days=180, limit=25):
    today = today or dt.date.today()
    tasks, upcoming, decisions = [], [], []
    seen = set()
    for d in store.all_docs():
        ref = {"id": d["id"], "title": d["title"], "area": d["area"], "source": d["source"], "section": ""}
        text = d["text"]
        section = ""
        for line in text.splitlines():
            line = line.strip()
            if not line or len(line) > 1200:
                continue
            if line.startswith("#"):
                section = clean(line)
                ref = {**ref, "section": section}
            if CSV_TITLE.search(line) and CSV_STATUS.search(line):
                st = CSV_STATUS.search(line).group(1).strip()
                if not DONE_STATUS.search(st):
                    t = CSV_TITLE.search(line).group(1).strip()
                    nx = CSV_NEXT.search(line)
                    t2 = f"{t} ({st})" + (f" -> {nx.group(1).strip()[:140]}" if nx else "")
                    if t.lower() not in seen:
                        seen.add(t.lower()); tasks.append(_item(t2, ref))
                continue
            if len(line) > 400:
                continue
            for rx in TASK_RE:
                m = rx.match(line)
                if m:
                    t = m.group(1).strip(" *")
                    if t.lower() not in seen and not DONE_STATUS.match(t):
                        seen.add(t.lower()); tasks.append(_item(t, ref))
            m = DECISION_RE.match(line)
            if m:
                t = (m.group(1) + ": " + m.group(2)).strip(" *") if m.group(1).lower() in ("rule",) or m.group(1).lower().endswith((" wants", " approved")) else m.group(2).strip(" *")
                if t.lower() not in seen:
                    seen.add(t.lower()); decisions.append({**_item(t, ref), "created": d["created"]})
            if line.startswith("#") or SKIP_DATE_LINE.search(line):
                continue
            for rx, kind in DATE_RES:
                for m in rx.finditer(line):
                    day = _date(m, kind)
                    if day and today <= day <= today + dt.timedelta(days=horizon_days):
                        key = (day, line[:80].lower())
                        if key not in seen:
                            seen.add(key); upcoming.append({"date": day.isoformat(), **_item(line[:240], ref)})
    upcoming.sort(key=lambda e: e["date"])
    decisions.sort(key=lambda e: e.get("created") or "", reverse=True)
    return {"today": today.isoformat(), "tasks": tasks[:limit * 2], "upcoming": upcoming[:limit], "decisions": decisions[:limit],
            "counts": {"tasks": len(tasks), "upcoming": len(upcoming), "decisions": len(decisions)}}


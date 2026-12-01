"""Plugin-style importers for AI chat exports and notes.

Each importer is registered with @importer(name, verified) and has:
  detect(obj, filename) -> bool   (obj is parsed JSON, or None for text files)
  parse(obj, filename)  -> iterable of docs {title, source, path, created, text}
`import_path()` walks files/folders/zips, auto-detects the platform and falls back to
generic JSON / Markdown / HTML / CSV importers.
"""
import csv, html, io, json, os, re, zipfile, datetime as dt
from html.parser import HTMLParser
from . import secrets_filter

REGISTRY = []
TEXT_EXT = {".md", ".markdown", ".txt", ".org", ".rst"}
MAX_FILE = 60 * 1024 * 1024
USER = "Me"


def importer(name, verified=True):
    def deco(cls):
        cls.name, cls.verified = name, verified
        REGISTRY.append(cls())
        return cls
    return deco


def _ts(v):
    if v in (None, ""):
        return ""
    try:
        if isinstance(v, (int, float)) or re.fullmatch(r"\d+(\.\d+)?", str(v)):
            v = float(v)
            if v > 1e12:
                v /= 1000
            return dt.datetime.fromtimestamp(v, dt.timezone.utc).strftime("%Y-%m-%d")
        return str(v)[:10]
    except Exception:
        return ""


def _role(r):
    r = (r or "").lower()
    if r in ("user", "human", "you", "me", USER.lower()):
        return USER
    return None


def _transcript(turns, assistant):
    lines = []
    for role, text in turns:
        text = (text or "").strip()
        if not text:
            continue
        who = _role(role) or (assistant if role.lower() in ("assistant", "model", "bot", "ai", "chatbot", "copilot", "grok", "gemini") else role.title())
        lines.append(f"{who}: {text}")
    return "\n\n".join(lines)


def _text_of(content):
    """Flatten the many shapes of message content into text."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(_text_of(c) for c in content if c is not None)
    if isinstance(content, dict):
        for k in ("parts", "text", "content", "message", "body", "value"):
            if k in content:
                return _text_of(content[k])
    return ""


# ---------------------------------------------------------------- ChatGPT
@importer("ChatGPT", verified=True)
class ChatGPT:
    def detect(self, obj, fn):
        return isinstance(obj, list) and obj and isinstance(obj[0], dict) and "mapping" in obj[0]

    def parse(self, obj, fn):
        for conv in obj:
            mapping = conv.get("mapping") or {}
            node, chain = conv.get("current_node"), []
            seen = set()
            while node and node in mapping and node not in seen:
                seen.add(node)
                chain.append(mapping[node])
                node = mapping[node].get("parent")
            if not chain:
                chain = list(mapping.values())
            else:
                chain.reverse()
            turns = []
            for n in chain:
                m = n.get("message") or {}
                role = (m.get("author") or {}).get("role", "")
                if role not in ("user", "assistant"):
                    continue
                c = m.get("content") or {}
                parts = c.get("parts") or ([c.get("text")] if c.get("text") else [])
                turns.append((role, "\n".join(p for p in parts if isinstance(p, str))))
            yield {"title": conv.get("title") or "ChatGPT chat", "source": "ChatGPT", "path": fn,
                   "created": _ts(conv.get("create_time")), "text": _transcript(turns, "ChatGPT")}


# ---------------------------------------------------------------- Claude
@importer("Claude", verified=True)
class Claude:
    def detect(self, obj, fn):
        return isinstance(obj, list) and obj and isinstance(obj[0], dict) and "chat_messages" in obj[0]

    def parse(self, obj, fn):
        for conv in obj:
            turns = []
            for m in conv.get("chat_messages") or []:
                text = m.get("text") or _text_of([c for c in (m.get("content") or []) if isinstance(c, dict) and c.get("type") == "text"])
                turns.append((m.get("sender", ""), text))
            yield {"title": conv.get("name") or "Claude chat", "source": "Claude", "path": fn,
                   "created": _ts(conv.get("created_at")), "text": _transcript(turns, "Claude")}


# ---------------------------------------------------------------- Gemini (Google Takeout My Activity JSON)
class _Strip(HTMLParser):
    def __init__(self):
        super().__init__()
        self.out = []

    def handle_data(self, d):
        self.out.append(d)

    def handle_starttag(self, tag, attrs):
        if tag in ("br", "p", "div", "li", "tr", "h1", "h2", "h3"):
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in ("p", "div", "li", "tr"):
            self.out.append("\n")


def strip_html(s):
    p = _Strip()
    p.feed(s or "")
    return re.sub(r"\n{3,}", "\n\n", html.unescape("".join(p.out))).strip()


@importer("Gemini", verified=False)
class Gemini:
    def detect(self, obj, fn):
        return isinstance(obj, list) and obj and isinstance(obj[0], dict) and any(
            "Gemini" in str(o.get("header", "")) + str(o.get("products", "")) for o in obj[:20] if isinstance(o, dict))

    def parse(self, obj, fn):
        by_day = {}
        for o in obj:
            if not isinstance(o, dict):
                continue
            prompt = re.sub(r"^(Prompted|Asked)\s+", "", o.get("title", ""))
            reply = "\n".join(strip_html(x.get("html", "")) for x in o.get("safeHtmlItem") or [] if isinstance(x, dict))
            day = _ts(o.get("time"))
            by_day.setdefault(day, []).extend([("user", prompt), ("assistant", reply)])
        for day, turns in sorted(by_day.items()):
            yield {"title": f"Gemini activity {day}", "source": "Gemini", "path": fn, "created": day,
                   "text": _transcript(turns, "Gemini")}


# ---------------------------------------------------------------- Grok (grok.com / X export)
@importer("Grok", verified=False)
class Grok:
    def detect(self, obj, fn):
        if isinstance(obj, dict) and isinstance(obj.get("conversations"), list) and obj["conversations"]:
            c = obj["conversations"][0]
            return isinstance(c, dict) and ("responses" in c or "conversation" in c)
        return "grok" in fn.lower() and isinstance(obj, (list, dict)) and bool(_grok_list(obj))

    def parse(self, obj, fn):
        for c in _grok_list(obj):
            meta = c.get("conversation") or c
            turns = []
            for r in c.get("responses") or c.get("messages") or []:
                r = r.get("response", r) if isinstance(r, dict) else {}
                turns.append((str(r.get("sender") or r.get("role") or ""), _text_of(r.get("message") or r.get("text") or r.get("content"))))
            yield {"title": meta.get("title") or "Grok chat", "source": "Grok", "path": fn,
                   "created": _ts(meta.get("create_time") or meta.get("createTime") or meta.get("created_at")),
                   "text": _transcript(turns, "Grok")}


def _grok_list(obj):
    if isinstance(obj, dict):
        obj = obj.get("conversations") or obj.get("grok_conversations") or []
    return [c for c in obj if isinstance(c, dict) and ("responses" in c or "conversation" in c)] if isinstance(obj, list) else []


# ---------------------------------------------------------------- Meta AI (Download Your Information JSON)
@importer("Meta AI", verified=False)
class MetaAI:
    def detect(self, obj, fn):
        return ("meta_ai" in fn.lower() or "ai_chats" in fn.lower()) and isinstance(obj, (list, dict))

    def parse(self, obj, fn):
        convs = obj if isinstance(obj, list) else next((v for v in obj.values() if isinstance(v, list)), [])
        for i, c in enumerate(convs):
            if not isinstance(c, dict):
                continue
            msgs = c.get("messages") or c.get("conversation") or []
            turns = [(str(m.get("sender_name") or m.get("author") or m.get("role") or ""), _text_of(m.get("content") or m.get("text")))
                     for m in msgs if isinstance(m, dict)]
            yield {"title": c.get("title") or f"Meta AI chat {i+1}", "source": "Meta AI", "path": fn,
                   "created": _ts(c.get("timestamp") or c.get("created_at")), "text": _transcript(turns, "Meta AI")}


# ---------------------------------------------------------------- Grok Bot / agent session exports
@importer("Grok Bot agent", verified=True)
class AgentSession:
    def detect(self, obj, fn):
        return isinstance(obj, dict) and isinstance(obj.get("messages"), list) and (
            not obj["messages"] or isinstance(obj["messages"][0], dict))

    def parse(self, obj, fn):
        src = obj.get("source") if isinstance(obj.get("source"), dict) else {}
        agent = src.get("agent") or obj.get("agent") or obj.get("title") or os.path.splitext(os.path.basename(fn))[0]
        turns = [(m.get("role") or m.get("sender") or "", _text_of(m.get("text") or m.get("content"))) for m in obj["messages"]]
        yield {"title": f"{agent} chat log ({os.path.basename(fn)})", "source": f"Agent: {agent}", "path": fn,
               "created": _ts(obj.get("created") or src.get("date")), "text": _transcript(turns, agent)}


# ---------------------------------------------------------------- Generic JSON fallback
@importer("Generic JSON", verified=True)
class GenericJSON:
    def detect(self, obj, fn):
        return obj is not None

    def parse(self, obj, fn):
        # A list of chat-like conversations?
        if isinstance(obj, list) and obj and all(isinstance(o, dict) for o in obj[:5]):
            msgs_key = next((k for k in ("messages", "chat_messages", "turns", "conversation") if k in obj[0]), None)
            if msgs_key:
                for i, c in enumerate(obj):
                    turns = [(str(m.get("role") or m.get("sender") or m.get("author") or ""), _text_of(m.get("content") or m.get("text")))
                             for m in c.get(msgs_key) or [] if isinstance(m, dict)]
                    yield {"title": c.get("title") or c.get("name") or f"Chat {i+1}", "source": "Chat export", "path": fn,
                           "created": _ts(c.get("created_at") or c.get("create_time")), "text": _transcript(turns, "AI")}
                return
        text = "\n".join(_walk_strings(obj))
        yield {"title": os.path.basename(fn), "source": "JSON file", "path": fn, "created": "", "text": text}


def _walk_strings(o, depth=0):
    if depth > 12:
        return
    if isinstance(o, str):
        if len(o) > 2 and not re.fullmatch(r"[0-9a-f\-]{16,}", o):
            yield o
    elif isinstance(o, dict):
        for k, v in o.items():
            if isinstance(v, str) and len(v) < 200 and k.lower() in ("title", "name", "status", "category"):
                yield f"{k}: {v}"
            else:
                yield from _walk_strings(v, depth + 1)
    elif isinstance(o, list):
        for v in o:
            yield from _walk_strings(v, depth + 1)


# ---------------------------------------------------------------- text-ish files
def parse_markdown(text, fn):
    base = os.path.splitext(os.path.basename(fn))[0]
    heading = next((l.lstrip("# ").strip() for l in text.splitlines() if re.match(r"#{1,6}\s+\S", l)), None)
    title = heading or base
    if not heading and base.lower() in ("script", "description", "readme", "notes", "index", "credits", "summary"):
        title = f"{os.path.basename(os.path.dirname(fn.split('!/')[-1]))} — {base}"
    src = "Notes"
    low = fn.lower()
    if "perplexity" in low or re.search(r"(?m)^\*\*?(Sources|Answer)\*\*?:?\s*$", text) and "perplexity" in text.lower():
        src = "Perplexity"
    return {"title": title, "source": src, "path": fn, "created": "", "text": text}


def parse_html(text, fn):
    low = fn.lower()
    body = strip_html(text)
    if "gemini" in low or "gemini apps" in body[:3000].lower():
        src = "Gemini"
    elif "copilot" in low:
        src = "Copilot"
    elif "perplexity" in low:
        src = "Perplexity"
    else:
        src = "Web page"
    m = re.search(r"<title>(.*?)</title>", text, re.S | re.I)
    title = html.unescape(m.group(1).strip()) if m and m.group(1).strip() else os.path.basename(fn)
    return {"title": title, "source": src, "path": fn, "created": "", "text": body}


def parse_csv(text, fn):
    """CSV: Copilot privacy export (unverified) groups by conversation; others become one doc per file."""
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows:
        return []
    cols = {c.lower(): c for c in rows[0].keys() if c}
    conv_col = next((cols[c] for c in cols if "conversation" in c or "thread" in c), None)
    msg_col = next((cols[c] for c in cols if c in ("message", "text", "content", "prompt", "body")), None)
    role_col = next((cols[c] for c in cols if c in ("author", "role", "sender", "speaker", "from")), None)
    p_col = next((cols[c] for c in cols if c in ("prompt", "question", "user message", "request")), None)
    r_col = next((cols[c] for c in cols if c in ("response", "answer", "ai response", "copilot response", "reply")), None)
    if p_col and r_col:
        groups = {}
        for r in rows:
            g = groups.setdefault(r.get(conv_col, "Chat") if conv_col else "Chat", [])
            g += [("user", r.get(p_col, "")), ("assistant", r.get(r_col, ""))]
        src = "Copilot" if "copilot" in fn.lower() else "Chat export"
        return [{"title": f"{src}: {k}"[:120], "source": src, "path": fn, "created": "", "text": _transcript(v, src)} for k, v in groups.items()]
    if msg_col and (role_col or "copilot" in fn.lower()):
        groups = {}
        for r in rows:
            groups.setdefault(r.get(conv_col, "Chat") if conv_col else "Chat", []).append((r.get(role_col, "") if role_col else "", r.get(msg_col, "")))
        src = "Copilot" if "copilot" in fn.lower() else "Chat export"
        return [{"title": f"{src}: {k}"[:120], "source": src, "path": fn, "created": "", "text": _transcript(v, src)} for k, v in groups.items()]
    lines = []
    for r in rows:
        lines.append(" | ".join(f"{k}: {v}" for k, v in r.items() if k and v))
    return [{"title": os.path.basename(fn), "source": "Spreadsheet", "path": fn, "created": "", "text": "\n".join(lines), "rows": rows}]


def parse_x_archive_js(text, fn):
    """X (Twitter) data archive: data/grok-chat-item.js = 'window.YTD.grok_chat_item.part0 = [...]' (unverified)."""
    try:
        obj = json.loads(text[text.index("=") + 1:].strip().rstrip(";"))
    except Exception:
        return []
    chats = {}
    for it in obj:
        if not isinstance(it, dict):
            continue
        m = next(iter(it.values())) if len(it) == 1 and isinstance(next(iter(it.values())), dict) else it
        cid = str(m.get("chatId") or m.get("conversationId") or "chat")
        chats.setdefault(cid, []).append((str(m.get("sender") or m.get("role") or ""), _text_of(m.get("message") or m.get("text")), m.get("createdAt") or ""))
    out = []
    for cid, turns in chats.items():
        turns.sort(key=lambda t: str(t[2]))
        tr = [("user" if t[0].lower() in ("user", "human") else "assistant", t[1]) for t in turns]
        out.append({"title": f"Grok on X chat {cid[-6:]}", "source": "Grok", "path": fn, "created": _ts(turns[0][2]), "text": _transcript(tr, "Grok")})
    return out


def parse_bytes(data, fn):
    ext = os.path.splitext(fn)[1].lower()
    text = data.decode("utf-8", errors="replace")
    if ext == ".js":
        return parse_x_archive_js(text, fn) if "grok" in os.path.basename(fn).lower() and text.lstrip().startswith("window.YTD") else []
    if ext == ".json":
        try:
            obj = json.loads(text)
        except Exception:
            return [parse_markdown(text, fn)]
        for imp in REGISTRY:
            try:
                if imp.detect(obj, fn):
                    return list(imp.parse(obj, fn))
            except Exception:
                continue
        return []
    if ext in TEXT_EXT:
        return [parse_markdown(text, fn)]
    if ext in (".html", ".htm"):
        return [parse_html(text, fn)]
    if ext == ".csv":
        return parse_csv(text, fn)
    return []


SUPPORTED = TEXT_EXT | {".json", ".html", ".htm", ".csv", ".js"}


def _finish(docs):
    for d in docs:
        d["text"] = secrets_filter.redact(d.get("text") or "")
        d["title"] = secrets_filter.redact(d.get("title") or "")
        if d["text"].strip():
            yield d


def import_path(path, _depth=0):
    """Yield docs from a file, folder or zip (zips can be nested once)."""
    if secrets_filter.is_secret_path(path):
        return
    if os.path.isdir(path):
        for root, dirs, files in os.walk(path):
            dirs[:] = sorted(d for d in dirs if d not in secrets_filter.SKIP_DIRS and not d.startswith("."))
            for f in sorted(files):
                p = os.path.join(root, f)
                if f.startswith(".") or secrets_filter.is_secret_path(f):
                    continue
                if os.path.splitext(f)[1].lower() in SUPPORTED | {".zip"}:
                    yield from import_path(p, _depth)
        return
    ext = os.path.splitext(path)[1].lower()
    if ext == ".zip":
        if _depth > 1:
            return
        try:
            zf = zipfile.ZipFile(path)
        except Exception:
            return
        with zf:
            for info in zf.infolist():
                n = info.filename
                parts = n.split("/")
                if info.is_dir() or info.file_size > MAX_FILE or any(p in secrets_filter.SKIP_DIRS or p.startswith(".") for p in parts):
                    continue
                if secrets_filter.is_secret_path(n):
                    continue
                e = os.path.splitext(n)[1].lower()
                label = f"{os.path.basename(path)}!/{n}"
                if e == ".zip":
                    import tempfile
                    with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as t:
                        t.write(zf.read(info))
                    try:
                        yield from import_path(t.name, _depth + 1)
                    finally:
                        os.unlink(t.name)
                elif e in SUPPORTED:
                    yield from _finish(parse_bytes(zf.read(info), label))
        return
    if ext in SUPPORTED and os.path.getsize(path) <= MAX_FILE:
        with open(path, "rb") as f:
            yield from _finish(parse_bytes(f.read(), path))


def platforms():
    out = [{"name": i.name, "verified": i.verified} for i in REGISTRY]
    out += [{"name": "Perplexity (Markdown export)", "verified": False}, {"name": "Copilot (CSV/HTML export)", "verified": False},
            {"name": "Grok on X (X data archive grok-chat-item.js)", "verified": False}, {"name": "Markdown / text / HTML / CSV notes", "verified": True}]
    return out

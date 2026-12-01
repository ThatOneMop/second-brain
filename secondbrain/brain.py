"""The Chief of Staff: retrieve relevant notes, then answer with citations.

Backends: offline (no AI, free), ollama (free, local), openrouter (paid key). Any LLM error falls back to offline.
"""
import json, re, urllib.request
from .store import fts_query

def system_prompt(settings):
    name = settings.get("owner_name") or "the user"
    about = settings.get("about_me") or ""
    return (f"You are {name}'s Chief of Staff. {about} Answer ONLY from the numbered notes. "
            "Cite notes like [1] or [2]. If the notes don't say, say you don't know yet. Be short, friendly and practical.")


def sentences(text):
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1", text)
    text = re.sub(r"\*\*|__|`", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    return [p.strip(" -*#|>") for p in parts if 15 <= len(p.strip()) <= 400]


INTENTS = [
    (re.compile(r"\b(next|todo|to do|should i|need to|plan)\b", re.I), re.compile(r"\b(TODO|next|need to|should|to do)\b", re.I)),
    (re.compile(r"\b(decide|decided|decision|rule|agree)", re.I), re.compile(r"\b(Decision|Decided|Rule|approved|agreed|keep|never|always)\b", re.I)),
    (re.compile(r"\b(status|progress|done|up to)\b", re.I), re.compile(r"\b(status|built|pass|done|complete|working|not yet|blocked|next)\b", re.I)),
    (re.compile(r"\b(when|date|upcoming)\b", re.I), re.compile(r"\b(\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|20\d\d)", re.I)),
]


SYN = {"decide": ["decid", "decis", "rule", "agree", "approv"], "decided": ["decid", "decis", "rule"],
       "next": ["todo", "next"], "status": ["status", "built", "done"], "events": ["event", "race"],
       "event": ["event", "race"], "swim": ["swim", "backstroke", "freestyle"]}


def stem(w):
    for suf in ("ing", "ion", "ed", "es", "s"):
        if len(w) > len(suf) + 3 and w.endswith(suf):
            return w[: -len(suf)]
    return w


def weights(question, store=None):
    import math
    _, words = fts_query(question)
    words = list(dict.fromkeys(words))
    n = store.total_chunks() if store else 1
    out = {}
    for w in words:
        idf = 1.0 + math.log((n + 1) / (store.df(w) + 1)) if store else 1.0
        out[w] = (idf, [stem(w)] + SYN.get(w, []))
    return out


def score_sentence(s, wts, boosts):
    low = re.sub(r"https?://\S+", " ", s.lower())
    sc, covered = 0.0, 0
    for w, (idf, forms) in wts.items():
        if re.search(r"\b" + re.escape(forms[0]) + r"[a-z]{0,4}\b", low):
            sc += idf; covered += 1          # the word itself
        elif any(re.search(r"\b" + re.escape(f) + r"[a-z]{0,4}\b", low) for f in forms[1:]):
            sc += idf * 0.5; covered += 1    # a synonym counts half
    if not covered:
        return 0.0
    if covered == len(wts) and len(wts) > 1:
        sc *= 1.6
    sc += sum(1.5 for rx in boosts if rx.search(s))
    return sc


def extractive(question, hits, max_sents=6, store=None):
    """Return (answer_text, used_hit_indexes)."""
    if not hits:
        return "I couldn't find anything about that in your second brain yet. Try importing more data or different words.", []
    wts = weights(question, store)
    boosts = [want for ask_rx, want in INTENTS if ask_rx.search(question)]
    total = sum(v[0] for v in wts.values()) or 1
    from . import areas
    q_area = areas.classify(question)
    scored = []
    for i, h in enumerate(hits):
        for j, s in enumerate(sentences(h["body"])):
            if len(s.split()) < 6:
                continue  # skip headings / fragments
            sc = score_sentence(s, wts, boosts)
            if sc < 0.4 * total:
                continue
            if q_area != "Other" and (h.get("area") == q_area or areas.classify(s) == q_area):
                sc *= 1.35
            scored.append((sc - i * 0.25 - j * 0.01, i, s))
    scored.sort(key=lambda x: -x[0])
    picked, seen = [], set()
    for sc, i, s in scored:
        key = re.sub(r"\W+", "", s.lower())[:50]
        if key in seen:
            continue
        seen.add(key)
        picked.append((i, s))
        if len(picked) >= max_sents:
            break
    if not picked:
        return "I found notes that might be related (see sources), but nothing that answers it directly.", list(range(min(3, len(hits))))
    order = []
    for i, _ in picked:
        if i not in order:
            order.append(i)
    lines = [f"- {s} [{order.index(i) + 1}]" for i, s in picked]
    return "Here's what your notes say:\n" + "\n".join(lines), order


def _post(url, payload, headers, timeout):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def llm(question, hits, settings, history=None):
    ctx = "\n\n".join(f"[{i + 1}] {h['title']} ({h['source']}, {h['area']}):\n{h['body']}" for i, h in enumerate(hits))
    msgs = [{"role": "system", "content": system_prompt(settings)}]
    for m in (history or [])[-6:]:
        msgs.append({"role": m["role"], "content": m["content"]})
    msgs.append({"role": "user", "content": f"Notes:\n{ctx}\n\nQuestion: {question}"})
    b = settings.get("backend")
    if b == "ollama":
        url = settings.get("ollama_url", "http://127.0.0.1:11434").rstrip("/") + "/api/chat"
        r = _post(url, {"model": settings.get("ollama_model", "llama3.2"), "messages": msgs, "stream": False}, {}, 120)
        return r["message"]["content"]
    if b == "openrouter":
        key = settings.get("openrouter_key", "")
        if not key:
            raise RuntimeError("No OpenRouter key set in Settings")
        r = _post("https://openrouter.ai/api/v1/chat/completions",
                  {"model": settings.get("openrouter_model", "deepseek/deepseek-chat"), "messages": msgs},
                  {"Authorization": "Bearer " + key, "X-Title": "Second Brain"}, 120)
        return r["choices"][0]["message"]["content"]
    raise RuntimeError("offline")


def _cites(hits):
    return [{"n": i + 1, "id": h["id"], "title": h["title"], "source": h["source"], "area": h["area"],
             "path": h["path"], "snippet": h["body"][:280]} for i, h in enumerate(hits)]


TASK_Q = re.compile(r"\b(do next|to do|todo|to-do|tasks?|open jobs)\b", re.I)
GENERIC = {"next", "todo", "task", "tasks", "should", "need", "list", "open", "jobs", "today", "now", "doing"}


def task_answer(store, question, area=None):
    """'What should I do next?' -> open tasks from the briefing, optionally filtered by topic words."""
    from . import briefing
    _, words = fts_query(question)
    topic = [w for w in words if w not in GENERIC]
    items = briefing.build(store)["tasks"]
    if area:
        items = [t for t in items if t["area"] == area]
    if topic:
        items = [t for t in items if any(re.search(r"\b" + re.escape(w[:5]), (t["text"] + " " + t["title"] + " " + t.get("section", "")).lower()) for w in topic)]
    if not items:
        return None
    order, lines = [], []
    for t in items[:8]:
        if t["id"] not in order:
            order.append(t["id"])
        lines.append(f"- {t['text']} [{order.index(t['id']) + 1}]")
    cites = []
    for n, did in enumerate(order):
        d = store.get(did)
        cites.append({"n": n + 1, "id": did, "title": d["title"], "source": d["source"], "area": d["area"], "path": d["path"], "snippet": d["text"][:280]})
    return {"question": question, "backend": "offline", "answer": "Your open tasks:\n" + "\n".join(lines), "citations": cites}


def answer(store, question, settings=None, history=None, area=None):
    settings = settings or {"backend": "offline"}
    if TASK_Q.search(question) and settings.get("backend") not in ("ollama", "openrouter"):
        r = task_answer(store, question, area)
        if r:
            return r
    hits = store.search(question, limit=10, area=area)
    out = {"question": question, "citations": [], "backend": "offline"}
    if not hits:
        out["answer"] = extractive(question, [])[0]
        return out
    if settings.get("backend") in ("ollama", "openrouter"):
        try:
            top = hits[:6]
            out["answer"] = llm(question, top, settings, history)
            out["backend"] = settings["backend"]
            out["citations"] = _cites(top)
            return out
        except Exception as e:
            out["note"] = f"{settings['backend']} unavailable ({type(e).__name__}); used offline mode."
    text, used = extractive(question, hits, store=store)
    out["answer"] = text
    out["citations"] = _cites([hits[i] for i in used])
    return out

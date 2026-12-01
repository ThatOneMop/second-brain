"""SQLite + FTS5 index of documents split into searchable chunks."""
import hashlib, json, os, re, sqlite3, threading
from . import areas

SCHEMA = """
CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY, hash TEXT UNIQUE, title TEXT, source TEXT, area TEXT,
  path TEXT, created TEXT, text TEXT, added TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(title, body, doc_id UNINDEXED, tokenize='porter unicode61');
"""
STOP = set("a an and are as at be by can did do does for from has have how i in is it its me my of on or our so that the "
           "this to was what whats when where which who why will with you your about any there their them they get got".split())


def chunk(text, size=900, overlap=150):
    """Split on blank lines into ~size-char chunks; hard-split very long paragraphs."""
    pieces = []
    for p in re.split(r"\n\s*\n", text or ""):
        p = p.strip()
        while len(p) > size:
            cut = p.rfind("\n", 0, size)
            cut = cut if cut > size // 2 else size
            pieces.append(p[:cut]); p = p[max(cut - overlap, 1):].strip() if cut == size else p[cut:].strip()
        if p:
            pieces.append(p)
    out, cur = [], ""
    for p in pieces:
        if cur and len(cur) + len(p) + 2 > size:
            out.append(cur); cur = p
        else:
            cur = (cur + "\n\n" + p) if cur else p
    if cur:
        out.append(cur)
    return out or [""]


EXPAND = {"decide": ["decision", "rule"], "decided": ["decision", "rule"], "decisions": ["decided", "rule"],
          "next": ["todo"], "todo": ["next"], "recently": [], "recent": []}


def fts_query(q):
    words = [w for w in re.findall(r"[A-Za-z0-9]+", q.lower()) if w not in STOP and len(w) > 1]
    if not words:
        words = re.findall(r"[A-Za-z0-9]+", q.lower())
    terms = []
    for w in words:
        terms += [w] + EXPAND.get(w, [])
    terms = list(dict.fromkeys(t for t in terms))
    return " OR ".join(f'"{w}"*' if len(w) > 3 else f'"{w}"' for w in terms), [w for w in words if w not in ("recently", "recent")] or words


class Store:
    def __init__(self, path):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.path = path
        self.lock = threading.Lock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)

    def add(self, doc):
        text = doc.get("text") or ""
        h = hashlib.sha256((doc.get("source", "") + "\0" + doc.get("title", "") + "\0" + text).encode()).hexdigest()
        area = doc.get("area") or areas.classify(text, doc.get("title", "") + " " + doc.get("path", ""))
        with self.lock:
            cur = self.db.execute("INSERT OR IGNORE INTO docs(hash,title,source,area,path,created,text) VALUES(?,?,?,?,?,?,?)",
                                  (h, doc.get("title", ""), doc.get("source", ""), area, doc.get("path", ""), doc.get("created", ""), text))
            if not cur.rowcount:
                return False
            did = cur.lastrowid
            self.db.executemany("INSERT INTO chunks(title, body, doc_id) VALUES(?,?,?)",
                                [(doc.get("title", ""), c, did) for c in chunk(text)])
            self.db.commit()
        return True

    def add_many(self, docs):
        n = 0
        for d in docs:
            n += bool(self.add(d))
        return n

    def count(self):
        return self.db.execute("SELECT count(*) FROM docs").fetchone()[0]

    def area_counts(self):
        return {r[0]: r[1] for r in self.db.execute("SELECT area, count(*) FROM docs GROUP BY area ORDER BY 2 DESC")}

    def source_counts(self):
        return {r[0]: r[1] for r in self.db.execute("SELECT source, count(*) FROM docs GROUP BY source ORDER BY 2 DESC")}

    def search(self, q, limit=8, area=None):
        expr, words = fts_query(q)
        if not expr:
            return []
        sql = ("SELECT d.id, d.title, d.source, d.area, d.path, d.created, c.body, bm25(chunks, 4.0, 1.0) AS score "
               "FROM chunks c JOIN docs d ON d.id = c.doc_id WHERE chunks MATCH ? ")
        args = [expr]
        if area:
            sql += "AND d.area = ? "
            args.append(area)
        sql += "ORDER BY score LIMIT ?"
        args.append(max(80, limit * 8))
        with self.lock:
            try:
                rows = [dict(r) for r in self.db.execute(sql, args)]
            except sqlite3.OperationalError:
                return []
        # re-rank: reward chunks covering more distinct query words, one best chunk per doc
        import math
        n = self.total_chunks()
        idf = {w: 1.0 + math.log((n + 1) / (self.df(w) + 1)) for w in set(words)}
        best = {}
        for r in rows:
            low = re.sub(r"https?://\S+", " ", (r["title"] + " " + r["title"] + " " + r["body"]).lower())
            cover = sum(v for w, v in idf.items() if re.search(r"\b" + re.escape(w[:5]), low))
            r["rank"] = r["score"] - 2.0 * cover
            if r["id"] not in best or r["rank"] < best[r["id"]]["rank"]:
                best[r["id"]] = r
        return sorted(best.values(), key=lambda r: r["rank"])[:limit]

    def df(self, word):
        """How many chunks mention a word (for weighting rare words higher)."""
        try:
            with self.lock:
                return self.db.execute("SELECT count(*) FROM chunks WHERE chunks MATCH ?", (f'"{word}"*',)).fetchone()[0]
        except sqlite3.OperationalError:
            return 0

    def total_chunks(self):
        return self.db.execute("SELECT count(*) FROM chunks").fetchone()[0] or 1

    def docs(self, area=None, source=None, limit=200, offset=0):
        sql, args = "SELECT id,title,source,area,path,created,substr(text,1,300) AS preview FROM docs WHERE 1=1 ", []
        if area:
            sql += "AND area=? "; args.append(area)
        if source:
            sql += "AND source=? "; args.append(source)
        sql += "ORDER BY created DESC, id DESC LIMIT ? OFFSET ?"
        args += [limit, offset]
        return [dict(r) for r in self.db.execute(sql, args)]

    def get(self, did):
        r = self.db.execute("SELECT * FROM docs WHERE id=?", (did,)).fetchone()
        return dict(r) if r else None

    def all_docs(self):
        return [dict(r) for r in self.db.execute("SELECT id,title,source,area,path,created,text FROM docs")]

    def set_area(self, did, area):
        with self.lock:
            self.db.execute("UPDATE docs SET area=? WHERE id=?", (area, did)); self.db.commit()

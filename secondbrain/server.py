"""Local web server: JSON API + web UI. Phone on the same Wi-Fi needs the passcode."""
import json, os, socket, tempfile, threading, urllib.parse, webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from . import config, importers, brain, briefing, areas
from .store import Store

import sys
WEB_DIR = os.path.join(getattr(sys, "_MEIPASS", config.APP_DIR), "web")
if not os.path.isdir(WEB_DIR):
    WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")
APP_WEB = os.path.join(getattr(sys, "_MEIPASS", config.APP_DIR), "web-app")
if not os.path.isdir(APP_WEB):
    APP_WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web-app")
TYPES = {".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".json": "application/json",
         ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".mjs": "application/javascript", ".txt": "text/plain"}


class App:
    def __init__(self, db_path=None):
        self.store = Store(db_path or config.DB_PATH)
        self.settings = config.load_settings()
        self.history = []

    def do_import(self, path):
        docs = list(importers.import_path(path))
        added = self.store.add_many(docs)
        return {"found": len(docs), "added": added, "total": self.store.count()}


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def make_handler(app):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _local(self):
            return self.client_address[0] in ("127.0.0.1", "::1", "localhost")

        def _authed(self):
            if self._local():
                return True
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            code = self.headers.get("X-Passcode") or (q.get("pass") or [""])[0]
            return code == app.settings.get("phone_passcode")

        def _json(self, obj, code=200):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b)

        def _body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return self.rfile.read(n) if n else b""

        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
            if not u.path.startswith("/api/"):
                return self._static(u.path)
            if not self._authed():
                return self._json({"error": "passcode needed"}, 401)
            s = app.store
            if u.path == "/api/stats":
                return self._json({"docs": s.count(), "areas": s.area_counts(), "sources": s.source_counts(),
                                   "all_areas": areas.ALL_AREAS, "local": self._local()})
            if u.path == "/api/briefing":
                return self._json(briefing.build(s))
            if u.path == "/api/docs":
                return self._json(s.docs(area=q.get("area"), source=q.get("source"), limit=int(q.get("limit", 100)), offset=int(q.get("offset", 0))))
            if u.path == "/api/doc":
                return self._json(s.get(int(q.get("id", 0))) or {})
            if u.path == "/api/search":
                return self._json(s.search(q.get("q", ""), limit=20, area=q.get("area")))
            if u.path == "/api/settings":
                p = config.public_settings(app.settings)
                if not self._local():
                    p.pop("phone_passcode", None)
                p["lan_url"] = f"http://{lan_ip()}:{self.server.server_address[1]}"
                return self._json(p)
            if u.path == "/api/platforms":
                return self._json(importers.platforms())
            return self._json({"error": "not found"}, 404)

        def do_POST(self):
            u = urllib.parse.urlparse(self.path)
            if not self._authed():
                return self._json({"error": "passcode needed"}, 401)
            if u.path == "/api/upload":
                name = os.path.basename(urllib.parse.unquote(self.headers.get("X-Filename") or "upload.json"))
                data = self._body()
                d = tempfile.mkdtemp()
                p = os.path.join(d, name)
                with open(p, "wb") as f:
                    f.write(data)
                try:
                    r = app.do_import(p)
                finally:
                    os.unlink(p); os.rmdir(d)
                return self._json({"file": name, **r})
            try:
                body = json.loads(self._body() or b"{}")
            except Exception:
                return self._json({"error": "bad json"}, 400)
            if u.path == "/api/ask":
                qn = (body.get("question") or "").strip()
                if not qn:
                    return self._json({"error": "empty question"}, 400)
                r = brain.answer(app.store, qn, app.settings, body.get("history"), body.get("area") or None)
                return self._json(r)
            if u.path == "/api/import":
                if not self._local():
                    return self._json({"error": "folder import only from this computer; use upload on phone"}, 403)
                p = os.path.expanduser(body.get("path", ""))
                if not os.path.exists(p):
                    return self._json({"error": "path not found"}, 404)
                return self._json(app.do_import(p))
            if u.path == "/api/settings":
                if not self._local():
                    return self._json({"error": "change settings on the computer"}, 403)
                for k in config.DEFAULTS:
                    if k in body and (k != "openrouter_key" or body[k]):
                        app.settings[k] = str(body[k]).strip()
                if body.get("clear_openrouter_key"):
                    app.settings["openrouter_key"] = ""
                config.save_settings(app.settings)
                return self._json(config.public_settings(app.settings))
            if u.path == "/api/area":
                app.store.set_area(int(body["id"]), body["area"])
                return self._json({"ok": True})
            return self._json({"error": "not found"}, 404)

        def _static(self, path):
            root = APP_WEB
            if path == "/classic":
                path = "/classic/"
            if path.startswith("/classic/"):
                root, path = WEB_DIR, path[len("/classic"):]
            if path.endswith("/"):
                path += "index.html"
            full = os.path.realpath(os.path.join(root, path.lstrip("/")))
            if not full.startswith(os.path.realpath(root) + os.sep) or not os.path.isfile(full):
                self.send_response(404); self.end_headers(); return
            with open(full, "rb") as f:
                b = f.read()
            self.send_response(200)
            self.send_header("Content-Type", TYPES.get(os.path.splitext(full)[1], "application/octet-stream"))
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)
    return H


def serve(port=8765, open_browser=True, host="0.0.0.0", db_path=None):
    app = App(db_path)
    srv = ThreadingHTTPServer((host, port), make_handler(app))
    url = f"http://127.0.0.1:{port}"
    print("=" * 60)
    print(" Second Brain - Chief of Staff is running")
    print(f" On this computer:  {url}")
    if host == "0.0.0.0":
        print(f" On your phone (same Wi-Fi): http://{lan_ip()}:{port}")
        print(f" Phone passcode: {app.settings['phone_passcode']}")
    print(f" Notes indexed: {app.store.count()}   (close this window to stop)")
    print("=" * 60)
    if open_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass

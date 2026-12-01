import json, os, tempfile, threading, unittest
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from secondbrain import store, brain


class FakeOllama(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeOllama.last = body
        out = json.dumps({"message": {"role": "assistant", "content": "You swim 100 m backstroke [1]."}}).encode()
        self.send_response(200); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)


class LLMTests(unittest.TestCase):
    def setUp(self):
        self.db = store.Store(os.path.join(tempfile.mkdtemp(), "x.db"))
        self.db.add({"title": "Swim", "source": "Notes", "path": "s.md", "created": "", "text": "My swim events are 100 m backstroke races."})

    def test_ollama_backend(self):
        srv = ThreadingHTTPServer(("127.0.0.1", 0), FakeOllama)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            r = brain.answer(self.db, "swim events?", {"backend": "ollama", "ollama_url": f"http://127.0.0.1:{srv.server_address[1]}", "ollama_model": "llama3.2"})
        finally:
            srv.shutdown()
        self.assertEqual(r["backend"], "ollama")
        self.assertIn("[1]", r["answer"])
        self.assertIn("[1] Swim", FakeOllama.last["messages"][-1]["content"])

    def test_openrouter_request_shape_without_network(self):
        seen = {}
        orig = brain._post
        brain._post = lambda url, payload, headers, timeout: seen.update(url=url, payload=payload, headers=headers) or {"choices": [{"message": {"content": "ok [1]"}}]}
        try:
            r = brain.answer(self.db, "swim events?", {"backend": "openrouter", "openrouter_key": "sk-or-v1-fakefakefake", "openrouter_model": "deepseek/deepseek-chat"})
        finally:
            brain._post = orig
        self.assertEqual(r["backend"], "openrouter")
        self.assertEqual(seen["url"], "https://openrouter.ai/api/v1/chat/completions")
        self.assertTrue(seen["headers"]["Authorization"].startswith("Bearer "))

    def test_openrouter_without_key_falls_back(self):
        r = brain.answer(self.db, "swim events?", {"backend": "openrouter", "openrouter_key": ""})
        self.assertEqual(r["backend"], "offline")
        self.assertIn("backstroke", r["answer"])

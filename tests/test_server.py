import json, os, tempfile, threading, unittest, urllib.request, urllib.error
from http.server import ThreadingHTTPServer
from secondbrain import server, config


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = tempfile.mkdtemp()
        config.SETTINGS_PATH = os.path.join(d, "settings.json"); config.DATA_DIR = d
        cls.app = server.App(os.path.join(d, "b.db"))
        cls.app.store.add({"title": "Swim", "source": "Notes", "path": "s.md", "created": "",
                           "text": "My swim events are 100 m and 200 m backstroke races this season."})
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(cls.app))
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def req(self, path, body=None, headers=None):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=body, headers=headers or {})
        with urllib.request.urlopen(r) as resp:
            return resp.read()

    def test_index_and_stats(self):
        self.assertIn(b"Second Brain", self.req("/"))
        self.assertIn(b"js/app.js", self.req("/"))
        self.assertIn(b"importFiles", self.req("/js/app.js"))
        self.assertIn(b"askform", self.req("/classic/"))
        self.assertEqual(json.loads(self.req("/api/stats"))["docs"], 1)

    def test_ask(self):
        r = json.loads(self.req("/api/ask", json.dumps({"question": "What are my swim events?"}).encode(), {"Content-Type": "application/json"}))
        self.assertIn("backstroke", r["answer"])
        self.assertEqual(r["citations"][0]["title"], "Swim")

    def test_settings_hide_key(self):
        self.req("/api/settings", json.dumps({"openrouter_key": "sk-or-v1-testtesttesttest1234"}).encode(), {"Content-Type": "application/json"})
        s = json.loads(self.req("/api/settings"))
        self.assertNotIn("openrouter_key", s)
        self.assertTrue(s["openrouter_key_set"])
        self.assertNotIn(b"testtesttest", self.req("/api/settings"))

    def test_upload(self):
        data = json.dumps([{"name": "Example", "chat_messages": [{"sender": "human", "text": "Example question about enduro racing"}]}]).encode()
        r = json.loads(self.req("/api/upload", data, {"X-Filename": "conversations.json"}))
        self.assertEqual(r["added"], 1)

    def test_path_traversal_blocked(self):
        with self.assertRaises(urllib.error.HTTPError):
            self.req("/../secondbrain/config.py")


if __name__ == "__main__":
    unittest.main()

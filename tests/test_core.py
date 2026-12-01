import json, os, tempfile, unittest, zipfile, datetime as dt
from secondbrain import secrets_filter, areas, importers, store, brain, briefing


class SecretFilterTests(unittest.TestCase):
    def test_skips_secret_files(self):
        for name in [".env", "prod.env", "id_rsa", "box-secrets.json", "key.pem", "credentials.json", "cookies.txt"]:
            self.assertTrue(secrets_filter.is_secret_path(name), name)
        for name in ["notes.md", "TASKS.csv", "conversations.json"]:
            self.assertFalse(secrets_filter.is_secret_path(name), name)

    def test_redacts_keys_and_passwords(self):
        t = "key sk-or-v1-abcdef1234567890abcdef1234567890 and ROOT_PASSWORD=hunter2xyz and card 4111 1111 1111 1111"
        r = secrets_filter.redact(t)
        self.assertNotIn("abcdef1234567890", r)
        self.assertNotIn("hunter2xyz", r)
        self.assertNotIn("4111 1111 1111 1111", r)
        self.assertIn("[REDACTED]", r)

    def test_keeps_normal_text(self):
        self.assertEqual(secrets_filter.redact("Swim 100m backstroke on Saturday"), "Swim 100m backstroke on Saturday")


class AreaTests(unittest.TestCase):
    def test_classify(self):
        self.assertEqual(areas.classify("Rocket Kart Quest passthrough Unity build"), "Game Dev")
        self.assertEqual(areas.classify("KTM 85SX enduro race at the MX track"), "Moto")
        self.assertEqual(areas.classify("backstroke swim meet open water 5 km"), "Swim")
        self.assertEqual(areas.classify("Year 7 maths exam homework"), "School")
        self.assertEqual(areas.classify("hello there"), "Other")


def chatgpt_export():
    return [{
        "title": "Swim plan", "create_time": 1730000000.0,
        "mapping": {
            "a": {"id": "a", "message": None, "parent": None, "children": ["b"]},
            "b": {"id": "b", "parent": "a", "children": ["c"], "message": {"author": {"role": "user"}, "create_time": 1730000001,
                  "content": {"content_type": "text", "parts": ["What are my swim events?"]}}},
            "c": {"id": "c", "parent": "b", "children": [], "message": {"author": {"role": "assistant"}, "create_time": 1730000002,
                  "content": {"content_type": "text", "parts": ["You swim 100m backstroke and 5 km open water."]}}},
        }, "current_node": "c"}]


class ImporterTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()

    def test_chatgpt_json_and_zip(self):
        p = os.path.join(self.tmp, "conversations.json")
        json.dump(chatgpt_export(), open(p, "w"))
        docs = list(importers.import_path(p))
        self.assertEqual(len(docs), 1)
        self.assertEqual(docs[0]["source"], "ChatGPT")
        self.assertIn("Me: What are my swim events?", docs[0]["text"])
        self.assertIn("ChatGPT: You swim 100m backstroke", docs[0]["text"])
        z = os.path.join(self.tmp, "export.zip")
        with zipfile.ZipFile(z, "w") as zf:
            zf.write(p, "conversations.json")
        self.assertEqual(len(list(importers.import_path(z))), 1)

    def test_folder_skips_secrets(self):
        os.makedirs(os.path.join(self.tmp, "notes"))
        open(os.path.join(self.tmp, "notes", "a.md"), "w").write("# Rocket Kart\n- [ ] Make passthrough work")
        open(os.path.join(self.tmp, "notes", ".env"), "w").write("OPENROUTER_API_KEY=sk-or-v1-zzzzzzzzzzzzzzzzzzzzzzzz")
        docs = list(importers.import_path(os.path.join(self.tmp, "notes")))
        self.assertEqual([d["title"] for d in docs], ["Rocket Kart"])

    def test_agent_session_json(self):
        p = os.path.join(self.tmp, "moto.json")
        json.dump({"source": {"agent": "Moto"}, "messages": [{"role": "user", "text": "Book the enduro"}, {"role": "assistant", "text": "Done planning"}]}, open(p, "w"))
        docs = list(importers.import_path(p))
        self.assertEqual(docs[0]["source"], "Agent: Moto")
        self.assertIn("Me: Book the enduro", docs[0]["text"])


class StoreBrainTests(unittest.TestCase):
    def setUp(self):
        self.db = store.Store(os.path.join(tempfile.mkdtemp(), "brain.db"))
        self.db.add({"title": "Swim", "source": "Notes", "path": "swim.md", "created": "2026-11-01",
                     "text": "My swim events are 100m backstroke and 5 km open water. Nationals are the goal."})
        self.db.add({"title": "Rocket Kart", "source": "Notes", "path": "b.md", "created": "2026-11-28",
                     "text": "Rocket Kart status: core rules built, 375 tests pass. Not yet in Unity or on a headset."})

    def test_search_and_area(self):
        hits = self.db.search("swim events")
        self.assertEqual(hits[0]["title"], "Swim")
        self.assertEqual(hits[0]["area"], "Swim")
        self.assertEqual(self.db.area_counts()["Swim"], 1)

    def test_dedupe(self):
        self.db.add({"title": "Swim", "source": "Notes", "path": "swim.md", "created": "2026-11-01",
                     "text": "My swim events are 100m backstroke and 5 km open water. Nationals are the goal."})
        self.assertEqual(self.db.count(), 2)

    def test_offline_answer_cites(self):
        ans = brain.answer(self.db, "What's the status of Rocket Kart?", {"backend": "offline"})
        self.assertIn("375 tests", ans["answer"])
        self.assertEqual(ans["citations"][0]["title"], "Rocket Kart")
        self.assertEqual(ans["backend"], "offline")

    def test_no_match(self):
        ans = brain.answer(self.db, "zebra quantum", {"backend": "offline"})
        self.assertEqual(ans["citations"], [])

    def test_llm_failure_falls_back(self):
        ans = brain.answer(self.db, "swim events", {"backend": "ollama", "ollama_url": "http://127.0.0.1:9"})
        self.assertEqual(ans["backend"], "offline")
        self.assertIn("note", ans)


class BriefingTests(unittest.TestCase):
    def test_briefing(self):
        db = store.Store(os.path.join(tempfile.mkdtemp(), "b.db"))
        db.add({"title": "Plan", "source": "Notes", "path": "p.md", "created": "2026-12-01",
                "text": "- [ ] Export ChatGPT data\n- [x] Done thing\nTODO: ask a parent about the game account\nDecision: keep the cheap model.\nClub race 1 is on 9 January 2027."})
        b = briefing.build(db, today=dt.date(2026, 12, 2))
        tasks = [t["text"] for t in b["tasks"]]
        self.assertIn("Export ChatGPT data", tasks)
        self.assertNotIn("Done thing", tasks)
        self.assertTrue(any("game account" in t for t in tasks))
        self.assertTrue(any("cheap model" in d["text"] for d in b["decisions"]))
        self.assertTrue(any(e["date"] == "2027-01-09" for e in b["upcoming"]))


if __name__ == "__main__":
    unittest.main()


class TaskQuestionTests(unittest.TestCase):
    def test_what_next_lists_open_tasks(self):
        db = store.Store(os.path.join(tempfile.mkdtemp(), "t.db"))
        db.add({"title": "Plan", "source": "Notes", "path": "p.md", "created": "", "text": "- [ ] Add a second track\n- [x] Old thing\nTODO: finish poster"})
        r = brain.answer(db, "What should I do next?", {"backend": "offline"})
        self.assertIn("Add a second track", r["answer"])
        self.assertIn("finish poster", r["answer"])
        self.assertNotIn("Old thing", r["answer"])
        self.assertEqual(r["citations"][0]["title"], "Plan")

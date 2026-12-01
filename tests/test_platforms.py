import os, unittest
from secondbrain import importers

FX = os.path.join(os.path.dirname(__file__), "fixtures")


def load(name):
    return list(importers.import_path(os.path.join(FX, name)))


class PlatformTests(unittest.TestCase):
    def test_claude(self):
        d = load("claude-conversations.json")
        self.assertEqual(d[0]["source"], "Claude")
        self.assertIn("Me: Example: is a Husqvarna", d[0]["text"])
        self.assertIn("Claude: Example: they share an engine", d[0]["text"])
        self.assertEqual(d[0]["created"], "2026-10-01")

    def test_gemini_json(self):
        d = load("gemini-MyActivity.json")
        self.assertEqual(d[0]["source"], "Gemini")
        self.assertIn("Me: Example: plan a 5 km open water taper", d[0]["text"])
        self.assertIn("Gemini: Example: cut volume", d[0]["text"])

    def test_gemini_html(self):
        d = load("gemini-MyActivity.html")
        self.assertEqual(d[0]["source"], "Gemini")
        self.assertIn("swim taper week", d[0]["text"])

    def test_grok(self):
        d = load("grok-export.json")
        self.assertEqual(d[0]["source"], "Grok")
        self.assertIn("Me: Example: best mech", d[0]["text"])
        self.assertIn("Grok: Example: try a balanced", d[0]["text"])

    def test_copilot_csv(self):
        d = load("copilot-activity.csv")
        self.assertEqual(d[0]["source"], "Copilot")
        self.assertIn("Me: Example: explain Year 7", d[0]["text"])

    def test_perplexity_md(self):
        d = load("perplexity-thread.md")
        self.assertEqual(d[0]["source"], "Perplexity")

    def test_meta_ai(self):
        d = load("meta_ai_chats.json")
        self.assertEqual(d[0]["source"], "Meta AI")
        self.assertIn("coeliac", d[0]["text"])

    def test_folder_imports_all(self):
        srcs = {d["source"] for d in importers.import_path(FX)}
        for s in ["Claude", "Gemini", "Grok", "Copilot", "Perplexity", "Meta AI"]:
            self.assertIn(s, srcs)


if __name__ == "__main__":
    unittest.main()


class CopilotPromptResponseTests(unittest.TestCase):
    def test_prompt_response_columns(self):
        d = load("copilot-prompts-example.csv")
        self.assertIn("Me: Example: what is a KTM 85", d[0]["text"])
        self.assertIn("Copilot: Example: a junior", d[0]["text"])


class XArchiveTests(unittest.TestCase):
    def test_grok_chat_item_js(self):
        d = load("grok-chat-item.js")
        self.assertEqual(d[0]["source"], "Grok")
        self.assertIn("Me: Example: who won", d[0]["text"])
        self.assertIn("Grok: Example: Luke Clout", d[0]["text"])

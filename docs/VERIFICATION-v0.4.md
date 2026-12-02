# v0.4 verification (2 Dec 2026, AEDT)

All checks use made-up example data. Headless Chrome (Playwright) at desktop 1366x900 and phone 390x844 (iPhone UA, touch).

| Check | Result |
|---|---|
| Node unit tests (`npm test`) | 40/40 |
| Python tests | 32/32 |
| Smart search eval (16 example questions, `node tools/eval-search.mjs`) | keywords 12/16 → smart 14/16 answered; top-3 14/16 both |
| Tokenizer vs reference model2vec | exact token match; embedding cosine > 0.995 |
| Speed (5,000 notes) | index ~0.3 s, search ~12 ms |
| Streaming import (62 MB conversations.json, 15,000 chats) | ~1.3 s in Node |
| End-to-end, local site (desktop + phone, with axe) | 184/184 |
| End-to-end, Linux desktop app (x64) | 158/158 |
| v0.3 → v0.4 upgrade (same browser profile) | 8/8: notes, tags, settings, Pro licence kept; update banner; smart search + to-dos on old data |
| End-to-end, live site https://thatonemop.github.io/second-brain/ (desktop + phone, with axe) | 184/184 |
| Release v0.4.0 assets downloaded from GitHub | checksums OK; Linux x64 app 57/57 e2e checks (desktop size) |

## Verified vs not verified
- Verified here: everything in the table; the Linux x64 desktop app (start, second launch, quit button, 127.0.0.1-only, host check).
- Built but **not run** here (no Windows/Mac on the build machine): Windows x64/ARM64 `.exe`, macOS Apple-silicon/Intel `.app` (ad-hoc signed, not notarised), Linux ARM64.
- Importers are tested with example files shaped like current ChatGPT, Claude, Gemini Takeout and Grok exports, not with fresh real exports from every app.
- Smart search uses a small static model (potion-base-8M); it is good at near-synonyms, weaker than big AI models on complex questions.
- Reminders are shown while the app is open (no background push).

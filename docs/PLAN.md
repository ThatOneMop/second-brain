# MVP build plan (2 Dec 2026, 05:55 -> 07:40 AEDT)

## Architecture
- `secondbrain/` Python 3 standard library only (no pip installs -> double-click works anywhere with Python).
  - `store.py` SQLite + FTS5: `docs(id, source, title, area, path, created, text)` + `chunks_fts`.
  - `secrets_filter.py` skip secret-looking files; redact key/password patterns.
  - `importers.py` ChatGPT export (json/zip), folder (md/txt/json/csv), agent session JSON (`messages[]`).
  - `areas.py` keyword classifier -> Game Dev, Moto, Swim, School, Fitness, Mech Arena, Side Hustles, Planner, AI Setup, News, Other.
  - `brain.py` retrieve top chunks -> answer. Backends: `offline` (extractive summary), `ollama`, `openrouter`. Always returns citations.
  - `briefing.py` open tasks (checkboxes, TODO, TASKS.csv rows not done), upcoming dates, decisions.
  - `server.py` `http.server` JSON API + static web UI, binds 0.0.0.0 for phone on same Wi-Fi.
  - `cli.py` `import`, `ask`, `serve`, `briefing`.
- `web/` single-page UI (Ask, Briefing, Library/Areas, Import, Settings) + PWA manifest/service worker.
- Settings (LLM choice, OpenRouter key) in `data/settings.json` next to the index, git-ignored.

## Tasks (TDD where sensible)
1. Tests for secret filter, ChatGPT parser, area classifier, store search, offline answer, briefing.
2. Implement modules until tests pass.
3. Server + UI; smoke test with curl and headless Chrome screenshots.
4. Seed private index from the owner's local exports (handover packs, ChatGPT captures, project docs). Read-only.
5. Package: release zip (demo data only), private zip (owner's index, never published), standalone Linux binary if PyInstaller is quick.
6. Ask real questions, record answers in `docs/VERIFICATION.md`.

## Done when
Tests pass, app runs from the zip on a clean folder, real questions return cited answers offline.

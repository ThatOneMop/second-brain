# Second Brain v0.2 — installable web app (design)

Owner request (7:18am AEDT 2 Dec): "Keep going… make a working app/website" usable on computer AND phone without fiddly setup.
Approval gates are stood in for by the build agent (owner asked for full autonomy). Nothing is published without the owner's OK.

## Approaches considered
1. **Static PWA, everything in the browser (chosen).** HTML/JS only, data in IndexedDB, imports (incl. zip) parsed client-side, BM25 search in JS.
   Host anywhere static (GitHub Pages) -> open the link on phone or computer, "Add to Home Screen", works offline. No Python, no server, no install.
   Trade-off: each device has its own copy of the data (move it with Backup/Restore); big exports are limited by browser memory.
2. Python local server only (v0.1). Needs Python + computer on + same Wi-Fi for phone. Kept as an option; it now also serves the PWA.
3. Electron/Tauri desktop app. Big downloads, code signing, no phone. Rejected (YAGNI).

## Architecture (web-app/, ES modules, no build step, no third-party code)
- `js/zip.js` read zips (stored + deflate via DecompressionStream), write zips (stored) for exports.
- `js/secrets.js` skip secret-looking files, redact keys/passwords/card numbers (Luhn).
- `js/areas.js` keyword areas (+ user keywords) and PARA bucket guess.
- `js/importers.js` plugin registry: ChatGPT, Claude, Gemini (Takeout JSON/HTML), Grok (grok.com), Grok on X (.js), Copilot (CSV), Perplexity (MD), Meta AI, Grok Bot agent logs, Second Brain backup, generic JSON/MD/TXT/HTML/CSV.
- `js/search.js` chunking + BM25 (title boost, stemming, synonyms), tag/area filters.
- `js/brain.js` answers: intents (status / next / decide / when / who-is), entity "who is X" definitional sentences, task answers, area summaries; optional LLM (OpenRouter key or Ollama) with numbered sources; LLM failure -> offline.
- `js/briefing.js` open tasks, upcoming dates, decisions.
- `js/db.js` IndexedDB store (docs, settings) with an in-memory twin for tests.
- `js/app.js` UI: Ask, Briefing, Library (PARA + areas + tags + search), Import (per-platform how-to), Settings (AI, backup/restore, Markdown export, wipe).
- `sw.js` + `manifest.webmanifest` offline + installable.

## Data flow
File -> importers (detect platform) -> redact -> docs {id,title,source,area,para,tags,created,text} -> IndexedDB -> in-memory BM25 index -> brain/briefing -> UI.

## Error handling
Unknown file -> generic importer or "skipped" with reason; zip64/encrypted zips -> clear message; LLM error -> offline answer + note.

## Testing
node:test unit tests for every logic module (shared fixtures with Python tests); Playwright (system Chrome) end-to-end at desktop 1366x900 and phone 390x844: import fixtures via file input, ask, briefing, library, backup; screenshots opened and checked. Real-data queries against the owner's private backup (private, never in public zip).

## Privacy
Public zip = app + example data. Personal data -> private backup JSON for Restore. OpenRouter key stays in that browser's IndexedDB only and is excluded from backups by default.

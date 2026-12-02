# Second Brain / Chief of Staff — Roadmap

Goal: one "chief of staff" that knows everything from my AI agents, ChatGPT and other platforms, that I can ask anything, on my computer and phone.

## Phase 0 — Research + plan (done 2 Dec, ~10 min)
See RESEARCH.md and PLAN.md.

## Phase 1 — MVP today (2 Dec, 2-hour build)  ✅ target
- Local app (Python, no installs needed beyond Python 3.10+), opens in the browser.
- Importers: ChatGPT export (`conversations.json` or the whole export zip), folders of Markdown/text/JSON/CSV,
  agent transcript/handover exports (Grok Bot / OpenBot transition packs).
- Secret filter: skips `.env`, key files, and redacts things that look like API keys/passwords.
- SQLite full-text index, auto-sorted into Areas (PARA).
- Chief of Staff chat with citations. Brains: Offline (free, no AI), Ollama (free, local), OpenRouter (key in Settings).
- Daily Briefing: open tasks, upcoming dates, recent decisions.
- Phone: same Wi-Fi -> open the address shown at start; installable as a PWA ("Add to Home Screen").
- Start scripts for Windows / Mac / Linux, release zip + private data zip.

### MVP status (2 Dec 2026, 6:06am AEDT)
- Done: all items above; 32 automated tests pass; standalone Linux program built; Windows/Mac start scripts written (not run on a real Windows/Mac yet).
- Importers verified against documented formats: ChatGPT, Claude, Grok Bot agent logs, notes. Unverified (built from docs/published examples, tested with example fixtures only): Gemini, Grok, Grok on X, Copilot, Perplexity, Meta AI.
- Not done yet: semantic/embedding search, Ollama/OpenRouter tested only with fake servers (no real model call), no real ChatGPT export imported yet (the owner needs to request one).

### v0.2 status (2 Dec 2026, ~7:45am AEDT) — installable web app
- Done: installable PWA (`web-app/`) that runs fully in the browser — client-side importers for all platforms + catch-all (JSON/MD/TXT/HTML/CSV/zip), BM25 search, who-is / tasks / coming-up / summary / decisions answers with citations, Today briefing, PARA library with tags and editing, backup/restore (key never included), Markdown export, offline via service worker, optional Ollama/OpenRouter with offline fallback. Hosted on GitHub Pages; the Python server and the Linux program serve the same app.
- Tests: 14 Node unit tests, 32 Python tests, 66 headless-Chrome end-to-end checks (desktop 1366x900 + phone 390x844).
- Still unverified: real exports from Gemini/Grok/X/Copilot/Perplexity/Meta AI; real Ollama/OpenRouter calls; iOS Safari install (tested in desktop Chrome with phone emulation only).

### v0.3 status (2 Dec 2026) — product polish + Pro
- Done: home page with pricing/FAQ, privacy + terms pages; app moved to `/app/` (old installs migrate automatically); 3-step onboarding; dark/light/auto themes; accessibility pass (axe: no serious/critical issues; skip link, focus trap, live regions); drag-and-drop anywhere with a progress bar; typo-tolerant search, related notes, key-point summaries; weekly review; encrypted backups; signed licence keys (ECDSA P-256) checked on-device; Free (1,000 notes) vs Pro gating; update banner.
- Pro checkout is plug-in ready but **not live**: shows "Coming soon" until an adult adds a payment link (PARENT-SETUP.md).

### v0.4 status (2 Dec 2026) — smarter brain + chief of staff
- Done: on-device smart search (potion-base-8M, 7.6 MB, cached offline, falls back to keyword search); hardened ChatGPT (branches, tools, images), Claude (+projects), Gemini Takeout (HTML/JSON), Grok importers with streaming for big files and clear error messages; re-importing a newer export updates notes in place; to-dos with due dates, reminders, status board, "what changed since last time", weekly digest + .ics (Pro); desktop apps for Windows, Mac and Linux.
- Next ideas: code-sign the desktop apps (needs a paid certificate — adult decision), a bigger optional model for better smart search, sync between devices.

## Phase 2 — Better brain (week 1)
- Local embeddings (e.g. Ollama `nomic-embed-text`) blended with keyword search (hybrid search).
- "Related notes" panel (Reor idea), pin/edit notes, quick-capture box ("remember that ...").
- Conversation memory: chats with the Chief of Staff saved as notes too.

## Phase 3 — More connectors (weeks 2-3)
- Gmail/Outlook (read-only, via official export or OAuth), Google Calendar (.ics), Google Drive/Docs export,
  Grok/X export, Claude export, Discord/Notion/Obsidian vault folders, school timetable.
- Watched folders: drop a file in `inbox/` and it's imported automatically.

## Phase 4 — Sync + phone app (weeks 3-5)
- Home-server mode (always-on PC or a small VPS — needs a parent's OK and money) so the phone works away from home.
- Encrypted backup/sync of the index; optional passcode on the web app.
- Proper phone app wrapper (Capacitor/PWA) once the web app is stable.

## Phase 5 — Proactive chief of staff (later)
- Morning briefing pushed to phone, reminders before events (swim meets, exams, races).
- Agents can write back into the second brain (shared memory for all bots).
- Weekly review (PARA "just-in-time" tidy-up: archive finished projects).

## Non-goals / rules
- No spending, no accounts, no publishing without the owner (and a parent where needed) approving.
- Secrets never stored in notes, never committed.

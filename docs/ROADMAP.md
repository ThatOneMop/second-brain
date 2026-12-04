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

### v0.5 status (3 Dec 2026) — email sorter + assistant
- Done: 📬 Mail — import `.mbox`, `.eml` and Gmail Takeout; threads; on-device sorting into ⚡ Needs you / School / Sport / Moto / Personal / Receipts / Newsletters / Promotions / Spam-ish with a reason for each; your own rules (sender or whole domain) with Undo; summaries, to-dos into the to-do list, reply drafts you copy (never sends). Pro: AI sorting / summaries / drafts with your own AI, Gmail connect (your own client ID, read-only), IMAP via the desktop app.
- Done: 🤖 Assistant — "plan my day", "remind me to…", "done: …", "note: …", "which emails need a reply?", "summarise this week", "find …", with Undo and cited sources; quick capture (＋ / N); today's plan card.
- Next ideas: Outlook/Microsoft 365 connect, calendar import (.ics) into the plan, unsubscribe helper, smarter reply drafts offline, a real-account test of Gmail/IMAP.

### v0.5 — 🪞 My Clone (3 Dec 2026)
- Done: an on-device clone profile built only from your own writing (your chat turns, your notes, emails you sent);
  style, greetings/sign-offs, phrases, interests, opinions; editable; answers as you with sources; copy-only drafts in your
  voice (also in Mail); "would I say this?" score; export/delete; consent required (self only, no impersonation, no voice
  or face cloning). Optional own-key AI clone answers.
- Billing: separate **yearly** licence (signed SB1 key with an expiry date, checked offline), 14-day free preview per
  device, renewal reminder 30 days before the end. Checkout "Coming soon".

### v0.9 status (4 Dec 2026) — chat-first overhaul
- Done: Assistant is a centred chat home with a greeting, quick-action chips and a big rounded composer (attach/import, area picker, round send button).
- Done: sidebar with New chat, search of past conversations grouped Today / Yesterday / Previous 7 days / Older (stored locally); collapsible on desktop, a drawer on phones.
- Done: markdown answers with a streaming-style reveal; copy, edit and regenerate on messages.
- Done: in-chat to-do card (tick off, snooze) and mail sorter card; sending still goes through the review screen.
- Done: v0.8 nits — bigger labelled snooze control, Start here not repeated in the to-do list, day/month/year date entry.
- Design: docs/superpowers/specs/2026-12-04-v0.9-design.md.

### v0.8 status (4 Dec 2026) — search, jump and snooze
- Done: command palette (Ctrl/Cmd+K, header Search button): actions, go-to tabs, themes, to-dos, notes and emails in one search, keyboard navigation.
- Done: snooze a to-do until tomorrow, next Monday or a chosen date (original due date kept; returns by itself; Undo). Snoozed group in the to-do list.
- Done: Today plan card is now **Start here** — the single next thing with Done and Snooze, plus the next two.
- Done: phone — floating + removed (it covered content); Search and Quick capture are in the top header. Quick capture previews the due date it understood. Keyboard shortcuts dialog (`?`).
- Design: docs/superpowers/specs/2026-12-04-v0.8-design.md. Verification: docs/VERIFICATION-v0.8.md.

### v0.7 status (3 Dec 2026) — layout, buttons, themes
- Done: design system layer (`web-app/ds.css`) on top of the token themes (`web-app/themes.css`): primary / secondary / quiet / danger buttons, sizes, hover / press / focus states, animated custom checkboxes, gold PRO badge, one radius + spacing scale.
- Done: Today dashboard — greeting header with a progress ring, five stat tiles (overdue, due today, next 7 days, emails that need you, notes), plan, grouped to-dos as cards, a dated timeline, decisions and an areas list; two-column grid on wide screens, single column on phones. Pages get headers; library, board and settings are cards and a grid; designed empty states.
- Done: 11 themes — new Aurora, Ocean, Neon and Mono; Midnight, Forest, Sunset, Paper, High contrast and Dark/Light retuned with real palettes and backdrops. The picker renders live mini-previews with each theme's own colours. `tests-js/themes.test.mjs` checks every text/surface pair for WCAG AA.
- Critic rounds and scores are in docs/VERIFICATION-v0.7.md.

### v0.6 status (3 Dec 2026) — new look + sending
- Done: redesign — Lucide line icons (ISC, bundled, offline) instead of emoji on buttons/tabs/headings; sidebar on wide screens, bottom bar on phones; calmer cards, focus rings, empty states.
- Done: 8 themes (Auto, Light, Dark, Midnight, Forest, Sunset, Paper, High contrast) — free, saved per device, picker in Settings + a Theme menu; each passes axe colour-contrast checks. Pro accents layer on top.
- Done: sending — a review screen (who it goes to, how, when) for replies, new emails and texts. Free: mailto: / sms: hand-off. Pro: Gmail API (own client ID, gmail.send asked at send time), SMTP and Twilio via the desktop app (own accounts; secrets in memory only). Undo window (5–30 s), sent log, threads show "Replied via …". My Clone and the assistant can only open the review screen.
- Tested with fakes only (mocked Google + Gmail API, local fake SMTP and Twilio servers). No real email or text has been sent.
- Next: scheduled send ("send at 8am"), contact suggestions from your mail, Outlook/Microsoft Graph send.

### Future — 🧍 My Clone 3D avatar (not built)
A 3D version of **you** that your clone speaks through.
- **Self-only, with consent:** you make an avatar of yourself only — never of other people. No cloning of real voices:
  it speaks with a generic text-to-speech voice you choose.
- **Ways to make the avatar (candidates):**
  1. A ready-made / customisable avatar in the open **VRM** format (e.g. made in VRoid Studio), loaded from a file.
  2. A **Blender**-made avatar exported as glTF/GLB.
  3. **From your own selfies/photos:** an on-device head/face mesh fit (e.g. MediaPipe Face Landmarker → a template
     head) or a photo-to-3D / Gaussian-splat reconstruction — heavier; check model licences and keep photos on device.
- **Rendering + speech:** three.js (with three-vrm) in the browser/desktop app; lip-sync from TTS visemes or simple
  audio-amplitude mouth movement; idle animations; works offline where possible.
- **Safety:** a visible "AI avatar" label, no exporting deep-fake video, consent check before importing photos,
  delete the avatar and its photos in one tap.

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

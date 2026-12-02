# v0.5 verification (3 Dec 2026, AEDT)

All public checks use made-up example data. Headless Chrome (Playwright) at desktop 1366x900 and phone 390x844 (iPhone UA, touch). AI (OpenRouter), Google sign-in and the Gmail API are **mocked** in tests — no real AI or Google calls were made.

| Check | Result |
|---|---|
| Node unit tests (`npm test`: mail parsing/sorting, assistant, My Clone, licences, …) | 83/83 |
| Python tests | 32/32 |
| Desktop app Go tests (IMAP against an in-memory IMAP server, guards, no password stored) | 5/5 |
| Smart search eval (16 example questions) | 14/16 (unchanged) |
| End-to-end, local site (desktop + phone, with axe): landing, app, 📬 Mail, 🤖 Assistant, 🪞 My Clone, Pro, yearly clone key | 313/313 |
| End-to-end, Linux desktop app x64 (incl. IMAP card shown) | 275/275 |
| v0.4 → v0.5 upgrade (same browser profile) | 12/12: notes, tags, settings, Pro kept; update banner; Mail + assistant on old data |

## What the e2e covers for v0.5
- **Mail:** example mailbox import, counts and badge, thread pane with "why it's here", summary, to-dos, reply draft → Copy / mailto (never sends), Move-to rules (sender / domain / thread) with Undo, Mark handled, spam warning, AI sort locked on Free; Pro with mocked OpenRouter (AI sort + draft) and mocked Google OAuth + Gmail (token not saved).
- **Assistant:** plan my day, add to-do + Undo, done, which emails need me (source opens the thread), week summary, who-is, quick capture (N key).
- **My Clone:** consent required (self-only, no impersonation, no voice/face cloning); profile built only from own writing (AI replies and other people's emails excluded); 14-day preview; answers in first person with sources; drafts copy-only; "would I say this?"; edit; export file; "In my voice" in Mail; preview-ended lock keeps the profile; yearly key (signed, expiry) unlocks with a renewal reminder; delete.
- **Site:** pricing shows Pro and My Clone (yearly) as "Coming soon", no payment links; a one-line brand swap in `config.js` renames site and app; checkout links appear only when configured.

## Verified vs not verified
- **Not tested with real accounts:** Gmail connect (needs a real Google OAuth client ID) and IMAP against a real mail provider. Only mocked/in-memory servers were used.
- **Not run:** Windows and macOS desktop builds (built and ad-hoc signed only), Linux ARM64.
- My Clone's free preview is per device and honour-system (a static site can't enforce it). Clone answers offline quote your own writing; it does not invent new opinions. AI clone answers were only tested with a mocked AI.
- Phrase learning can pick up text you pasted repeatedly; you can edit "always/never say", rebuild or delete the clone.
- Checkout for Pro and My Clone is not live ("Coming soon"); no money can be taken.

# Verification — v0.9 (chat-first overhaul)

Built on live v0.8.0. Design: docs/superpowers/specs/2026-12-04-v0.9-design.md.

## Automated tests (final tree, local)
| Suite | Result |
|---|---|
| JS unit (new: `chats.test.mjs` 4, `markdown.test.mjs` 6, `chatcards.test.mjs` 3, snooze date parsing) | 142/142 |
| Python | 32/32 |
| Go (desktop) | pass |
| Browser e2e, local static site, desktop + phone (new `v09()` suite: greeting, chips, composer, to-do and mail cards, Enter / Shift+Enter, history list and search, New chat, restore after reload, regenerate, edit, collapse, drawer, snooze size, Start here dedupe, day/month/year date) | 587/587 |
| axe sweep, 154 pages (11 themes x 7 tabs x 2 viewports) | 0 issues |

## Design review (honest note)
The review is a **blind rubric pass by the same assistant that built the UI**, not an independent critic: no outside vision model was used (OpenRouter credit is 0 and it is not called).

## Known limitations
- Saved conversations live in this browser's storage only (no sync between devices).
- The offline brain is extractive: it quotes and summarises your notes, to-dos and mail; it does not write free-form prose unless an AI provider is configured.
- Real Gmail/SMTP/Twilio untested (mocked). Windows/macOS desktop builds not run.

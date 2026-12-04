# Verification — v0.8 (search, jump and snooze)

Built on live v0.7.1. Design: docs/superpowers/specs/2026-12-04-v0.8-design.md.

## Automated tests (final tree)
| Suite | Result |
|---|---|
| JS unit (new: `snooze.test.mjs` 4 tests, `palette.test.mjs` 5 tests) | 128/128 |
| Python | 32/32 |
| Go (desktop) | pass |
| Browser e2e, local static site, desktop + phone (new `v08()` suite: palette open/search/keyboard/jump/theme, shortcuts, snooze + un-snooze, capture due preview, no floating +, no sideways scroll) | 559/559 |
| axe sweep, 154 pages (11 themes x 7 tabs x 2 viewports) | 0 issues |

## Design review (honest note)
Same caveat as v0.7: the review is a **blind rubric pass by the same assistant that built the UI**, not an independent critic (no outside vision model was used; the capped API key has no credit and keys are off-limits). Screenshots were opened before judging.

Scores (1–10):
| Area | Score | Notes |
|---|---|---|
| Usefulness (search/jump, snooze, Start here) | ~9 | Palette finds to-dos, notes and emails; snooze works with undo |
| Layout / phone | ~9 | Floating + removed; header holds Search and Quick capture |
| Visual polish | ~8.7 | Snooze icon on to-do rows is small; Start here and the to-do list still repeat the top items |

## Known limitations
- A snoozed to-do returns on its snooze date only when the app is opened (no push notification).
- The date picker uses the browser's own format (month/day on some systems).
- Real Gmail/SMTP/Twilio untested (mocked). Windows/macOS desktop builds not run.

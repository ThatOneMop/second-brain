# Verification — v0.7 (layout, buttons, themes)

## Automated tests (final tree)
| Suite | Result |
|---|---|
| JS unit (incl. new `tests-js/themes.test.mjs`: palettes, WCAG AA contrast, distinct themes) | 118/118 |
| Python | 32/32 |
| Go (desktop, with `webapp/` copied in) | pass |
| Browser e2e, local static site, desktop + phone viewports | 499/499 |
| Browser e2e, built Linux desktop app (`--app-only`), desktop + phone | 469/469 |
| axe accessibility sweep, 154 pages (11 themes x screens x viewports) | 0 violations |

The new `v07()` e2e suite checks: empty states, the Today ring/tiles/two-column grid, the ring moving when a to-do is ticked, the timeline, button variants + focus ring, button heights, the custom checkbox, the 12 picker cards and previews, the four new themes (axe, overflow, screenshots) and no sideways scroll on any tab.

## Design review (honest note)
The review was a **blind rubric pass** (`critic-rubric.md`: a written checklist with score anchors, fixed before looking at the screenshots) done by the same assistant that built the UI. It is **not an independent critic**. No outside vision model was used, because the capped API key has no credit left and keys are not used in this project.
Screenshots were opened for every judgement. Final-round scores (1–10):

| Category | Score |
|---|---|
| Layout | ~9.0 |
| Buttons | ~9.0 |
| Themes | ~9.0 |
| Overall | ~8.9–9.0 |

Scores plateaued at about 9. Each round fixed concrete defects: light-theme contrast, the Aurora hero band, phone header ghost text, Mono button borders, the stray glyph on collapsed rows, unbalanced Today columns, phone tiles, and small `.cite` tap targets. Individual per-round numbers were not written down at the time, so none are claimed here.

## Remaining nitpicks
- Long timeline entries on the Today side rail can run 3–4 lines.
- Neon and Mono are deliberately loud, which not everyone will like.
- Not checked on real Safari or on a physical phone.

## Not verified
- Real Gmail, SMTP and Twilio (mocked only). Windows and macOS desktop builds were not run (Linux build only).
- The live-site e2e result is in the release report.

## Screenshots
- Before (v0.6): `screenshots-v0.6-live/`, `v06-work/r4/`
- After: `screenshots-v0.7-local/`, `screenshots-v0.7-desktop-linux/`, `v07-work/r8/`, `v07-work/sheets/`, `v07-work/r4/kit-*.png` (button kit), `site/img/`

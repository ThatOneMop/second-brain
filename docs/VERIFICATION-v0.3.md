# v0.3 verification (2 Dec 2026, AEDT)

## Automated
- `npm test`: 23/23 Node unit tests pass (licence keys, gating, 1,000-note limit, wipe/restore keeps
  licence, encrypted backups, typo-tolerant search, related notes, key points, weekly review,
  performance: 5,000 notes indexed in ~0.13 s, answer in ~10 ms).
- `python3 -m unittest discover -s tests`: 32/32 pass.
- GitHub Actions: test + deploy jobs green.
- Headless Chrome against the **live site** (desktop 1366x900 and phone 390x844):
  **152/152 checks pass**, including axe-core accessibility (no serious/critical issues) on the home
  page, privacy, terms, onboarding, import, ask, today, library, settings; pricing shows
  "Coming soon" with no payment links; checkout-configured state tested with a stand-in URL
  (example.com) via a swapped config in the test only; Pro unlock by key and by activation link;
  encrypted backup + restore; offline mode; light/dark themes.
- v0.2 → v0.3 upgrade (local copy of the v0.2 site, same origin): the old service worker and cache
  are removed on the next visit and the notes carry over to `/app/`.
- Release zip: Linux program starts and serves the v0.3 app.

## Not verified
- Real payments (no payment account exists yet — by design).
- iOS Safari / real Android install (tested with phone emulation in Chrome only).
- Real Ollama / OpenRouter calls (mocked in tests).
- Real exports from Gemini, Grok, X, Copilot, Perplexity, Meta AI (example fixtures only).
- Windows/Mac start scripts on real machines.

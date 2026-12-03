# v0.6 verification (3 Dec 2026, AEDT)

All public checks use made-up example data. Headless Chrome (Playwright) at desktop 1366x900 and phone 390x844 (iPhone UA, touch).
**Nothing real was sent.** Google sign-in and the Gmail API are mocked inside the browser test; SMTP and Twilio are local
fake servers on 127.0.0.1 (the desktop app is pointed at the fake Twilio with `SB_TWILIO_BASE`, which it only accepts on loopback).
`mailto:` and `sms:` hand-offs are recorded instead of followed (headless Chrome shows a blocking "open app?" prompt).

| Check | Result |
|---|---|
| Node unit tests (`npm test`, incl. 9 new send tests: addresses, MIME + header injection, threading ids, phones, sms links, Gmail/desktop requests, undo queue) | 92/92 |
| Python tests | 32/32 |
| Desktop app Go tests (IMAP + new SMTP/Twilio fakes, guards, no secrets echoed) | 9/9 |
| End-to-end, local site (desktop + phone, axe on every theme and the compose screen) | 403/403 |
| End-to-end, Linux desktop app x64 (incl. SMTP + Twilio through local fakes) | 373/373 |
| End-to-end with the owner's private data (kept private, local only) | 415/415 |

## What the e2e covers for v0.6
- **Look:** no emoji on buttons, tabs, headings or chips; every tab has a line icon and label; Lucide licence shipped.
- **Themes:** Light, Dark, Midnight, Forest, Sunset, Paper and High contrast each apply (picker, page colours, `theme-color`) and pass axe
  serious/critical checks on the Mail screen; header Theme menu; remembered after reload; Auto follows the device live.
- **Compose:** bad address caught; review line lists exactly who; free plan hands off to `mailto:` (both recipients + subject) and
  `sms:` (+61 number, iPhone `&body=` vs `?body=`); hand-offs logged as "opened", not "sent"; free plan can't direct-send (and makes no request).
- **Reply:** to the last sender, `Re:` subject, the draft; Gmail review line shows the From account and undo window.
- **Gmail (Pro, mocked):** only `gmail.send` scope, requested at send time; **Undo stops the send** (zero requests after the window);
  one POST to `messages/send` with the token; From/To/Subject and `In-Reply-To` correct; token never saved; thread shows "Replied via Gmail"
  and is marked handled; a 401 gives "sign in again" and keeps the draft.
- **Desktop app:** SMTP send reaches the fake server (envelope + subject + app password used); Twilio text reaches the fake API
  (path, To, From, Body); SMTP password and Twilio token never saved.
- **My Clone:** its drafts have "Review & send", which only opens the review screen (no log entry, nothing sent).

## Verified vs not verified
- **Not tested with real accounts:** Gmail send, SMTP with a real provider, Twilio. Fakes/mocks only, by design.
- **Not run:** Windows and macOS desktop builds (built only), Linux ARM64.
- `sms:` links depend on the device: phones open Messages; most desktop browsers can't.
- Visual review was a self-critic pass on screenshots (see release notes for the scores), not user testing.

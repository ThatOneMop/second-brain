# Second Brain — your Chief of Staff

**Website:** <https://thatonemop.github.io/second-brain/> · **Open the app:** <https://thatonemop.github.io/second-brain/app/> · **Download:** [latest release](https://github.com/ThatOneMop/second-brain/releases/latest)

One app that reads your chats from **ChatGPT, Claude, Gemini, Grok, Copilot, Perplexity, Meta AI and your Grok Bot agents** (plus any notes: Markdown, text, HTML, CSV, JSON, zips), sorts them into areas and **PARA** (Projects · Areas · Resources · Archive), and lets you **ask anything**. Every answer shows the notes it came from.

- 🔒 **Private:** your data stays **on your device** (in the browser's storage). The website is just the app — nothing you import is uploaded anywhere. No account.
- 🆓 **Free:** the built-in "offline brain" needs no AI and no internet. Optional smarter answers with free local AI (Ollama) or OpenRouter (paid credits).
- 🧠 **Smart search (new in v0.4):** a small AI model runs **on your device** (7.6 MB, downloaded once, then offline), so fuzzy questions like *"who helps me with corners?"* find the right note even when the words don't match. No AI key needed.
- 📬 **Email sorter (new in v0.5):** bring in Gmail (Takeout), Apple Mail, Thunderbird or Outlook email (`.mbox`, `.eml`, `.zip`). It's sorted **on your device** into ⚡ Needs you, School, Sport / Swim, Moto, Personal, Receipts, Newsletters, Promotions and Spam-ish — each with *why* — plus a one-line summary, the to-dos people asked of you (straight onto your to-do list) and a reply draft you copy. **It never sends email.**
- 🤖 **Assistant (new in v0.5):** *"plan my day"*, *"remind me to email coach by Friday"*, *"done: air filter"*, *"note: …"*, *"which emails need a reply?"*, *"summarise this week"* — with Undo and sources. Press **N** (or ＋) anywhere for quick capture.
- ✅ **Chief of Staff:** to-dos with due dates pulled from your chats ("by Friday", "next week", "due 12/3"), reminders, a **status board** per area, "what changed since last time", and a weekly digest.
- 💬 **Chat-first home (v0.9):** the Assistant opens as a centred chat with a big rounded message box (Enter sends, Shift+Enter adds a line), quick-action chips, copy / edit / regenerate on messages, and a sidebar with **New chat** and your past conversations grouped by Today, Yesterday and Previous 7 days (saved on this device, searchable). Questions about to-dos or mail show interactive cards right in the chat.
- ⌨️ **Search, jump and snooze (v0.8):** press **Ctrl+K** (⌘K on a Mac) or the Search button to find notes, emails and to-dos, jump to any tab or switch theme. Each to-do can be **snoozed** (tomorrow, next week or a date) and comes back on its own; the Today plan is now a **Start here** card with the one next thing. On phones, Quick capture and Search live in the top bar instead of a floating button. Press **?** for keyboard shortcuts.
- 🎨 **Layout, buttons and themes (v0.7):** a **Today dashboard** (greeting, progress ring for your to-dos, stat tiles, a dated timeline and areas), card-based pages with more breathing room, a proper **button set** (primary, secondary, quiet, danger, sizes, hover/press/focus, animated checkboxes, clearer PRO badges) and **11 themes** — Auto, Dark, Light, **Aurora, Ocean, Neon, Mono**, Midnight, Forest, Sunset, Paper and High contrast. The picker shows a live mini-preview of each. Every theme is unit-tested for WCAG AA contrast. Saved on each device.
- ✉️ **Send replies and texts (v0.6):** from 📬 Mail press **Review & send** (or **New email** / **New text**). The review screen shows exactly who it goes to; nothing goes out until you press **Send**. Free: hand it to your own email app or your phone's messages app. Pro: send directly with your own Gmail, SMTP (desktop app) or Twilio (desktop app) — with an **Undo** window.
- 📱 **Phone + computer:** install it like an app, works offline — or use the **desktop app** for Windows, Mac and Linux.
- ⭐ **Free or Pro:** everything core is free (up to 1,000 notes). **Pro** (A$29 one-off, *coming soon*) adds unlimited notes, the AI brain, a weekly review, encrypted backups, accent colours and direct sending (Gmail, SMTP, Twilio). See [Free vs Pro](#free-vs-pro).

---

## 1. Start it

**Easiest — the website (phone or computer):** open <https://thatonemop.github.io/second-brain/app/> (or the [home page](https://thatonemop.github.io/second-brain/) → **Open the app**).

- **iPhone/iPad (Safari):** Share → **Add to Home Screen**.
- **Android (Chrome):** ⋮ → **Install app** (or **Add to Home screen**).
- **Computer (Chrome/Edge):** click **⬇ Install** in the app, or the install icon in the address bar.

Tap **Try example data** to see it working with made-up notes, or **Import my data**.

**Desktop app (no website needed, nothing to install):** download yours from the [releases page](https://github.com/ThatOneMop/second-brain/releases/latest), unzip it, then:

| Computer | Download | Do this |
|---|---|---|
| Windows 10/11 | `SecondBrain-0.5.0-windows-amd64.zip` (`-arm64` for ARM laptops) | Double-click **`SecondBrain.exe`**. First time: "Windows protected your PC" → **More info → Run anyway** (the app isn't code-signed yet). |
| Mac (M1–M4) | `SecondBrain-0.5.0-mac-apple-silicon.zip` | Double-click **Second Brain.app**. First time macOS blocks it → **System Settings → Privacy & Security → Open Anyway** (not notarised by Apple yet). |
| Mac (Intel) | `SecondBrain-0.5.0-mac-intel.zip` | Same as above. |
| Linux | `SecondBrain-0.5.0-linux-amd64.tar.gz` (or `-arm64`) | `./second-brain` |

It opens the app in its own window (Edge/Chrome) at <http://127.0.0.1:8765>, the same address as the older Python launcher, so notes you already had there stay. Quit by closing the black window or **Settings → Quit the desktop app**. Check downloads against `SHA256SUMS.txt` if you like. (The older Python version is still in the source code: `python3 run_app.py`.)

## 2. Add your data

Open **📥 Import** and choose (or drag in) your export files — zips are fine, you don't need to unzip. Importing the same file twice is fine (duplicates are skipped). Files that look like secrets (`.env`, keys, passwords, cookies) are skipped, and anything that looks like an API key, password or card number is blanked out as `[REDACTED]`. On a phone, export files usually land in **Files / Downloads** — pick them from there.

### How to download your data from each platform

> Exports usually arrive by email within minutes to a day. Download the zip promptly — links expire. **Some sites need an adult's account** (e.g. Meta, Google for under-13s/Family Link) — ask a parent.

**ChatGPT** ✅ supported
1. chatgpt.com → click your name/profile → **Settings** → **Data controls** → **Export data** → **Confirm export**.
2. Open the email from OpenAI → **Download data export** → you get a `.zip`.
3. Import the whole zip (it contains `conversations.json`).

**Claude** ✅ supported
1. claude.ai → your initials (bottom-left) → **Settings** → **Privacy** → **Export data**.
2. Open the email from Anthropic → download the `.zip` → import it (it contains `conversations.json`).

**Grok (grok.com)** ⚠️ unverified format
1. grok.com → **Settings** → **Data Controls** → **Download account data** (same as <https://accounts.x.ai/data>).
2. xAI emails a link → download the `.zip` → import it. The chats are in `prod-grok-backend.json`. (The importer only reads the conversations; the zip also holds login/billing info which isn't imported as chats — but keep that zip private.)

**Grok inside the X app** ⚠️ unverified format
1. x.com → **More** → **Settings and privacy** → **Your account** → **Download an archive of your data** (takes up to a day or so).
2. Import the archive zip; the importer reads `data/grok-chat-item.js`.

**Google Gemini** ⚠️ unverified format
1. Go to <https://takeout.google.com> → **Deselect all** → tick **My Activity**.
2. Click **All activity data included** → **Deselect all** → tick only **Gemini Apps** → OK.
3. Click **Multiple formats** → set Activity records to **JSON** (HTML also works) → **Next step** → **Create export**.
4. Download the zip from the email and import it (`Takeout/My Activity/Gemini Apps/MyActivity.json`). Chats are grouped one note per day.

**Microsoft Copilot** ⚠️ unverified format
1. Go to <https://account.microsoft.com/privacy> and sign in with the account you use for Copilot.
2. **Privacy** → **Empower your productivity** → **Copilot** → **Your Copilot app activity history** → **Copilot apps** → **Export all activity history**.
3. A `.csv` downloads → import it (rename it to include `copilot`, e.g. `copilot-history.csv`, so it's labelled Copilot).

**Perplexity** ⚠️ unverified format
1. Open a thread → the **⋯ / Share** menu → **Export** → **Markdown**.
2. Import the `.md` files (put `perplexity` in the file name so they're labelled Perplexity). There's no bulk export, so do the important threads.

**Meta AI** ⚠️ unverified format (needs the Meta account owner, 13+/adult rules apply)
1. **Accounts Center** → **Your information and permissions** → **Download your information** → pick the account → **Some of your information** → choose the **AI / Meta AI** section → format **JSON**.
2. Import the zip (files with `meta_ai` or `ai_chats` in the name are read as Meta AI; anything else falls back to the generic importer).

**Grok Bot agents** ✅ tested with a real export
- Ask Grok Bot: *"Export my agents' memory and chat handovers as a zip"*, then import the zip. Agent chat logs (`{"messages": [...]}` JSON) and handover Markdown files are understood.

**Anything else** — Markdown, text, HTML, CSV or JSON from any app (Obsidian vault, Notion export, notes folders) goes through the generic importer.

"Supported" = built from the platform's well-documented export format and tested with example files. "Unverified format" means it was built it from the platform's documentation and published examples but haven't tested a real export from that platform yet. If one doesn't import, it still goes through the catch-all importer — and you can open an issue describing the file *structure* (never the contents).

## 3. Ask your Chief of Staff

Type in the 💬 **Assistant** box, e.g. *"What's the status of my game?"*, *"Who is Coach Riley?"*, *"What should I do next?"*, *"What is coming up?"*, *"What did I decide recently?"*, *"Summary of Swim"*. Tap a **[1]** to open the source note. Use the area dropdown to search only one area.

- ☀️ **Today** — your daily briefing: **what changed since last time**, **to-dos grouped by due date** (overdue, today, next 7 days, later) with tick boxes, an "add a to-do" box (*"Email coach by Friday"* gets a due date), 🔔 reminders, dates coming up, decisions and rules. To-dos come from `- [ ]`, `TODO:`, `Next steps:`, `Remember:`, "I need to…" lines in your notes and chats; due dates are worked out from when that note was written.
- 📋 **Board** — one card per area: needs attention (something overdue) / active / quiet, what's next, the latest decision, and a "Catch me up" button.
- 📚 **Library** — every note, filtered by PARA, area or `#tag`. Open a note to change its area, PARA or tags, or delete it.
- ⚙️ **Settings** — your name and "about me" (helps answers), your own area words (e.g. `Game Dev: rocket kart`), AI brain, backup.

## 3b. 📬 Mail — the email sorter

1. Get your email as a file:
   - **Gmail:** <https://takeout.google.com> → *Deselect all* → tick **Mail** → export → download the `.zip`.
   - **Apple Mail:** select a mailbox → *Mailbox → Export Mailbox…* (gives a folder with an `mbox` file).
   - **Thunderbird:** the ImportExportTools NG add-on → export folder as **mbox**.
   - **Outlook:** select emails and drag them to a folder (they become `.eml` files).
2. 📬 **Mail → Add emails** (or drop the files anywhere). By default the last **12 months** are kept (Settings → Email to change it). Email threads don't count toward the free 1,000-note limit.
3. Use the chips: **⚡ Needs you** shows threads where a real person asked *you* something you haven't answered. Open one to see:
   - **Why here** — the reason it was sorted that way (your rule, Gmail's label, a receipt total, school words…).
   - **Summary**, and the **to-dos** it added to your list (e.g. *"Send Coach Riley your race number by Thursday"*).
   - **Draft a reply** — 👍 Yes / 🙅 No thanks / ❓ Ask a question / 🙏 Thanks. Edit it, then **Review & send** (see below), **Copy**, or **Open in my email app**. Nothing is ever sent unless you review it and press Send.
   - **Move to** — fix a wrong sort; choose whether that sender (or their whole domain) always goes there. Undo is in the message that pops up.
   - **✓ Mark as handled** once you've dealt with it. A new reply in the thread brings it back.
4. Spam-ish threads get a warning (lookalike senders such as `paypa1`, "you've won", urgent password requests) and no reply button.

**Pro extras:** ✨ AI sort, AI summary and AI draft with your own Ollama or OpenRouter (AI sort sends only each email's subject, sender and a short snippet); **Connect Gmail** with your own Google client ID ([setup guide](docs/GMAIL-SETUP.md) — needs an adult for the Google Cloud account); **IMAP** in the desktop app (TLS only, app password used once and never saved).

## 3b-2. ✉️ Sending email and texts (v0.6)

Nothing is sent automatically — ever. Every message goes through the **review screen**:

1. In 📬 Mail open a thread and press **Review & send**, or press **New email** / **New text**.
   (My Clone's drafts have a **Review & send** button too; it only opens this screen.)
2. Check **To** (and Cc), the subject and the message. The review line says exactly who it goes to
   and how, e.g. *Sends to Coach Riley &lt;riley@moto.example&gt; via Gmail as sam@home.example, after a
   10-second undo window.* Phone numbers are shown in full (+61…).
3. Pick **Send with**:

| Send with | Plan | What happens |
|---|---|---|
| My email app | Free | Opens a ready-made draft in your own email app; you press send there |
| My phone's messages app | Free | Opens your messages app (an `sms:` link) with the text filled in |
| Gmail — send directly | Pro | Sends from your Gmail with your own Google client ID; Google asks you to allow sending the first time ([setup](docs/GMAIL-SETUP.md)) |
| SMTP — through the desktop app | Pro | Your email provider's outgoing server + an app password (asked when you send, never saved; encrypted connections only) |
| Twilio — through the desktop app | Pro | Your own Twilio account (needs an adult account holder; Twilio charges per text); the auth token is asked when you send, never saved |

4. Press **Send** (or Ctrl/⌘+Enter). Direct sends wait **10 seconds** (5–30, Settings → Email →
   Sending) with an **Undo** button — Undo brings your message back to edit. Replies are threaded
   (In-Reply-To/References), the thread shows *Replied via Gmail · 1:01 pm* and is marked handled.

## 3c. 🤖 The assistant

Type into 💬 **Assistant** — it does things as well as answering:

| Say | It does |
|---|---|
| `plan my day` (or *what should I do today?*) | Top 3 (overdue → due today → emails needing you → tomorrow), emails to answer, the next 3 days — all with sources |
| `remind me to email coach by Friday` · `todo: pack the race bag` | adds a to-do with its due date (↩ Undo) |
| `done: print the volcano poster` · `I finished the air filter` | ticks off the closest open to-do (↩ Undo) |
| `note: Coach Kim likes early starts` · `remember that the pool shuts at 8` | saves a quick note (↩ Undo) |
| `which emails need a reply?` · `summarise my emails` | the threads waiting on you, and how many you can skip |
| `summarise this week` · `recap of last week` | new notes by area, email by category, decisions, to-dos done |
| `find trailer` | searches notes, chats and email |
| anything else | the usual cited answer (offline brain, or your AI with Pro) |

Press **N** anywhere (or the ＋ button) for **quick capture** — a to-do or a note in two taps. **Today** opens with *Your plan for today*.

## 3d. 🪞 My Clone — an AI version of you

In 💬 **Assistant**, switch to **🪞 My Clone**. Tick the three consent boxes (it's a clone of *you* only; you won't use it to
pretend to be someone else; there's no voice or face cloning) and press **Build my clone**.

- **Built only from your own words:** your side of AI chats (the AI's replies are left out), your own notes, and emails *you*
  sent (set "My email address" in Settings → Mail). Everything stays on this device.
- **What it learns** (you can see and edit all of it): sentence length, greetings and sign-offs, emoji and punctuation habits,
  phrases you use, what you're into and what you think. Add "always say" / "never say" words and a short "about me".
- **Ask it as you:** *what do I think about the new kart?* — first-person answers quoting your own writing, with sources.
  Offline by default; with your own AI key (OpenRouter, Pro) it writes fuller answers from your style profile and samples.
- **Draft in your voice:** `draft: tell Coach Riley I can make it on Saturday` — **My Clone never sends anything** — Copy it, or press **Review & send** to check who it goes to and send it yourself.
  In 📬 Mail, **🪞 In my voice** rewrites a reply draft and shows a sounds-like-you score.
- **Would I say this?** paste a message → a score and what to change; **✍️ Put it in my voice** fixes the easy bits.
- **Yours to keep or delete:** ⬇ Export my clone (a JSON file) or 🗑 Delete my clone (your notes are untouched).

My Clone is a **yearly** add-on (A$39/year, *coming soon*), separate from Pro, with a **14-day free preview** on each device.
If a year isn't renewed, the clone pauses but your profile is kept — export and delete are always free.

**Coming later (roadmap, not built):** a 🧍 **My Clone 3D avatar** — a 3D version of yourself (from your own selfies, a ready-made VRM avatar or a Blender model) that your clone speaks through with a generic voice. Self-only, with consent. See [docs/ROADMAP.md](docs/ROADMAP.md).

## 4. Move to another device / back up

Each device keeps its own copy. **Settings → Download backup** saves one `.json` file with all your notes (your AI key is **never** included). On the other device: **Settings → Restore backup** and pick that file. **Export as Markdown** gives a zip of plain notes (works in Obsidian).

## 5. Make it smarter (optional)

**Settings → Brain:**

- **Offline** (default) — free, instant, no internet. Quotes the most relevant sentences with sources.
- **Ollama** — free AI on your own computer: install <https://ollama.com>, run `ollama pull llama3.2`, pick Ollama. (For the website version, start Ollama with `OLLAMA_ORIGINS=https://thatonemop.github.io` so the browser is allowed to talk to it.)
- **OpenRouter** — smartest, **costs money per question**. Needs an account with credits (ask a parent), a key from <https://openrouter.ai/keys>, pasted into **OpenRouter key**. The key is stored only on that device and only ever sent to OpenRouter.

If the AI is unavailable (no internet, no credits, Ollama not running) it falls back to the offline brain and tells you why.

## Build a standalone program yourself

```
python -m pip install pyinstaller
# Windows:
pyinstaller --onefile --name SecondBrain --add-data "web;web" --add-data "web-app;web-app" run_app.py
# Mac / Linux:
pyinstaller --onefile --name SecondBrain --add-data "web:web" --add-data "web-app:web-app" run_app.py
```

## For developers

- `web-app/` is the whole app: plain ES modules, no build step, no third-party code. Importers are plugins in `web-app/js/importers.js` (`{ name, detect(path, json), parse(path, json) }` in `REGISTRY`), search is BM25 (`search.js`), answers in `brain.js`, storage in IndexedDB (`db.js`), offline via `sw.js`.
- Tests: `npm test` (Node 20+, unit tests), `python -m unittest discover -s tests -t .` (Python server/importers), `node tools/e2e.mjs <url> <screenshot-dir>` (headless Chrome desktop + phone; needs `playwright-core`).
- GitHub Pages deploys `web-app/` via `.github/workflows/pages.yml`.
- All data in `examples/` and `tests/fixtures/` is made up.
- See `docs/ROADMAP.md`, `docs/PLAN.md`, `docs/RESEARCH.md`.


## Free vs Pro

| | Free | Pro (A$29 one-off) |
|---|---|---|
| Import from every app, offline brain with sources, Today, Library, PARA, tags | ✅ | ✅ |
| Typo-tolerant search, related notes, key-point summaries | ✅ | ✅ |
| Smart search on your device (understands meaning) | ✅ | ✅ |
| To-dos with due dates, reminders, status board, "what changed" | ✅ | ✅ |
| Desktop app (Windows, Mac, Linux) | ✅ | ✅ |
| Backup, restore, Markdown export, 11 themes (Auto, Dark, Light, Aurora, Ocean, Neon, Mono, Midnight, Forest, Sunset, Paper, High contrast) | ✅ | ✅ |
| ✉️ Review & send through your own email app or phone's messages app | ✅ | ✅ |
| 📬 Email import (.mbox/.eml/Takeout), on-device sorting, rules, summaries, to-dos, reply drafts | ✅ | ✅ |
| 🤖 Assistant actions, plan my day, week recap, quick capture | ✅ | ✅ |
| Notes | up to 1,000 (email doesn't count) | unlimited |
| AI email sorting, summaries and reply drafts (your own AI) | — | ✅ |
| Connect Gmail (your own Google client ID) or IMAP (desktop app) | — | ✅ |
| Send directly: Gmail (your own client ID), SMTP or Twilio texts (desktop app, your own accounts), with Undo | — | ✅ |
| AI brain (Ollama local, or your own OpenRouter key) | — | ✅ |
| Weekly digest (what changed, what's next, quiet projects) — copy, download, print | — | ✅ |
| Calendar export of to-dos (`.ics` with reminders) | — | ✅ |
| Encrypted backups (AES-256, password) | — | ✅ (restoring is always free) |
| Colour accents | — | ✅ |

**🪞 My Clone** is separate: **A$39 per year** (14-day free preview, *coming soon*), works with Free or Pro.

| | Without My Clone | My Clone (yearly) |
|---|---|---|
| Build a clone profile, see/edit it, export or delete it | ✅ during the 14-day preview; export/delete always | ✅ |
| Answer as you, drafts in your voice, "would I say this?", 🪞 In my voice in Mail | ✅ during the preview | ✅ |
| Fuller AI-written clone answers | — | ✅ with your own AI key (needs Pro's AI brain) |

Why yearly? The clone keeps learning from new writing and gets new features through the year; there are still no servers,
so the price stays low (well under comparable "AI clone" apps, which charge about US$24–79 a month).
Pro is unlocked with a licence key (Settings → **Pro**, or an activation link). Keys are digitally
signed and checked on your device — nothing is sent anywhere. A My Clone key works the same way but carries an
**expiry date** (one year); the app reminds you 30 days before it ends, and a renewal is simply a new key.
Neither is **on sale yet**: the pricing page shows "Coming soon" until the payment links are set up (see `PARENT-SETUP.md`).

## For developers

- **Names:** two constants in `web-app/js/config.js` — `productName` (PRODUCT_NAME: the app, the site, the installed-app name via `tools/build-site.sh`, and the desktop builds via `tools/build-desktop.sh` / `-X main.brand` all read it) and `companyName` (COMPANY_NAME: the © footer; empty = not chosen yet). Renaming is a one-line change each.

- `web-app/` is the app (plain ES modules, no build step). `site/` is the home page, pricing,
  privacy and terms. `bash tools/build-site.sh _site` assembles the GitHub Pages site (app at `/app/`).
- Tests: `npm test` (Node unit tests), `python3 -m unittest discover -s tests`, and
  `node tools/e2e.mjs <siteUrl> <shotDir>` (headless Chrome, desktop + phone, with axe accessibility checks).
- Licence keys: `node tools/licence.mjs keygen|issue|verify` (the private signing key is never committed).
- Smart search: `web-app/js/embed.js` runs [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) (MIT, model2vec static embeddings, converted to int8 by `tools/convert-model.py`) with an exact WordPiece tokenizer; `search.js` fuses BM25 and cosine (reciprocal rank fusion). `node tools/eval-search.mjs` scores it on example questions.
- Importers stream big files (`stream.js`: zip64 reader + streaming JSON splitter) inside a Web Worker (`import-worker.js`).
- Email: `mail-parse.js` (MIME, encodings, mbox streaming, threading), `mail-sort.js` (rules → labels → receipts/spam/promos → topic words + embedding prototypes, with reasons), `mail-tools.js` (summaries, to-dos, drafts), `mail-connect.js` (Gmail REST with your own OAuth client, desktop IMAP), `mail-ui.js`. The assistant is `assistant.js` (a small, predictable intent router; actions only change things inside the app).
- Desktop apps: `bash tools/build-desktop.sh 0.5.0` cross-builds Windows/Mac/Linux from any computer with Go (`desktop/main.go` serves the app on 127.0.0.1 only).
- Tests: `npm test` (39 Node unit tests), 32 Python tests, ~180 headless-Chrome end-to-end checks (desktop 1366x900 + phone 390x844, with axe).

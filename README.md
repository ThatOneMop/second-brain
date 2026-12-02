# 🧠 Second Brain — your Chief of Staff

**Website:** <https://thatonemop.github.io/second-brain/> · **Open the app:** <https://thatonemop.github.io/second-brain/app/> · **Download:** [latest release](https://github.com/ThatOneMop/second-brain/releases/latest)

One app that reads your chats from **ChatGPT, Claude, Gemini, Grok, Copilot, Perplexity, Meta AI and your Grok Bot agents** (plus any notes: Markdown, text, HTML, CSV, JSON, zips), sorts them into areas and **PARA** (Projects · Areas · Resources · Archive), and lets you **ask anything**. Every answer shows the notes it came from.

- 🔒 **Private:** your data stays **on your device** (in the browser's storage). The website is just the app — nothing you import is uploaded anywhere. No account.
- 🆓 **Free:** the built-in "offline brain" needs no AI and no internet. Optional smarter answers with free local AI (Ollama) or OpenRouter (paid credits).
- 🧠 **Smart search (new in v0.4):** a small AI model runs **on your device** (7.6 MB, downloaded once, then offline), so fuzzy questions like *"who helps me with corners?"* find the right note even when the words don't match. No AI key needed.
- ✅ **Chief of Staff:** to-dos with due dates pulled from your chats ("by Friday", "next week", "due 12/3"), reminders, a **status board** per area, "what changed since last time", and a weekly digest.
- 📱 **Phone + computer:** install it like an app, works offline — or use the **desktop app** for Windows, Mac and Linux.
- ⭐ **Free or Pro:** everything core is free (up to 1,000 notes). **Pro** (A$29 one-off, *coming soon*) adds unlimited notes, the AI brain, a weekly review, encrypted backups and colour themes. See [Free vs Pro](#free-vs-pro).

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
| Windows 10/11 | `SecondBrain-0.4.0-windows-amd64.zip` (`-arm64` for ARM laptops) | Double-click **`SecondBrain.exe`**. First time: "Windows protected your PC" → **More info → Run anyway** (the app isn't code-signed yet). |
| Mac (M1–M4) | `SecondBrain-0.4.0-mac-apple-silicon.zip` | Double-click **Second Brain.app**. First time macOS blocks it → **System Settings → Privacy & Security → Open Anyway** (not notarised by Apple yet). |
| Mac (Intel) | `SecondBrain-0.4.0-mac-intel.zip` | Same as above. |
| Linux | `SecondBrain-0.4.0-linux-amd64.tar.gz` (or `-arm64`) | `./second-brain` |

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

Type in the 💬 **Ask** box, e.g. *"What's the status of my game?"*, *"Who is Coach Riley?"*, *"What should I do next?"*, *"What is coming up?"*, *"What did I decide recently?"*, *"Summary of Swim"*. Tap a **[1]** to open the source note. Use the area dropdown to search only one area.

- ☀️ **Today** — your daily briefing: **what changed since last time**, **to-dos grouped by due date** (overdue, today, next 7 days, later) with tick boxes, an "add a to-do" box (*"Email coach by Friday"* gets a due date), 🔔 reminders, dates coming up, decisions and rules. To-dos come from `- [ ]`, `TODO:`, `Next steps:`, `Remember:`, "I need to…" lines in your notes and chats; due dates are worked out from when that note was written.
- 📋 **Board** — one card per area: needs attention (something overdue) / active / quiet, what's next, the latest decision, and a "Catch me up" button.
- 📚 **Library** — every note, filtered by PARA, area or `#tag`. Open a note to change its area, PARA or tags, or delete it.
- ⚙️ **Settings** — your name and "about me" (helps answers), your own area words (e.g. `Game Dev: rocket kart`), AI brain, backup.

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
| Backup, restore, Markdown export, dark/light theme | ✅ | ✅ |
| Notes | up to 1,000 | unlimited |
| AI brain (Ollama local, or your own OpenRouter key) | — | ✅ |
| Weekly digest (what changed, what's next, quiet projects) — copy, download, print | — | ✅ |
| Calendar export of to-dos (`.ics` with reminders) | — | ✅ |
| Encrypted backups (AES-256, password) | — | ✅ (restoring is always free) |
| Colour accents | — | ✅ |

Pro is unlocked with a licence key (Settings → **Pro**, or an activation link). Keys are digitally
signed and checked on your device — nothing is sent anywhere. Pro is **not on sale yet**: the
pricing page shows "Coming soon" until the payment link is set up (see `PARENT-SETUP.md`).

## For developers

- `web-app/` is the app (plain ES modules, no build step). `site/` is the home page, pricing,
  privacy and terms. `bash tools/build-site.sh _site` assembles the GitHub Pages site (app at `/app/`).
- Tests: `npm test` (Node unit tests), `python3 -m unittest discover -s tests`, and
  `node tools/e2e.mjs <siteUrl> <shotDir>` (headless Chrome, desktop + phone, with axe accessibility checks).
- Licence keys: `node tools/licence.mjs keygen|issue|verify` (the private signing key is never committed).
- Smart search: `web-app/js/embed.js` runs [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) (MIT, model2vec static embeddings, converted to int8 by `tools/convert-model.py`) with an exact WordPiece tokenizer; `search.js` fuses BM25 and cosine (reciprocal rank fusion). `node tools/eval-search.mjs` scores it on example questions.
- Importers stream big files (`stream.js`: zip64 reader + streaming JSON splitter) inside a Web Worker (`import-worker.js`).
- Desktop apps: `bash tools/build-desktop.sh 0.4.0` cross-builds Windows/Mac/Linux from any computer with Go (`desktop/main.go` serves the app on 127.0.0.1 only).
- Tests: `npm test` (39 Node unit tests), 32 Python tests, ~180 headless-Chrome end-to-end checks (desktop 1366x900 + phone 390x844, with axe).

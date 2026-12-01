# Verification — v0.2 web app (2 Dec 2026, 7:54am AEDT)

All data used here is the bundled made-up EXAMPLE data.

- Unit tests: `npm test` → 14/14 pass. Python: `python -m unittest discover -s tests -t .` → 32 tests OK.
- End-to-end (headless Chrome, desktop 1366x900 + phone 390x844 emulation) against the LIVE site https://thatonemop.github.io/second-brain/ :

```
PASS desktop: first run shows welcome 
PASS desktop: import fixtures ✅ Added 17 notes · 3 already there · total 17
PASS desktop: imported ChatGPT 
PASS desktop: imported Claude 
PASS desktop: imported Gemini 
PASS desktop: imported Grok 
PASS desktop: imported Copilot 
PASS desktop: imported Perplexity 
PASS desktop: imported Meta AI 
PASS desktop: imported Agent: Example Agent 
PASS desktop: .env inside zip not imported 
PASS desktop: ask swim events 
PASS desktop: who-is 
PASS desktop: next tasks 
PASS desktop: ask box visible on screen {"y":832.203125,"h":67.796875,"vh":900,"sy":0,"dh":1294,"sw":1366}
PASS desktop: citation opens note 
PASS desktop: briefing tasks 5 tasks
PASS desktop: briefing upcoming 
PASS desktop: PARA Projects filter 4 projects
PASS desktop: tag chip 
PASS desktop: library search 
PASS desktop: AI 402 falls back offline with note 
PASS desktop: backup has notes, no key 
PASS desktop: markdown zip export 7220 bytes
PASS desktop: switch back to offline brain offline
PASS desktop: settings persist after reload offline
PASS desktop: data persists after reload 17 notes
PASS desktop: service worker registered 
PASS desktop: loads offline 
PASS desktop: ask while offline Here's what your notes say:  Decision: Study 20 minutes each school night, hints first before answers. [1] Decision: Keep the game free with no ads. [2] Sources [1] Exa
PASS desktop: wipe + restore 
PASS desktop: manifest installable fields {"name":"Second Brain – Chief of Staff","icons":4,"display":"standalone"}
PASS desktop: no JS errors 
PASS phone: first run shows welcome 
PASS phone: import fixtures ✅ Added 17 notes · 3 already there · total 17
PASS phone: imported ChatGPT 
PASS phone: imported Claude 
PASS phone: imported Gemini 
PASS phone: imported Grok 
PASS phone: imported Copilot 
PASS phone: imported Perplexity 
PASS phone: imported Meta AI 
PASS phone: imported Agent: Example Agent 
PASS phone: .env inside zip not imported 
PASS phone: ask swim events 
PASS phone: who-is 
PASS phone: next tasks 
PASS phone: ask box visible on screen {"y":722.203125,"h":63.796875,"vh":844,"sy":0,"dh":1592,"sw":390}
PASS phone: citation opens note 
PASS phone: briefing tasks 5 tasks
PASS phone: briefing upcoming 
PASS phone: PARA Projects filter 4 projects
PASS phone: tag chip 
PASS phone: library search 
PASS phone: AI 402 falls back offline with note 
PASS phone: backup has notes, no key 
PASS phone: markdown zip export 7220 bytes
PASS phone: switch back to offline brain offline
PASS phone: settings persist after reload offline
PASS phone: data persists after reload 17 notes
PASS phone: service worker registered 
PASS phone: loads offline 
PASS phone: ask while offline Here's what your notes say:  Decision: Study 20 minutes each school night, hints first before answers. [1] Decision: Keep the game free with no ads. [2] Sources [1] Examp
PASS phone: wipe + restore 
PASS phone: manifest installable fields {"name":"Second Brain – Chief of Staff","icons":4,"display":"standalone"}
PASS phone: no JS errors 
66/66 checks passed
```

The same suite also passes against the Linux program from the release zip (`SecondBrain-linux-x64 serve`) and a local static server.

## Not verified
- Real exports from Gemini, Grok, Grok on X, Copilot, Perplexity, Meta AI (formats built from docs; tested with example files).
- Real ChatGPT/Claude exports (well-documented formats; tested with example files).
- Real Ollama or OpenRouter calls (tested with stubs only).
- iPhone Safari / Android Chrome install on a real device (tested with Chrome phone emulation; manifest + service worker + offline reload verified).
- Windows/Mac start scripts on a real Windows/Mac.

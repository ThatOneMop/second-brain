# Research notes (2 Dec 2026, AEDT)

## The "second brain" idea
- **CODE** (Tiago Forte, Building a Second Brain): Capture -> Organize -> Distill -> Express.
  Capture only what resonates, organise for *actionability*, distill into short summaries, and use it to produce output.
  Source: https://fortelabs.com/blog/basboverview/
- **PARA**: everything fits into Projects (short-term, with a goal), Areas (ongoing responsibilities),
  Resources (topics of interest) and Archives (inactive). Organise by what you can act on, reorganise "just in time".
  Sources: https://fortelabs.com/blog/para/ , https://every.to/forte-labs/para-part-2-just-in-time-organization-850888

## Existing tools and what we borrow
| Tool | What it does | Idea we borrow |
|---|---|---|
| Khoj (AGPL, self-host) https://github.com/khoj-ai/khoj | Chat + search over your docs with any local/online LLM, clients for browser/desktop/phone | Pluggable LLM (OpenAI-compatible URL, Ollama at localhost:11434), browser + phone access |
| Reor (archived Mar 2026) https://github.com/reorproject/reor | Local-first notes, auto-links related notes, RAG Q&A | Local by default; "related notes" sidebar; one folder of plain files |
| Obsidian | Plain Markdown vault, links, plugins | Your data stays as plain files you own; Markdown export |
| Mem / Rewind / Limitless | Auto-capture + "ask anything" | Zero-effort capture via importers, daily briefing |
| Offline semantic search guide https://jotura.io/guides/semantic-search-your-notes-offline/ | Notes that semantic search is poor at exact names/IDs | Keep keyword (FTS) search as the base; add embeddings later as a boost |

## Design decisions from the research
1. Local-first: SQLite FTS5 index on the user's own computer. No cloud account needed.
2. Works with **no AI at all** (search + extractive summary), better with Ollama (free, local) or OpenRouter (paid).
3. Every answer cites its source notes (trust + "distill").
4. Auto-organise into PARA-style Areas (Game Dev, Moto, Swim, School, ...).
5. Daily briefing = the "Express" step: open tasks, upcoming dates, recent decisions.

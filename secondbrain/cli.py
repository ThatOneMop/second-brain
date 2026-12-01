"""Command line: python -m secondbrain [serve|import PATH...|ask QUESTION|briefing|stats]"""
import argparse, json, sys
from . import config, server, importers, brain, briefing
from .store import Store


def main(argv=None):
    ap = argparse.ArgumentParser(prog="secondbrain", description="Second Brain - your Chief of Staff")
    ap.add_argument("--data", help="data folder (default ./data)")
    sub = ap.add_subparsers(dest="cmd")
    s = sub.add_parser("serve"); s.add_argument("--port", type=int, default=8765); s.add_argument("--no-browser", action="store_true")
    s.add_argument("--local-only", action="store_true", help="don't allow phones on the Wi-Fi")
    i = sub.add_parser("import"); i.add_argument("paths", nargs="+")
    a = sub.add_parser("ask"); a.add_argument("question", nargs="+")
    sub.add_parser("briefing"); sub.add_parser("stats")
    args = ap.parse_args(argv)
    if args.data:
        import os
        config.DATA_DIR = args.data
        config.DB_PATH = os.path.join(args.data, "brain.db")
        config.SETTINGS_PATH = os.path.join(args.data, "settings.json")
        config.AREAS_PATH = os.path.join(args.data, "areas.json")
    from . import areas
    areas.load_custom(config.AREAS_PATH)
    cmd = args.cmd or "serve"
    if cmd == "serve":
        return server.serve(getattr(args, "port", 8765), not getattr(args, "no_browser", False),
                            "127.0.0.1" if getattr(args, "local_only", False) else "0.0.0.0")
    st = Store(config.DB_PATH)
    if cmd == "import":
        for p in args.paths:
            docs = list(importers.import_path(p))
            print(f"{p}: found {len(docs)}, added {st.add_many(docs)}")
        print("total notes:", st.count())
    elif cmd == "ask":
        r = brain.answer(st, " ".join(args.question), config.load_settings())
        print(r["answer"]); print()
        for c in r["citations"]:
            print(f"[{c['n']}] {c['title']}  ({c['source']} / {c['area']})")
        if r.get("note"):
            print("note:", r["note"])
    elif cmd == "briefing":
        print(json.dumps(briefing.build(st), indent=2)[:20000])
    elif cmd == "stats":
        print(json.dumps({"docs": st.count(), "areas": st.area_counts(), "sources": st.source_counts()}, indent=2))


if __name__ == "__main__":
    sys.exit(main())

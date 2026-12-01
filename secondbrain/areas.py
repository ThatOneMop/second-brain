"""Auto-organise notes into PARA-style Areas using keyword scores."""
import re

AREAS = {
    "Game Dev": ["game", "unity", "godot", "three.js", "blender", "quest", "level", "npc", "hud", "playtest", "sprite", "shader", "passthrough", "multiplayer", "map", "district"],
    "Moto": ["moto", "mx", "enduro", "ktm", "husqvarna", "supercross", "motocross", "motogp", "wsbk", "aorc", "ausx",
             "track", "dirt bike", "85sx", "shorts", "rider"],
    "Swim": ["swim", "backstroke", "freestyle", "open water", "pool", "lap", "nationals", "meet", "butterfly", "breaststroke", "coach"],
    "School": ["school", "year 7", "maths", "math", "exam", "homework", "assignment", "teacher", "science", "english", "test prep"],
    "Fitness": ["calisthenics", "pull-up", "push-up", "plank", "workout", "strength", "fitness", "training plan"],
    "Mech Arena": ["mech arena", "mech", "loadout", "pilot", "a-coins"],
    "Side Hustles": ["side hustle", "business", "mushroom", "website", "income", "sell", "customers", "profit", "etsy"],
    "Planner": ["calendar", "schedule", "reminder", "routine", "planner", "agenda", "weekly plan"],
    "AI Setup": ["openrouter", "model", "agent", "grok", "chatgpt", "claude", "gemini", "deepseek", "api", "prompt", "llm"],
    "News": ["news", "brief", "headline"],
}


def scores(text):
    t = (text or "").lower()
    out = {}
    for area, words in AREAS.items():
        s = 0
        for w in words:
            n = len(re.findall(r"(?<![a-z])" + re.escape(w) + r"(?![a-z])", t))
            if n:
                s += min(n, 20) * (2 if " " in w else 1)
        if s:
            out[area] = s
    return out


def classify(text, title=""):
    sc = scores((title + " ") * 3 + (text or "")[:20000])
    if not sc:
        return "Other"
    return max(sc.items(), key=lambda kv: kv[1])[0]


def load_custom(path):
    """Optional data/areas.json: {"Area name": ["keyword", ...]} adds your own project names."""
    import json, os
    try:
        with open(path) as f:
            for area, words in json.load(f).items():
                AREAS.setdefault(area, [])
                AREAS[area] += [w.lower() for w in words if w.lower() not in AREAS[area]]
    except (OSError, ValueError):
        pass
    ALL_AREAS[:] = list(AREAS) + ["Other"]


ALL_AREAS = list(AREAS) + ["Other"]

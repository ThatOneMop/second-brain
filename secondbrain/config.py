import json, os, secrets, sys

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if getattr(sys, "frozen", False):  # PyInstaller one-file build: keep data next to the executable
    APP_DIR = os.path.dirname(os.path.abspath(sys.executable))
DATA_DIR = os.environ.get("SECONDBRAIN_DATA") or os.path.join(APP_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "brain.db")
SETTINGS_PATH = os.path.join(DATA_DIR, "settings.json")
AREAS_PATH = os.path.join(DATA_DIR, "areas.json")
DEFAULTS = {"backend": "offline", "ollama_url": "http://127.0.0.1:11434", "ollama_model": "llama3.2",
            "openrouter_key": "", "owner_name": "", "about_me": "", "openrouter_model": "deepseek/deepseek-chat", "phone_passcode": ""}


def load_settings():
    s = dict(DEFAULTS)
    try:
        with open(SETTINGS_PATH) as f:
            s.update(json.load(f))
    except Exception:
        pass
    if not s.get("phone_passcode"):
        s["phone_passcode"] = f"{secrets.randbelow(10**6):06d}"
        save_settings(s)
    return s


def save_settings(s):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = SETTINGS_PATH + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f, indent=2)
    try:
        os.chmod(tmp, 0o600)
    except Exception:
        pass
    os.replace(tmp, SETTINGS_PATH)


def public_settings(s):
    p = {k: v for k, v in s.items() if k != "openrouter_key"}
    k = s.get("openrouter_key") or ""
    p["openrouter_key_set"] = bool(k)
    p["openrouter_key_hint"] = ("…" + k[-4:]) if len(k) > 8 else ""
    return p

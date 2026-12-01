"""Keep secrets out of the second brain: skip secret files, redact secret-looking text."""
import os, re

SECRET_NAMES = re.compile(
    r"(^\.env($|\.)|\.env$|^id_(rsa|ed25519|ecdsa)|\.pem$|\.key$|\.p12$|\.pfx$|secret|credential|password|"
    r"token|cookie|vault|keychain|\.kdbx$|wallet)", re.I)
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".cache", "site-packages", ".next"}

PATTERNS = [
    re.compile(r"sk-or-v1-[A-Za-z0-9]{16,}"),
    re.compile(r"sk-(?:ant-|proj-)?[A-Za-z0-9_\-]{20,}"),
    re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(r"xox[abprs]-[A-Za-z0-9\-]{10,}"),
    re.compile(r"AKIA[0-9A-Z]{16}"),
    re.compile(r"AIza[0-9A-Za-z_\-]{30,}"),
    re.compile(r"eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S),
    # KEY=value / password: value style assignments
    re.compile(r"(?i)\b([A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|API_?KEY|TOKEN|PRIVATE_KEY)[A-Z0-9_]*)\s*[=:]\s*[\"']?([^\s\"']{4,})"),
    # card numbers (13-19 digits, optional spaces/dashes)
    re.compile(r"\b(?:\d[ -]?){12,18}\d\b"),
]


def is_secret_path(path):
    name = os.path.basename(path)
    return bool(SECRET_NAMES.search(name))


def redact(text):
    if not text:
        return text
    for p in PATTERNS:
        if p.groups >= 2:
            text = p.sub(lambda m: m.group(1) + "=[REDACTED]", text)
        else:
            text = p.sub(lambda m: _card_or_redact(m.group(0)), text)
    return text


def _card_or_redact(s):
    digits = re.sub(r"\D", "", s)
    if s[:1].isdigit() and not _luhn(digits):
        return s  # long number that is not a card (ids, timestamps)
    return "[REDACTED]"


def _luhn(d):
    if not 13 <= len(d) <= 19:
        return False
    tot = 0
    for i, c in enumerate(reversed(d)):
        n = int(c)
        if i % 2:
            n *= 2
            if n > 9:
                n -= 9
        tot += n
    return tot % 10 == 0

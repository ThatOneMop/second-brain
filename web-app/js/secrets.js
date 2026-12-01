// Keep secrets out: skip secret-looking files, redact secret-looking text.
const SECRET_NAME = /(^\.env($|\.)|\.env$|^id_(rsa|ed25519|ecdsa)|\.pem$|\.key$|\.p12$|\.pfx$|secret|credential|password|token|cookie|vault|keychain|\.kdbx$|wallet)/i;
export const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.cache', 'site-packages', '.next']);

export function isSecretPath(path) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const name = parts[parts.length - 1] || '';
  if (parts.slice(0, -1).some(p => SKIP_DIRS.has(p) || (p.startsWith('.') && p !== '..' && p !== '.'))) return true;
  if (name.startsWith('.')) return true;
  return SECRET_NAME.test(name);
}

function luhn(d) {
  if (d.length < 13 || d.length > 19) return false;
  let s = 0;
  for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; }
  return s % 10 === 0;
}

const SIMPLE = [
  /sk-or-v1-[A-Za-z0-9]{16,}/g, /sk-(?:ant-|proj-)?[A-Za-z0-9_\-]{20,}/g, /gh[pousr]_[A-Za-z0-9]{20,}/g, /xox[abprs]-[A-Za-z0-9\-]{10,}/g,
  /AKIA[0-9A-Z]{16}/g, /AIza[0-9A-Za-z_\-]{30,}/g, /eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
const ASSIGN = /\b([A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|API_?KEY|TOKEN|PRIVATE_KEY)[A-Z0-9_]*)\s*[=:]\s*["']?([^\s"']{4,})/gi;
const CARD = /\b(?:\d[ -]?){12,18}\d\b/g;

export function redact(text) {
  if (!text) return text;
  for (const r of SIMPLE) text = text.replace(r, '[REDACTED]');
  text = text.replace(ASSIGN, (m, k) => k + '=[REDACTED]');
  text = text.replace(CARD, m => (luhn(m.replace(/\D/g, '')) ? '[REDACTED]' : m));
  return text;
}

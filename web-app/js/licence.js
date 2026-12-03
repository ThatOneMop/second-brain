// Pro licence keys: SB1.<payload>.<signature>, ECDSA P-256 / SHA-256, verified on the device (no server).
// This is an honour-system lock for an open-source hobby app; it keeps honest people honest.
import { CONFIG } from './config.js';

export const FREE_NOTE_LIMIT = 1000;
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64u = {
  enc: (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec: (str) => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); },
};
const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };

export function parseKey(text) {
  const m = String(text || '').trim().replace(/\s+/g, '').match(/^SB1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try { return { payloadB64: m[1], sig: b64u.dec(m[2]), payload: JSON.parse(dec.decode(b64u.dec(m[1]))) }; } catch { return null; }
}

// -> { ok: true, plan, id, label } or { ok: false, reason }
export async function verifyKey(text, publicJwk = CONFIG.licencePublicKey, now = new Date()) {
  const k = parseKey(text);
  if (!k) return { ok: false, reason: "That doesn't look like a licence key for this app (it starts with SB1.)" };
  if (!publicJwk || !publicJwk.x) return { ok: false, reason: 'Pro keys are not switched on yet.' };
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { ok: false, reason: 'This browser cannot check keys (open the app over https).' };
  let good = false;
  try {
    const pub = await subtle.importKey('jwk', publicJwk, ALG, false, ['verify']);
    good = await subtle.verify(SIG, pub, k.sig, enc.encode(k.payloadB64));
  } catch { good = false; }
  if (!good) return { ok: false, reason: 'That key is not valid. Check you copied all of it.' };
  const p = k.payload;
  if (p.v !== 1 || !['pro', 'clone'].includes(p.plan)) return { ok: false, reason: 'Unknown key type.' };
  if (p.plan === 'clone' && (!p.expires || (new Date(p.expires) - now) / 864e5 > 760)) return { ok: false, reason: 'That My Clone key has no valid yearly expiry (more than a year away).' };
  if (p.expires && new Date(p.expires) < now) return { ok: false, reason: 'That key has expired.' };
  if ((CONFIG.revokedKeyIds || []).includes(p.id)) return { ok: false, reason: 'That key has been cancelled.' };
  return { ok: true, plan: p.plan, id: p.id, label: p.label || '', issued: p.issued, ...(p.expires ? { expires: p.expires } : {}) };
}

// Used by tools/licence.mjs and tests.
export async function generateKeyPair() {
  const kp = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', kp.privateKey), pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
  return { privateJwk: priv, publicJwk: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y } };
}
export async function issueKey(privateJwk, { id, label = '', expires = '', plan = 'pro' } = {}) {
  if (plan === 'clone' && !expires) throw new Error('My Clone keys are yearly: give an expiry date (e.g. one year from today).');
  const payload = { v: 1, plan, id: id || b64u.enc(crypto.getRandomValues(new Uint8Array(6))), issued: new Date().toLocaleDateString('en-CA') };
  if (label) payload.label = label; if (expires) payload.expires = expires;
  const pb = b64u.enc(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey('jwk', privateJwk, ALG, false, ['sign']);
  const sig = await crypto.subtle.sign(SIG, key, enc.encode(pb));
  return `SB1.${pb}.${b64u.enc(sig)}`;
}

// Feature gate. settings.licence = { key, id, plan } once verified.
export const PRO_FEATURES = {
  ai: 'AI brain (Ollama / OpenRouter)',
  unlimited: `More than ${FREE_NOTE_LIMIT.toLocaleString('en-AU')} notes`,
  weekly: 'Weekly review & digest (copy, download, print)',
  encrypt: 'Encrypted backups',
  accent: 'Accent colours',
  calendar: 'Calendar export of your to-dos (.ics with reminders)',
  aimail: 'AI email sorting, summaries and reply drafts (with your own AI)',
  mailconnect: 'Connect Gmail or IMAP directly, and send with your own Gmail, SMTP or Twilio',
};
export const isPro = (settings) => !!(settings && settings.licence && settings.licence.plan === 'pro');
export const CLONE_TRIAL_DAYS = 14;
// My Clone is a separate yearly plan: a signed key with an expiry (renew each year), plus a 14-day free preview on each device.
export function cloneStatus(settings = {}, now = new Date()) {
  const lic = settings.cloneLicence;
  if (lic && lic.plan === 'clone' && lic.expires) {
    const [y, m, d] = lic.expires.slice(0, 10).split('-').map(Number), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysLeft = Math.round((new Date(y, m - 1, d) - today) / 864e5);   // calendar days in the device's own time zone; valid through the end date
    if (daysLeft < 0) return { state: 'expired', daysLeft: 0, expires: lic.expires };
    return { state: daysLeft <= 30 ? 'renew-soon' : 'active', daysLeft, expires: lic.expires };
  }
  if (settings.cloneTrial?.started) {
    const daysLeft = CLONE_TRIAL_DAYS - Math.floor((now - new Date(settings.cloneTrial.started)) / 864e5);
    return daysLeft > 0 ? { state: 'trial', daysLeft } : { state: 'trial-ended', daysLeft: 0 };
  }
  return { state: 'none', daysLeft: 0 };
}
export const canUse = (settings, feature, now = new Date()) => feature === 'clone' ? ['active', 'renew-soon', 'trial'].includes(cloneStatus(settings, now).state) : !(feature in PRO_FEATURES) || isPro(settings);
export const noteRoom = (settings, count) => isPro(settings) ? Infinity : Math.max(0, FREE_NOTE_LIMIT - count);

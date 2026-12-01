// Password-protected backups: PBKDF2-SHA256 (250k rounds) -> AES-256-GCM. Decrypting is always free.
import { b64u } from './licence.js';
const enc = new TextEncoder(), dec = new TextDecoder();
export const ENC_FORMAT = 'second-brain-backup-encrypted';
const ITER = 250000;

async function derive(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptBackup(obj, password) {
  if (!password || password.length < 8) throw new Error('Use a password with at least 8 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password, salt, ITER);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { format: ENC_FORMAT, version: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64u.enc(salt), iv: b64u.enc(iv), data: b64u.enc(data) };
}
export const isEncrypted = (obj) => obj && obj.format === ENC_FORMAT;
export async function decryptBackup(obj, password) {
  const key = await derive(password || '', b64u.dec(obj.salt), obj.iter || ITER);
  try { return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.dec(obj.iv) }, key, b64u.dec(obj.data)))); }
  catch { throw new Error('Wrong password (or the file is damaged).'); }
}

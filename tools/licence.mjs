#!/usr/bin/env node
// Second Brain Pro licence tool (Node 20+). Keep the private key file secret and OFF GitHub.
//   node tools/licence.mjs keygen  <private-key-file>          make a key pair, prints the public key for web-app/js/config.js
//   node tools/licence.mjs issue   <private-key-file> [label]  make one Pro key (label = e.g. "order 1001"; don't put names/emails)
//   node tools/licence.mjs issue-clone <private-key-file> [label] [YYYY-MM-DD]  make one My Clone YEARLY key (expires in a year, or on the date given — for renewals use the old expiry + 1 year)
//   node tools/licence.mjs verify  <key> [public-key-json]      check a key against config.js (or a given public key)
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { generateKeyPair, issueKey, verifyKey } from '../web-app/js/licence.js';
import { CONFIG } from '../web-app/js/config.js';

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'keygen') {
  if (!a) throw new Error('usage: keygen <private-key-file>');
  if (existsSync(a)) throw new Error(`${a} already exists — not overwriting (keys made with it would stop working).`);
  const { privateJwk, publicJwk } = await generateKeyPair();
  writeFileSync(a, JSON.stringify(privateJwk, null, 1)); chmodSync(a, 0o600);
  console.log(`Private key saved to ${a} (keep it secret, back it up, never commit it).\n\nPaste this into web-app/js/config.js as licencePublicKey:\n`);
  console.log(JSON.stringify(publicJwk));
} else if (cmd === 'issue') {
  if (!a) throw new Error('usage: issue <private-key-file> [label]');
  const key = await issueKey(JSON.parse(readFileSync(a, 'utf8')), { label: b || '' });
  const check = await verifyKey(key, CONFIG.licencePublicKey);
  console.log(key);
  console.log(`\nActivation link: ${CONFIG.appUrl}#licence=${key}`);
  if (!check.ok) console.error(`\nWARNING: this key does not match the public key in config.js (${check.reason}).`);
} else if (cmd === 'issue-clone') {
  if (!a) throw new Error('usage: issue-clone <private-key-file> [label] [expires YYYY-MM-DD]');
  const c = process.argv[5]; const d = new Date(); d.setFullYear(d.getFullYear() + 1);
  const expires = c || d.toLocaleDateString('en-CA');
  const key = await issueKey(JSON.parse(readFileSync(a, 'utf8')), { label: b || '', plan: 'clone', expires });
  const check = await verifyKey(key, CONFIG.licencePublicKey);
  console.log(key);
  console.log(`\nMy Clone yearly key, valid until ${expires}.\nActivation link: ${CONFIG.appUrl}#licence=${key}`);
  if (!check.ok) console.error(`\nWARNING: ${check.reason}`);
} else if (cmd === 'verify') {
  console.log(await verifyKey(a, b ? JSON.parse(b) : CONFIG.licencePublicKey));
} else {
  console.log('commands: keygen <file> | issue <file> [label] | issue-clone <file> [label] [YYYY-MM-DD] | verify <key> [publicJwk]');
}

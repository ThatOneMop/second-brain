import test from 'node:test';
import assert from 'node:assert/strict';
import { titleFrom, groupChats, createChatStore } from '../web-app/js/chats.js';

test('titleFrom trims, collapses spaces and shortens long text at a word', () => {
  assert.equal(titleFrom('  plan   my day '), 'plan my day');
  assert.equal(titleFrom(''), 'New chat');
  const t = titleFrom('a'.repeat(10) + ' ' + 'word '.repeat(20));
  assert.ok(t.length <= 48 && t.endsWith('…'));
});

const now = new Date(2026, 11, 4, 15, 0);
const at = (d, h = 12) => new Date(2026, 11, d, h).getTime();
const chats = [
  { id: 'a', title: 'Plan my day', updated: at(4), messages: [] },
  { id: 'b', title: 'Kart notes', updated: at(3), messages: [{ text: 'who is coach riley' }] },
  { id: 'c', title: 'Mail', updated: at(1), messages: [] },
  { id: 'd', title: 'Old one', updated: at(4 - 20), messages: [] },
];

test('groupChats: Today / Yesterday / Previous 7 days / Older', () => {
  const g = groupChats(chats, now);
  assert.deepEqual(g.map(x => [x.label, x.chats.map(c => c.id)]), [['Today', ['a']], ['Yesterday', ['b']], ['Previous 7 days', ['c']], ['Older', ['d']]]);
});

test('groupChats: search matches title or message text', () => {
  assert.deepEqual(groupChats(chats, now, 'kart').flatMap(g => g.chats.map(c => c.id)), ['b']);
  assert.deepEqual(groupChats(chats, now, 'riley').flatMap(g => g.chats.map(c => c.id)), ['b']);
  assert.equal(groupChats(chats, now, 'zzz').length, 0);
});

test('store: put / remove / clear persist through kv', async () => {
  const mem = new Map(); const kv = { getKV: async k => mem.get(k), setKV: async (k, v) => mem.set(k, v) };
  const s = createChatStore(kv);
  await s.load();
  await s.put({ id: 'x', title: 'X', updated: 1, messages: [] });
  await s.put({ id: 'x', title: 'X2', updated: 2, messages: [] });
  assert.equal(s.all().length, 1); assert.equal(s.get('x').title, 'X2');
  const s2 = createChatStore(kv); await s2.load(); assert.equal(s2.all().length, 1);
  await s.remove('x'); assert.equal(s.all().length, 0);
});

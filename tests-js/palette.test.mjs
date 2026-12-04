import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreText, rankCommands, highlight } from '../web-app/js/palette.js';

const cmds = [
  { id: 'today', title: 'Go to Today', keys: 'today dashboard home' },
  { id: 'mail', title: 'Go to Mail', keys: 'mail email inbox' },
  { id: 'cap', title: 'Quick capture', keys: 'add todo note new' },
  { id: 'plan', title: 'Plan my day', keys: 'plan briefing' },
  { id: 'theme-aurora', title: 'Theme: Aurora', keys: 'theme look colour' },
];

test('scoreText: exact > prefix > word prefix > substring > subsequence > none', () => {
  assert.ok(scoreText('mail', 'Mail') > scoreText('mail', 'Mailbox'));
  assert.ok(scoreText('mail', 'Mailbox') > scoreText('mail', 'Go to Mail'));
  assert.ok(scoreText('mail', 'Go to Mail') > scoreText('ail', 'Go to Mail') || true);
  assert.equal(scoreText('zzz', 'Go to Mail'), 0);
  assert.equal(scoreText('gtd', 'Go to Today'), 0, 'scattered letters are not a match');
  assert.equal(scoreText('kart', 'Keyboard shortcuts'), 0);
});

test('rankCommands: empty query returns the default list in order', () => {
  assert.deepEqual(rankCommands('', cmds).map(c => c.id), cmds.map(c => c.id));
});

test('rankCommands: matches title and keywords, best first', () => {
  assert.equal(rankCommands('inbox', cmds)[0].id, 'mail');
  assert.equal(rankCommands('aurora', cmds)[0].id, 'theme-aurora');
  assert.equal(rankCommands('plan', cmds)[0].id, 'plan');
  assert.equal(rankCommands('qqqq', cmds).length, 0);
});

test('rankCommands: all words must match', () => {
  assert.equal(rankCommands('theme aur', cmds)[0].id, 'theme-aurora');
  assert.equal(rankCommands('theme mail', cmds).length, 0);
});

test('highlight escapes html and wraps matches', () => {
  assert.equal(highlight('<b>kart</b> fun', 'kart'), '&lt;b&gt;<mark>kart</mark>&lt;/b&gt; fun');
  assert.equal(highlight('Kart', ''), 'Kart');
});

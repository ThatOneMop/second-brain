import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFor } from '../web-app/js/chatcards.js';

test('cardFor picks a to-do card for to-do questions and plans', () => {
  assert.equal(cardFor("What's due today?"), 'todos');
  assert.equal(cardFor('show my to-dos'), 'todos');
  assert.equal(cardFor('plan my day', { kind: 'plan' }), 'todos');
});
test('cardFor picks a mail card for mail questions', () => {
  assert.equal(cardFor('Sort my mail'), 'mail');
  assert.equal(cardFor('which emails need a reply?', { kind: 'mail' }), 'mail');
});
test('cardFor: no card for plain questions, actions or clone', () => {
  assert.equal(cardFor('who is coach riley?'), null);
  assert.equal(cardFor('remind me to buy milk', { kind: 'action' }), null);
  assert.equal(cardFor('what is due', { backend: 'clone' }), null);
});

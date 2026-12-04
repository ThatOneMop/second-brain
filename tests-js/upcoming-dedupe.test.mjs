import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../web-app/js/briefing.js';

test('coming up: a line with two dates lists each sentence once, not the whole line twice', () => {
  const docs = [{ id: 'a', title: 'n', source: 'Note', para: 'Areas', area: 'School',
    text: 'The end-of-year concert is on 15 December 2026 in the hall. Holidays start 18 December 2026.' }];
  const up = build(docs, { today: new Date('2026-12-04') }).upcoming;
  assert.equal(up.length, 2);
  assert.equal(up.filter(u => /concert/.test(u.text)).length, 1);
  assert.match(up[0].text, /^The end-of-year concert/);
  assert.equal(up[1].text, 'Holidays start 18 December 2026.');
});

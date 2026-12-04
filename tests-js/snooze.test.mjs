import test from 'node:test';
import assert from 'node:assert/strict';
import { todos, grouped, BUCKETS } from '../web-app/js/cos.js';
import { snoozeDate } from '../web-app/js/snooze.js';

const today = new Date(2026, 11, 4);   // Friday 4 Dec 2026
const docs = [{ id: 'n1', title: 'Notes', source: 'Notes', created: '2026-11-20', text: '' }];
const brief = { tasks: [{ id: 'n1', text: 'Fix the kart by Monday', area: 'Moto' }, { id: 'n1', text: 'Buy goggles', area: 'Swim' }] };

test('snoozeDate: tomorrow and next Monday', () => {
  assert.equal(snoozeDate('tomorrow', today), '2026-12-05');
  assert.equal(snoozeDate('week', today), '2026-12-07');            // Friday -> next Monday
  assert.equal(snoozeDate('week', new Date(2026, 11, 7)), '2026-12-14'); // Monday -> the Monday after
  assert.equal(snoozeDate('week', new Date(2026, 11, 6)), '2026-12-07'); // Sunday -> tomorrow's Monday
});

test('a snoozed to-do leaves Overdue and sits in Snoozed until its date', () => {
  const base = todos(brief, docs, {}, today);
  const tid = base[0].tid;
  assert.equal(base[0].bucket, 'overdue');
  const st = { [tid]: { snooze: '2026-12-07' } };
  const it = todos(brief, docs, st, today);
  assert.equal(it[0].bucket, 'snoozed');
  assert.equal(it[0].snooze, '2026-12-07');
  assert.equal(it[0].due, base[0].due, 'original due date is kept');
  const g = grouped(it);
  assert.equal(g.overdue.length, 0);
  assert.equal(g.snoozed.length, 1);
  assert.ok(BUCKETS.some(([k]) => k === 'snoozed'));
});

test('a snooze that has arrived (today or earlier) expires', () => {
  const tid = todos(brief, docs, {}, today)[0].tid;
  for (const s of ['2026-12-04', '2026-12-01']) {
    const it = todos(brief, docs, { [tid]: { snooze: s } }, today);
    assert.equal(it[0].bucket, 'overdue');
    assert.equal(it[0].snooze, '');
  }
});

test('done wins over snoozed', () => {
  const tid = todos(brief, docs, {}, today)[0].tid;
  const it = todos(brief, docs, { [tid]: { snooze: '2026-12-09', done: true } }, today);
  assert.equal(it[0].bucket, 'done');
});

import { parseAuDate, formatAuDate } from '../web-app/js/snooze.js';
test('parseAuDate reads day/month/year and rejects impossible dates', () => {
  assert.equal(parseAuDate('5/12/2026'), '2026-12-05');
  assert.equal(parseAuDate('05-12-26'), '2026-12-05');
  assert.equal(parseAuDate('31/02/2026'), '');
  assert.equal(parseAuDate('12/13/2026'), '');
  assert.equal(parseAuDate('hello'), '');
  assert.equal(formatAuDate('2026-12-05'), '05/12/2026');
});

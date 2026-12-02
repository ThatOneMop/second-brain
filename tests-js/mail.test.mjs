import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage, decodeWords, htmlToText, stripQuoted, mboxMessages, threadMessages, threadDoc } from '../web-app/js/mail-parse.js';

const crlf = s => s.replace(/\r?\n/g, '\r\n');
const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const latin1 = s => Buffer.from(s, 'latin1').toString('latin1');

test('encoded words: B and Q, utf-8 and iso-8859-1, adjacent words joined', () => {
  assert.equal(decodeWords('=?UTF-8?B?' + b64('Swim carnival 🏊') + '?='), 'Swim carnival 🏊');
  assert.equal(decodeWords('=?iso-8859-1?Q?Caf=E9_night?= =?iso-8859-1?Q?_on_Friday?='), 'Café night on Friday');
  assert.equal(decodeWords('Plain subject'), 'Plain subject');
});

test('headers: folding, from name/address, date to ISO, references, gmail labels', () => {
  const m = parseMessage(crlf(`Message-ID: <a1@school.example>
In-Reply-To: <a0@school.example>
References: <z9@school.example>
 <a0@school.example>
From: "Patel, Anita" <a.patel@school.example>
To: Sam <sam@home.example>, other@home.example
Subject: Science excursion
 permission note
Date: Tue, 1 Dec 2026 09:15:00 +1100
X-Gmail-Labels: Inbox,Important,Category Updates
Content-Type: text/plain; charset=utf-8

Hi Sam,
Please bring the signed permission note by Friday.
`));
  assert.equal(m.subject, 'Science excursion permission note');
  assert.deepEqual(m.from, { name: 'Anita Patel', addr: 'a.patel@school.example' });
  assert.equal(m.to.length, 2); assert.equal(m.to[0].addr, 'sam@home.example');
  assert.equal(m.date, '2026-11-30T22:15:00.000Z');
  assert.equal(m.messageId, 'a1@school.example'); assert.equal(m.inReplyTo, 'a0@school.example');
  assert.deepEqual(m.references, ['z9@school.example', 'a0@school.example']);
  assert.deepEqual(m.labels, ['Inbox', 'Important', 'Category Updates']);
  assert.match(m.text, /permission note by Friday/);
});

test('multipart/alternative prefers text/plain; html-only becomes text; attachments listed by name', () => {
  const m = parseMessage(crlf(`From: Club <news@club.example>
Subject: Results
Content-Type: multipart/mixed; boundary="OUT"

--OUT
Content-Type: multipart/alternative; boundary=ALT

--ALT
Content-Type: text/plain; charset=utf-8

Plain version wins.
--ALT
Content-Type: text/html; charset=utf-8

<p>HTML version</p>
--ALT--
--OUT
Content-Type: application/pdf; name="results.pdf"
Content-Disposition: attachment; filename*=UTF-8''race%20results.pdf
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--OUT--
`));
  assert.match(m.text, /Plain version wins/); assert.doesNotMatch(m.text, /HTML version/);
  assert.deepEqual(m.attachments.map(a => a.name), ['race results.pdf']);
  const h = parseMessage(crlf(`From: Shop <deals@shop.example>
Subject: Sale
Content-Type: text/html; charset=utf-8
Content-Transfer-Encoding: base64

${b64('<html><head><style>p{color:red}</style></head><body><h1>Big sale</h1><p>40% off&nbsp;helmets &amp; gloves</p><a href="https://shop.example/u">Unsubscribe</a></body></html>')}
`));
  assert.match(h.text, /Big sale/); assert.match(h.text, /40% off helmets & gloves/); assert.doesNotMatch(h.text, /color:red/);
});

test('quoted-printable with soft line breaks in iso-8859-1', () => {
  const raw = latin1(crlf(`From: a@b.example
Subject: QP
Content-Type: text/plain; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

The caf=E9 is open late on Friday and this line is long enough to wrap so it =
continues here.
`));
  const m = parseMessage(raw);
  assert.match(m.text, /The café is open late on Friday and this line is long enough to wrap so it continues here\./);
});

test('htmlToText keeps line structure and decodes entities', () => {
  assert.equal(htmlToText('<div>One<br>Two</div><ul><li>A</li><li>B</li></ul><p>&quot;Hi&quot; &#39;x&#39; &#x1F600;</p>').trim(), 'One\nTwo\n- A\n- B\n"Hi" \'x\' 😀');
});

test('stripQuoted drops quoted replies, "On … wrote:", Outlook headers and signatures', () => {
  const t = stripQuoted(`Yes, Saturday works.\n\nThanks\nSam\n-- \nSent from my phone\n\nOn Tue, 1 Dec 2026 at 9:15 am, Coach <c@x.example> wrote:\n> Can you come Saturday?\n> Thanks`);
  assert.equal(t.trim(), 'Yes, Saturday works.\n\nThanks\nSam');
  assert.equal(stripQuoted('Sounds good.\n\nFrom: Coach Riley\nSent: Tuesday\nTo: Sam\nSubject: Re: x\n\nold text').trim(), 'Sounds good.');
});

async function* chunks(s, n = 7) { const b = Buffer.from(s, 'latin1'); for (let i = 0; i < b.length; i += n) yield new Uint8Array(b.subarray(i, i + n)); }
const MBOX = `From 1234@xxx Mon Nov 30 10:00:00 +0000 2026
From: Coach Riley <riley@moto.example>
Subject: Saturday session
Message-ID: <m1@moto.example>
Date: Mon, 30 Nov 2026 10:00:00 +1100

Can you come at 8am on Saturday?
>From the track: bring water.

From 1235@xxx Mon Nov 30 12:00:00 +0000 2026
From: Sam <sam@home.example>
Subject: Re: Saturday session
Message-ID: <m2@home.example>
In-Reply-To: <m1@moto.example>
Date: Mon, 30 Nov 2026 12:00:00 +1100

Yes, see you there.

From 1236@xxx Mon Nov 30 13:00:00 +0000 2026
From: Coach Riley <riley@moto.example>
Subject: RE: Saturday session
Date: Mon, 30 Nov 2026 13:00:00 +1100

Great. Bring your gloves.

From 1237@xxx Tue Dec 01 13:00:00 +0000 2026
From: Old <old@x.example>
Subject: Ancient
Date: Tue, 1 Dec 2020 13:00:00 +1100
X-Gmail-Labels: Inbox

Very old mail.

From 1238@xxx Tue Dec 01 13:00:00 +0000 2026
From: Bin <bin@x.example>
Subject: Deleted
Date: Tue, 1 Dec 2026 13:00:00 +1100
X-Gmail-Labels: Trash

In the bin.
`;

test('mbox: splits on From lines across tiny chunks and unescapes >From', async () => {
  const msgs = []; for await (const m of mboxMessages(chunks(crlf(MBOX)))) msgs.push(parseMessage(m));
  assert.equal(msgs.length, 5);
  assert.match(msgs[0].text, /^From the track: bring water\./m);
  assert.equal(msgs[2].subject, 'RE: Saturday session');
});

test('threads by In-Reply-To and by subject; since filter; Trash skipped; doc shape', async () => {
  const msgs = []; for await (const m of mboxMessages(chunks(MBOX, 64))) msgs.push(parseMessage(m));
  const th = threadMessages(msgs, { since: '2025-12-01', me: ['sam@home.example'] });
  assert.equal(th.length, 1);
  assert.equal(th[0].messages.length, 3);
  const d = threadDoc(th[0], { me: ['sam@home.example'] });
  assert.equal(d.source, 'Email'); assert.equal(d.title, 'Saturday session');
  assert.match(d.extId, /^mail:/);
  assert.equal(d.mail.count, 3); assert.equal(d.mail.from.addr, 'riley@moto.example');
  assert.equal(d.mail.latest.from.addr, 'riley@moto.example');
  assert.equal(d.created.slice(0, 10), '2026-11-30');
  assert.match(d.text, /Bring your gloves/);
});

// ---------- importer integration ----------
import { readFileSync } from 'node:fs';
import { importFiles } from '../web-app/js/importers.js';
import { makeZip } from '../web-app/js/zip.js';
const EX = new URL('../examples/demo-mail/', import.meta.url).pathname;
const exFiles = () => [{ name: 'example-mailbox.mbox', bytes: readFileSync(EX + 'example-mailbox.mbox') }, { name: 'example-permission-note.eml', bytes: readFileSync(EX + 'example-permission-note.eml') }];
const NOW = new Date('2026-12-02T12:00:00+11:00');

test('import: mbox + eml become email threads (eml joins its thread), sent mail tells who "me" is', async () => {
  const { docs, report } = await importFiles(exFiles(), () => {}, { mail: { now: NOW } });
  const mail = docs.filter(d => d.source === 'Email');
  assert.ok(mail.length >= 18, `threads: ${mail.length}`);
  const sci = mail.find(d => /permission note/i.test(d.title));
  assert.equal(sci.mail.count, 2); assert.deepEqual(sci.mail.messages[1].attachments, ['permission-note.pdf']);
  const tut = mail.find(d => /tutor/i.test(d.title));
  assert.equal(tut.mail.count, 3); assert.equal(tut.mail.fromMeLast, true);
  assert.ok(report.some(r => r.as === 'Email'), JSON.stringify(report));
  const cafe = mail.find(d => /Science café/.test(d.title)); assert.match(cafe.text, /Bienvenue/);
  const rc = mail.find(d => /receipt from Game Store/i.test(d.title)); assert.match(rc.text, /Total: \$4\.99/);
});

test('import: Gmail Takeout zip, unknown-extension mbox sniffed, since filter, empty mbox error', async () => {
  const mbox = readFileSync(EX + 'example-mailbox.mbox');
  const zip = makeZip([{ name: 'Takeout/Mail/All mail Including Spam and Trash.mbox', data: new Uint8Array(mbox) }]);
  const a = await importFiles([{ name: 'takeout-20261202.zip', bytes: zip }], () => {}, { mail: { now: NOW } });
  assert.ok(a.docs.filter(d => d.source === 'Email').length >= 17);
  const b = await importFiles([{ name: 'Inbox', bytes: mbox }], () => {}, { mail: { now: NOW } });
  assert.ok(b.docs.filter(d => d.source === 'Email').length >= 17, JSON.stringify(b.report));
  const c = await importFiles([{ name: 'x.mbox', bytes: mbox }], () => {}, { mail: { now: new Date('2028-06-01'), sinceMonths: 12 } });
  assert.equal(c.docs.length, 0); assert.ok(c.report.some(r => /older than/.test(r.skipped || '')), JSON.stringify(c.report));
  const e = await importFiles([{ name: 'empty.mbox', text: 'hello there, not mail' }], () => {}, {});
  assert.ok(e.report.some(r => /mbox/i.test(r.skipped || '')), JSON.stringify(e.report));
});

test('store: keeps the mail field, emails never count toward the free note limit, re-import keeps your sorting', async () => {
  const { Store } = await import('../web-app/js/db.js');
  const s = Store.memory();
  const mk = (i, extra = {}) => ({ title: 'Thread ' + i, source: 'Email', text: 'hello ' + i, extId: 'mail:k' + i, mail: { key: 'k' + i, count: 1, messages: [{ text: 'hello ' + i }] }, ...extra });
  const r = await s.addDocs([mk(1), mk(2), { title: 'Note', source: 'Notes', text: 'a note' }, { title: 'Note 2', source: 'Notes', text: 'another' }], { limit: 1 });
  assert.equal(r.added, 3); assert.equal(r.overLimit, 1);
  assert.equal(s.docs.find(d => d.title === 'Thread 1').mail.key, 'k1');
  await s.updateDoc(s.docs.find(d => d.title === 'Thread 1').id, { mail: { ...s.docs.find(d => d.title === 'Thread 1').mail, userCat: 'School', actionDone: true } });
  const r2 = await s.addDocs([mk(1, { text: 'hello 1 and a newer reply', mail: { key: 'k1', count: 2, messages: [{ text: 'hello 1' }, { text: 'newer reply' }] } })]);
  assert.equal(r2.updated, 1);
  const t1 = s.docs.find(d => d.title === 'Thread 1');
  assert.equal(t1.mail.count, 2); assert.equal(t1.mail.userCat, 'School');
  assert.equal(t1.mail.actionDone, undefined, 'a new reply in the thread brings it back to "needs you"');
});

// Builds web-app/examples/example-backup.json from examples/demo-notes and examples/demo-mail (EXAMPLE DATA only).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { importFiles } from '../web-app/js/importers.js';
import { Store } from '../web-app/js/db.js';
const dir = new URL('../examples/demo-notes/', import.meta.url);
const files = readdirSync(dir).map(n => ({ name: 'example/' + n, bytes: new Uint8Array(readFileSync(new URL(n, dir))) }));
const { docs } = await importFiles(files);
const mdir = new URL('../examples/demo-mail/', import.meta.url);
const mfiles = readdirSync(mdir).map(n => ({ name: 'example/' + n, bytes: new Uint8Array(readFileSync(new URL(n, mdir))) }));
const mail = (await importFiles(mfiles, () => {}, { mail: { now: new Date('2026-12-02T12:00:00+11:00'), sinceMonths: 0, me: ['sam@home.example'] } })).docs;
docs.push(...mail);
const s = Store.memory(); await s.saveSettings({ customAreas: { 'Game Dev': ['rocket kart'] } }); await s.addDocs(docs.map(d => ({ ...d, added: '2026-12-02T00:00:00.000Z' })));
const b = s.backup(); b.exported = '2026-12-02T00:00:00.000Z'; b.note = 'EXAMPLE DATA — made up for trying the app'; b.settings = { ownerName: '', customAreas: { 'Game Dev': ['rocket kart'] } };
writeFileSync(new URL('../web-app/examples/example-backup.json', import.meta.url), JSON.stringify(b, null, 1));
console.log('example docs:', b.docs.length);

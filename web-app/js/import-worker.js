// Runs imports off the main thread so the page stays smooth while big exports are read.
import { importFiles } from './importers.js';
self.onmessage = async (e) => {
  let pending = [];
  const flush = () => { if (pending.length) { self.postMessage({ type: 'docs', docs: pending }); pending = []; } };
  try {
    const { report } = await importFiles(e.data.files, (text, frac) => self.postMessage({ type: 'progress', text, frac }),
      { mail: e.data.mail, onDocs: ds => { pending.push(...ds); if (pending.length >= 300) flush(); } });
    flush(); self.postMessage({ type: 'done', report });
  } catch (err) { flush(); self.postMessage({ type: 'error', message: err.message }); }
};

// Big-file import helpers: a zip reader that works on a File/Blob without loading it all (zip64 too),
// and a streaming JSON splitter that hands over one conversation at a time.
const td = new TextDecoder();
export class ImportError extends Error {}
const slice = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());

// A "source" is anything we can read as a stream or as text: a File/Blob, or a file inside a zip.
export function blobSource(blob) { return { size: blob.size, stream: async () => blob.stream(), text: () => blob.text(), blob: async () => blob }; }

export async function isZipSource(src) {
  if (src.size < 4) return false;
  const r = (await src.stream()).getReader(); const { value } = await r.read(); r.cancel().catch(() => {});
  return !!value && value[0] === 0x50 && value[1] === 0x4b && (value[2] === 3 || value[2] === 5);
}

export async function listZipBlob(blob) {
  const tailLen = Math.min(blob.size, 65557 + 20);
  const tail = await slice(blob, blob.size - tailLen, blob.size), dv = new DataView(tail.buffer);
  let e = -1; for (let i = tail.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new ImportError('This zip file is damaged or only partly downloaded — try downloading it again.');
  let count = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {   // zip64 (big exports)
    const loc = e - 20;
    if (loc < 0 || dv.getUint32(loc, true) !== 0x07064b50) throw new ImportError('This zip file is damaged (zip64 record missing).');
    const off = Number(dv.getBigUint64(loc + 8, true)), r = await slice(blob, off, off + 56), d2 = new DataView(r.buffer);
    if (d2.getUint32(0, true) !== 0x06064b50) throw new ImportError('This zip file is damaged (zip64 directory missing).');
    count = Number(d2.getBigUint64(32, true)); cdSize = Number(d2.getBigUint64(40, true)); cdOff = Number(d2.getBigUint64(48, true));
  }
  if (cdOff + cdSize > blob.size) throw new ImportError('This zip file is incomplete — the download probably stopped early. Download it again.');
  const cd = await slice(blob, cdOff, cdOff + cdSize), c = new DataView(cd.buffer), out = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n++) {
    if (c.getUint32(p, true) !== 0x02014b50) break;
    const flags = c.getUint16(p + 8, true), method = c.getUint16(p + 10, true);
    let csize = c.getUint32(p + 20, true), usize = c.getUint32(p + 24, true), local = c.getUint32(p + 42, true);
    const nlen = c.getUint16(p + 28, true), elen = c.getUint16(p + 30, true), clen = c.getUint16(p + 32, true);
    const name = td.decode(cd.subarray(p + 46, p + 46 + nlen));
    let q = p + 46 + nlen; const qe = q + elen;
    while (q + 4 <= qe) {   // zip64 sizes/offsets live in the "extra" field
      const id = c.getUint16(q, true), sz = c.getUint16(q + 2, true);
      if (id === 1) { let r = q + 4; if (usize === 0xffffffff) { usize = Number(c.getBigUint64(r, true)); r += 8; } if (csize === 0xffffffff) { csize = Number(c.getBigUint64(r, true)); r += 8; } if (local === 0xffffffff) local = Number(c.getBigUint64(r, true)); }
      q += 4 + sz;
    }
    p = qe + clen;
    if (name.endsWith('/')) continue;
    const entry = { name, size: usize, csize, method, encrypted: !!(flags & 1) };
    entry.stream = async () => {
      if (entry.encrypted) throw new ImportError('This zip is password-protected. Unzip it on your computer first, then import the files inside.');
      const lh = await slice(blob, local, local + 30), l = new DataView(lh.buffer);
      if (l.getUint32(0, true) !== 0x04034b50) throw new ImportError('This zip file is damaged — try downloading it again.');
      const start = local + 30 + l.getUint16(26, true) + l.getUint16(28, true);
      const raw = blob.slice(start, start + csize).stream();
      if (method === 0) return raw;
      if (method === 8) return raw.pipeThrough(new DecompressionStream('deflate-raw'));
      throw new ImportError(`This zip uses a compression type (${method}) the app can't read. Unzip it first, then import the files inside.`);
    };
    entry.text = async () => new Response(await entry.stream()).text();
    entry.blob = async () => new Response(await entry.stream()).blob();
    out.push(entry);
  }
  return out;
}

// Streams a JSON file and yields {key, value} for each element of its main arrays:
// the top-level array (key = null), or every array-valued key of a top-level object (e.g. {"conversations": [...]}).
// Other top-level values come once as {key, value, single: true} (skipped when huge).
export async function* jsonItems(byteStream, onChars = () => {}) {
  const reader = byteStream.pipeThrough(new TextDecoderStream()).getReader();
  let top = null, depth = 0, inStr = false, esc = false, total = 0;
  let capturing = false, capDepth = 0, capParts = [], capStart = 0, capSingle = false;
  let key = null, keyParts = null, keyStart = 0, lastKey = null, wantValue = false, inArr = false;
  const ready = [];
  for (;;) {
    const { value: s, done } = await reader.read();
    if (done) break;
    const finish = (i) => { capParts.push(s.slice(capStart, i)); ready.push({ key: top === '[' ? null : key, txt: capParts.join(''), single: capSingle, at: total + i }); capturing = false; capParts = []; };
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (ch === 92) esc = true;
        else if (ch === 34) { inStr = false; if (keyParts) { keyParts.push(s.slice(keyStart, i)); lastKey = keyParts.join(''); keyParts = null; } }
        continue;
      }
      if (ch <= 32) continue;
      if (!top) {
        if (ch === 91 || ch === 123) { top = ch === 91 ? '[' : '{'; depth = 1; continue; }
        if (ch === 0xfeff) continue;
        throw new ImportError('This file is not JSON.');
      }
      const elemLevel = top === '[' ? 1 : inArr ? 2 : -1;
      if (!capturing) {
        if (depth === elemLevel && ch !== 44 && ch !== 93) { capturing = true; capDepth = depth; capStart = i; capSingle = false; }
        else if (top === '{' && depth === 1 && wantValue) {
          wantValue = false; key = lastKey;
          if (ch === 91) { inArr = true; depth = 2; continue; }
          capturing = true; capDepth = 1; capStart = i; capSingle = true;
        }
      }
      if (ch === 34) { inStr = true; if (top === '{' && depth === 1 && !capturing) { keyParts = []; keyStart = i + 1; } continue; }
      if (ch === 58 && top === '{' && depth === 1 && !capturing) { wantValue = true; continue; }
      if (ch === 91 || ch === 123) { depth++; continue; }
      if (ch === 93 || ch === 125) {
        if (capturing && depth === capDepth) finish(i);
        depth--;
        if (top === '{' && inArr && depth === 1) inArr = false;
        continue;
      }
      if (ch === 44 && capturing && depth === capDepth) finish(i);
    }
    if (capturing) { capParts.push(s.slice(capStart)); capStart = 0; }
    if (keyParts) { keyParts.push(s.slice(keyStart)); keyStart = 0; }
    total += s.length; onChars(total);
    while (ready.length) {
      const r = ready.shift(), txt = r.txt.trim();
      if (!txt || (r.single && txt.length > 2e6)) continue;
      let v; try { v = JSON.parse(txt); } catch { throw new ImportError(`The file stops making sense around character ${r.at.toLocaleString('en-AU')} — it may be damaged or only partly downloaded.`); }
      yield { key: r.key, value: v, single: r.single };
    }
  }
  if (!top) throw new ImportError('This file is empty.');
  if (depth !== 0 || inStr) throw new ImportError('The file ends too early — it was probably only partly downloaded. Download the export again.');
}

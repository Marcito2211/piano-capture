/* Keeps every recording twice: in the browser, and as files in a folder on the laptop. */
(function (root) {
'use strict';
let db = null, dir = null, line = Promise.resolve();
const wrap = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
function open() {
  return new Promise((ok, no) => {
    const q = indexedDB.open('piano-capture', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('recs', { keyPath: 'id' }); q.result.createObjectStore('misc'); };
    q.onsuccess = () => { db = q.result; ok(); }; q.onerror = () => no(q.error); q.onblocked = () => no(new Error('blocked'));
  });
}
const get = k => wrap(db.transaction('misc').objectStore('misc').get(k));
function write(fn) { return new Promise((ok, no) => { const t = db.transaction(['recs', 'misc'], 'readwrite', { durability: 'strict' }); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('not saved')); fn(t.objectStore('recs'), t.objectStore('misc')); }); }
const all = () => wrap(db.transaction('recs').objectStore('recs').getAll());
/* Saving a finished recording and clearing its crash copy happen together or not at all */
const put = (rec, endsDraft) => write((r, m) => { r.put(rec); if (endsDraft) m.delete('draft'); });
const setDraft = d => write((r, m) => { d ? m.put(d, 'draft') : m.delete('draft'); });

/* ---- the folder ---- */
const p2 = n => String(n).padStart(2, '0');
const stamp = at => { const d = new Date(at); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.${p2(d.getSeconds())}`; };
const clean = s => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '');
const base = rec => stamp(rec.at) + (clean(rec.song) ? ' ' + clean(rec.song) : '');
const queue = f => { const p = line.then(f); line = p.catch(() => { }); return p; };
const BIN = 'Deleted', bin = make => dir.getDirectoryHandle(BIN, { create: !!make });
async function writeFile(dir, name, bytes) {
  const h = await dir.getFileHandle(name, { create: true }), w = await h.createWritable(); await w.write(bytes); await w.close();
  const back = new Uint8Array(await (await h.getFile()).arrayBuffer()); // read it back, so "saved" means saved
  if (back.length !== bytes.length || back.some((x, i) => x !== bytes[i])) throw new Error('The file did not match');
}
const sidecar = r => new TextEncoder().encode(JSON.stringify({ tool: 'piano-capture', id: r.id, at: r.at, song: r.song, note: r.note, len: r.len, notes: r.notes, ...(r.cut && { cut: r.cut }) }, null, 2));
/* Writes the new files first and only then removes the ones under the old name or in the old place. Deleted recordings live in a folder called Deleted. */
const toFolder = rec => queue(async () => {
  if (!dir) throw new Error('no folder');
  const b = base(rec), to = rec.gone ? await bin(true) : dir;
  await writeFile(to, b + '.mid', root.MidiFile.encode(rec.ev, rec.song, rec.len)); await writeFile(to, b + '.json', sidecar(rec));
  if (rec.file && (rec.file !== b || !!rec.inBin !== !!rec.gone)) { const from = rec.inBin ? await bin().catch(() => null) : dir; if (from) for (const x of ['.mid', '.json']) await from.removeEntry(rec.file + x).catch(() => { }); }
  return b;
});
async function folderState() {
  if (!root.showDirectoryPicker) return 'none';
  if (!dir) dir = await get('dir') || null; if (!dir) return 'pick';
  return dir.queryPermission ? (await dir.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'ok' : 'ask' : 'ok';
}
const askFolder = async () => (await dir.requestPermission({ mode: 'readwrite' })) === 'granted';
async function pickFolder() { const d = await root.showDirectoryPicker({ id: 'piano-capture', mode: 'readwrite', startIn: 'documents' }); await write((r, m) => m.put(d, 'dir')); dir = d; }
const list = async d => { const m = new Map(); for await (const [n, h] of d.entries()) if (h.kind === 'file' && /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d.*\.mid$/.test(n)) m.set(n, h); return m; };
/* Finds recordings that are in the folder but not in the browser, so the cards come back if the browser is cleared.
   A deleted recording whose file he has removed from the Deleted folder is forgotten here too. */
const fromFolder = have => queue(async () => {
  const main = await list(dir); let old = null, oldFiles = new Map(); try { old = await bin(); } catch (e) { if (e.name !== 'NotFoundError') throw e; } if (old) oldFiles = await list(old);
  const erased = have.filter(r => r.gone && r.inBin && !r.dirty && r.file && !oldFiles.has(r.file + '.mid')); for (const r of erased) await write(s => s.delete(r.id));
  have = have.filter(r => !erased.includes(r)); const ids = new Set(have.map(r => r.id)), names = new Set(have.map(r => stamp(r.at))), out = [];
  for (const [d, files] of [[dir, main], [old, oldFiles]]) for (const [n, h] of files) {
    if (names.has(n.slice(0, 19))) continue; const m = root.MidiFile.decode(new Uint8Array(await (await h.getFile()).arrayBuffer())); if (!m || !m.ev.length) continue;
    const b = n.slice(0, -4); let s = null; try { s = JSON.parse(await (await (await d.getFileHandle(b + '.json')).getFile()).text()); } catch (e) { }
    const [y, mo, da, hh, mm, ss] = n.slice(0, 19).split(/[- .]/).map(Number), ok = s && s.tool === 'piano-capture' && typeof s.id === 'string', id = ok ? s.id : 'f' + n.slice(0, 19);
    if (ids.has(id)) continue; ids.add(id); names.add(n.slice(0, 19));
    out.push({ id, at: ok && Number.isFinite(s.at) ? s.at : +new Date(y, mo - 1, da, hh, mm, ss), song: ok ? String(s.song || '') : clean(n.slice(19, -4)), note: ok ? String(s.note || '') : '', len: m.len, notes: m.ev.filter(root.TapeKit.isOn).length, ev: m.ev, file: b, ...(ok && Number.isFinite(s.cut) && { cut: s.cut }), ...(d === old && { gone: Date.now(), inBin: true }) });
  }
  for (const r of out) await put(r); return { found: out, erased };
});
root.Store = { open, all, put, setDraft, get, toFolder, folderState, askFolder, pickFolder, fromFolder, stamp, folderName: () => dir ? dir.name : '' };
})(window);

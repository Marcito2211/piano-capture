/* The screen: live view, recording, naming and cards. */
(function () {
'use strict';
const $ = s => document.querySelector(s), S = window.Store, P = window.Piano, { Tape, isOn, isOff } = window.TapeKit, KEEP = 120000;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mins = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const long = r => mins(Math.max(1000, r.len));
const when = at => { const d = new Date(at), t = d.toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' }), day = x => new Date(x).setHours(0, 0, 0, 0), ago = Math.round((day(Date.now()) - day(at)) / 864e5); return (ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })) + ', ' + t; };
let toastT = 0; const toast = s => { $('#toast').textContent = s; clearTimeout(toastT); toastT = setTimeout(() => { $('#toast').textContent = ''; }, 7000); };

/* ---------- live view ---------- */
const held = new Set(), ringing = new Set(), pedals = new Set(), keyEl = {};
(function build() {
  const box = $('#keys'); let w = 0;
  for (let n = 21; n <= 108; n++) { const black = [1, 3, 6, 8, 10].includes(n % 12), e = document.createElement(black ? 'u' : 'b'); if (black) e.style.left = w / 52 * 100 + '%'; else w++; box.append(e); keyEl[n] = e; }
})();
let drawT = 0, lit = new Set();
function draw() {
  drawT = 0; const h = [...held], r = [...ringing], c = window.Chords.live(h, r), all = [...new Set([...h, ...r])].sort((a, b) => a - b);
  for (const n of lit) if (!held.has(n) && !ringing.has(n) && keyEl[n]) { keyEl[n].className = ''; keyEl[n].textContent = ''; }
  lit = new Set(all); for (const n of all) if (keyEl[n]) { keyEl[n].className = held.has(n) ? 'down' : 'ring'; keyEl[n].textContent = held.has(n) ? window.Chords.label(n, c) : ''; }
  const ch = $('#chord');
  if (c) { ch.textContent = c.name; ch.className = c.name.length > 6 ? 'long' : ''; } else if (all.length > 2) ch.textContent = ''; else ch.classList.add('past'); // the last chord stays, faded, between chords
  $('#notes').textContent = [...new Set(all.map(n => window.Chords.label(n, c)))].join(' ');
}
const redraw = () => { if (!drawT) drawT = setTimeout(draw, 35); };
function show(e) {
  const n = e[2], ch = e[1] & 15;
  if (isOn(e)) { held.add(n); ringing.delete(n); } else if (isOff(e)) { if (held.delete(n) && pedals.size) ringing.add(n); }
  else if ((e[1] & 0xF0) === 0xB0 && n === 64) { if (e[3] >= 64) pedals.add(ch); else { pedals.delete(ch); if (!pedals.size) ringing.clear(); } } else return;
  redraw();
}
const clearLive = () => { held.clear(); ringing.clear(); pedals.clear(); redraw(); };

/* ---------- listening ---------- */
const tape = Tape(); let rec = null, kept = 0, recs = [];
P.on(e => { if (P.playing) return; /* never record our own playback */ tape.add(e); show(e); }, was => {
  const { state, name, heard } = P.st, el = $('#status');
  if (state !== 'ok') { letGo(); if (rec) { stopRec(); toast('The piano disconnected. Everything up to then has been kept.'); } }
  el.className = state === 'ok' ? (heard ? 'ok' : '') : state === 'wait' ? '' : 'bad';
  el.lastElementChild.textContent = {
    wait: 'Looking for the piano', ok: heard ? `${name} connected` : `Found ${name}. Play a note to check it. If nothing lights up, close LYNX, then try again.`,
    missing: "Can't see the piano. Check it's on and the USB cable is in, and close LYNX.", busy: 'Another program is using the piano. Close LYNX, then try again.',
    blocked: 'The browser is blocking the piano. Click the icon beside the web address, allow MIDI, then try again.', none: "This browser can't connect to a piano. Open this page in Chrome or Edge on the laptop.",
  }[state];
  $('#retry').hidden = state === 'wait' || state === 'none' || heard; buttons();
});
/* Closes off any key or pedal that's down, because we stop hearing it */
function letGo() { const t = performance.now(); for (const n of held) tape.add([t, 0x80, n, 0]); for (const c of pedals) tape.add([t, 0xB0 | c, 64, 0]); clearLive(); }
$('#retry').onclick = () => location.reload();
function buttons() {
  const from = Math.max(kept, performance.now() - KEEP); $('#keep').hidden = !!rec; $('#keep').disabled = !tape.notesSince(from);
  $('#rec').disabled = !ready || P.st.state !== 'ok'; $('#rec span').textContent = rec ? 'Stop' : 'Record'; $('#clock').hidden = !rec; document.body.classList.toggle('recording', !!rec);
}
let ready = false, lastDraft = 0;
setInterval(() => {
  const now = performance.now(); if (!rec) tape.trim(now - KEEP); else {
    $('#clock').textContent = mins(now - rec.from);
    if (now - lastDraft > 2000) { lastDraft = now; const c = tape.cut(rec.from, now); if (c) S.setDraft({ at: Date.now(), ...c }).then(() => { draftBad = false; }, () => { draftBad = true; }).then(banners); }
  }
  buttons();
}, 250);
$('#rec').onclick = () => { if (rec) return stopRec(); P.stop(); closeAsk(true); rec = { from: performance.now() }; lastDraft = rec.from; $('#clock').textContent = '0:00'; buttons(); };
function stopRec() { const from = rec.from, to = performance.now(); rec = null; finish(tape.cut(from, to), to); }
$('#keep').onclick = () => { const to = performance.now(); P.stop(); closeAsk(true); finish(tape.cut(Math.max(kept, to - KEEP), to), to); };
function finish(c, to) {
  if (!c) { S.setDraft(null).catch(() => { }); buttons(); return toast('No notes were played, so there was nothing to save.'); }
  kept = to; const r = make(c, Date.now()); save(r, true); openAsk(r, true); buttons();
}
function make(c, at) { while (recs.some(r => S.stamp(r.at) === S.stamp(at))) at += 1000; return { id: at.toString(36) + Math.random().toString(36).slice(2, 8), at, song: '', note: '', len: c.len, notes: c.notes, ev: c.ev, file: '', dirty: true }; }

/* ---------- saving ---------- */
let folder = 'pick', draftBad = false; const lost = new Set(), failed = new Set(), busy = new Set();
async function save(r, endsDraft) {
  r.dirty = true; if (!recs.includes(r)) recs.push(r); cards();
  try { await S.put(r, endsDraft); lost.delete(r); } catch (e) { lost.add(r); }
  await sync(r); banners();
}
async function sync(r) {
  if (folder !== 'ok') return; if (busy.has(r)) { r.again = true; return; } busy.add(r);
  do {
    delete r.again; const song = r.song, note = r.note;
    try { r.file = await S.toFolder({ ...r }); r.dirty = r.song !== song || r.note !== note; failed.delete(r); try { await S.put(r); lost.delete(r); } catch (e) { lost.add(r); } }
    catch (e) { failed.add(r); break; }
  } while (r.dirty);
  busy.delete(r); delete r.again; cards(); banners();
}
async function useFolder() {
  try { folder = await S.folderState(); } catch (e) { folder = 'pick'; } banners(); if (folder !== 'ok') return;
  for (const r of recs.filter(r => r.dirty)) await sync(r);
  try { const back = await S.fromFolder(recs); if (back.length) { recs.push(...back); cards(); toast(back.length === 1 ? 'Found 1 more recording in your folder.' : `Found ${back.length} more recordings in your folder.`); } } catch (e) { toast("Couldn't look through your folder."); }
}
const banner = (id, text, button) => `<div><p>${esc(text)}</p>${button ? `<button class="solid" data-do="${id}">${esc(button)}</button>` : ''}</div>`;
function banners() {
  const out = [], n = failed.size, name = S.folderName();
  if (lost.size) out.push(banner('download', `${lost.size === 1 ? "A recording isn't" : lost.size + " recordings aren't"} saved in the browser${[...lost].every(r => r.file && !r.dirty) ? ', but the file is in your folder' : ". Download a copy now, and don't close this page"}.`, 'Download'));
  if (draftBad && rec) out.push(banner('', "The browser can't keep a crash copy of this recording. Press Stop soon so it gets saved."));
  if (folder === 'none') out.push(banner('', "This browser can't write files to a folder, so recordings are only kept in the browser. Use Chrome or Edge on the laptop."));
  if (folder === 'pick') out.push(banner('pick', 'Choose a folder, so every recording is also kept as a file. A new folder called Piano inside Documents works well.', 'Choose folder'));
  if (folder === 'ask') out.push(banner('allow', `The browser needs your OK to keep saving into "${name}". Until then, new recordings are only in the browser.`, 'Allow'));
  if (folder === 'ok' && n) out.push(banner('again', `${n === 1 ? "1 recording couldn't" : n + " recordings couldn't"} be written to "${name}". Check the folder still exists and the laptop isn't full.`, 'Try again') + '');
  if (folder === 'ok' && n) out[out.length - 1] = out[out.length - 1].replace('</button>', '</button><button class="line" data-do="pick">Choose another folder</button>');
  const html = out.join(''); if ($('#banners').dataset.is !== html) { $('#banners').innerHTML = html; $('#banners').dataset.is = html; }
}
$('#banners').onclick = async e => {
  const what = e.target.dataset.do; if (!what) return;
  try {
    if (what === 'pick') { await S.pickFolder(); recs.forEach(r => { r.file = ''; r.dirty = true; }); failed.clear(); }
    if (what === 'allow' && !(await S.askFolder())) return;
    if (what === 'download') { for (const r of lost) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([window.MidiFile.encode(r.ev, r.song, r.len)], { type: 'audio/midi' })); a.download = S.stamp(r.at) + '.mid'; a.click(); } return; }
    await useFolder();
  } catch (x) { if (x.name !== 'AbortError') toast("That didn't work. Pick a folder inside Documents, not Documents itself."); }
};

/* ---------- song and note ---------- */
let ask = null; const songs = () => { const m = new Map(); for (const r of [...recs].sort((a, b) => b.at - a.at)) if (r.song && !m.has(r.song.toLowerCase())) m.set(r.song.toLowerCase(), r.song); return m; };
function openAsk(r, fresh) {
  closeAsk(true); ask = r; $('#ask h2').textContent = fresh ? `Kept ${long(r)} of playing` : `${r.song || 'Recording'}, ${when(r.at)}`; $('#song').value = r.song; $('#note').value = r.note; $('#skip').textContent = fresh ? 'Skip' : 'Cancel';
  $('#songs').innerHTML = [...songs().values()].slice(0, 6).map(s => `<button type="button">${esc(s)}</button>`).join(''); $('#ask').hidden = false; $('#ask').scrollIntoView({ block: 'nearest' }); if (!fresh) $('#song').focus();
}
function closeAsk(keep) {
  const r = ask; if (!r) return; ask = null; $('#ask').hidden = true; if (!keep) return;
  let song = $('#song').value.trim().replace(/\s+/g, ' '); const note = $('#note').value.trim(); if (song) song = songs().get(song.toLowerCase()) || song; // "marionette" joins "Marionette"
  if (song !== r.song || note !== r.note) { r.song = song; r.note = note; opened = song ? 's' + song.toLowerCase() : 'r' + r.id; save(r); }
}
$('#ask').onsubmit = e => { e.preventDefault(); closeAsk(true); }; $('#skip').onclick = () => closeAsk(false);
$('#songs').onclick = e => { if (e.target.tagName === 'BUTTON') { $('#song').value = e.target.textContent; $('#note').focus(); } };

/* ---------- cards ---------- */
let opened = '', playing = null;
function cards() {
  const groups = new Map(); for (const r of [...recs].sort((a, b) => b.at - a.at)) { const k = r.song ? 's' + r.song.toLowerCase() : 'r' + r.id; groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]); }
  const box = $('#cards'), focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.f : '';
  box.innerHTML = [...groups].map(([k, g]) => {
    const r = g[0], open = k === opened, note = g.map(x => x.note).find(Boolean);
    return `<article class="card"><button data-f="${esc(k)}" data-card="${esc(k)}" aria-expanded="${open}"><h2>${esc(r.song || when(r.at))}</h2><span class="len">${long(r)}</span><span class="about">${[r.song ? when(r.at) : 'No name yet', g.length > 1 ? g.length + ' recordings' : ''].filter(Boolean).join(' · ')}</span>${note ? `<span class="about">${esc(note)}</span>` : ''}</button>${open ? `<ul class="takes">${g.map(x => `<li><button class="solid play${playing === x ? ' on' : ''}" data-f="p${x.id}" data-play="${x.id}">${playing === x ? 'Stop' : 'Play'}</button><div class="what">${when(x.at)} · ${long(x)}${x.note ? `<small>${esc(x.note)}</small>` : ''}${x.dirty && !busy.has(x) ? '<small>Only in the browser, not in a folder yet</small>' : ''}</div><button class="line" data-f="e${x.id}" data-edit="${x.id}">Name or note</button>${playing === x ? `<progress max="${x.len}" value="0" aria-label="How far through"></progress>` : ''}</li>`).join('')}</ul>` : ''}</article>`;
  }).join('') || (ready ? '<p>Nothing recorded yet. Press Record and play, or just play and keep the last 2 minutes.</p>' : '');
  if (focus) { const f = [...box.querySelectorAll('[data-f]')].find(x => x.dataset.f === focus); if (f) f.focus({ preventScroll: true }); }
}
$('#cards').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return; const find = id => recs.find(r => r.id === id);
  if (b.dataset.card) { opened = opened === b.dataset.card ? '' : b.dataset.card; return cards(); }
  if (b.dataset.edit) return openAsk(find(b.dataset.edit), false);
  if (b.dataset.play) {
    const r = find(b.dataset.play); if (playing === r) return P.stop(); if (rec) return toast('Stop recording first, then play.');
    P.stop(); letGo();
    const ok = await P.start(r.ev, r.len, t => { const p = $('.takes progress'); if (p) p.value = t; }, why => { playing = null; cards(); if (why === 'lost') toast('The piano disconnected, so playback stopped.'); });
    if (!ok) return toast("Can't play that, because the piano isn't connected."); playing = r; cards();
  }
};

/* ---------- starting up ---------- */
addEventListener('beforeunload', e => { if (rec || [...lost].some(r => r.dirty)) e.preventDefault(); });
/* Keep the laptop awake while the page is showing */
const awake = () => { if (!document.hidden && navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => { }); }; document.addEventListener('visibilitychange', awake);
const alone = () => new Promise(ok => { if (!navigator.locks) return ok(true); navigator.locks.request('piano-capture', { ifAvailable: true }, l => { ok(!!l); return l ? new Promise(() => { }) : undefined; }); });
(async function begin() {
  if (!(await alone())) { await new Promise(r => setTimeout(r, 700)); if (!(await alone())) { $('#status').className = 'bad'; $('#status span').textContent = 'Piano capture is already open in another window. Use that one, or close it and try again.'; $('#retry').hidden = false; return; } }
  awake(); if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => { });
  try {
    await S.open(); recs = await S.all(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    const d = await S.get('draft'); if (d) { const r = make(d, d.at); recs.push(r); await S.put(r, true); toast('The last recording was cut off. Everything up to then has been kept.'); }
  } catch (e) { $('#status').className = 'bad'; $('#status span').textContent = "The browser won't let this page save anything, so recording is off. Check you're not in a private window."; $('#retry').hidden = false; return; }
  ready = true; cards(); await Promise.all([useFolder(), P.connect()]); buttons();
})();
})();

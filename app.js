/* The screen: live view, recording, naming and cards. */
(function () {
'use strict';
const $ = s => document.querySelector(s), S = window.Store, P = window.Piano, { Tape, crop, isOn, isOff } = window.TapeKit, KEEP = 120000;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mins = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const long = r => mins(Math.max(1000, r.len));
const when = at => { const d = new Date(at), t = d.toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' }), day = x => new Date(x).setHours(0, 0, 0, 0), ago = Math.round((day(Date.now()) - day(at)) / 864e5); return (ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })) + ', ' + t; };
let toastT = 0; const toast = (s, label, act) => { const t = $('#toast'); t.textContent = s; if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.textContent = ''; act(); }; t.append(b); } clearTimeout(toastT); toastT = setTimeout(() => { t.textContent = ''; }, label ? 12000 : 7000); };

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
P.on(e => { if (P.playing) return; /* never record our own playback */ tape.add(e); if (pl && !pl.live && isOn(e)) { pl.live = true; clearLive(); label(); } if (!pl || pl.live) show(e); }, was => {
  const { state, name, heard } = P.st, el = $('#status');
  if (state !== 'ok') { P.stop('lost'); letGo(); if (rec) { stopRec(); toast('The piano disconnected. Everything up to then has been kept.'); } }
  el.className = state === 'ok' ? (heard ? 'ok' : '') : state === 'wait' ? '' : 'bad';
  el.lastElementChild.textContent = {
    wait: 'Looking for the piano', ok: heard ? `${name} connected` : `Found ${name}. Play a note to check it. If nothing lights up, close LYNX, then try again.`,
    missing: "Can't see the piano. Check it's on and the USB cable is in, and close LYNX.", busy: 'Another program is using the piano. Close LYNX, then try again.',
    blocked: 'The browser is blocking the piano. Click the icon beside the web address, allow MIDI, then try again.', none: "This browser can't connect to a piano. Open this page in Chrome or Edge on the laptop.",
  }[state];
  $('#retry').hidden = state === 'wait' || state === 'none' || heard; buttons();
});
/* Closes off any key or pedal that's down, because we stop hearing it */
function letGo() { if (pl && !pl.live) return clearLive(); /* those keys are the replay's */ const t = performance.now(); for (const n of held) tape.add([t, 0x80, n, 0]); for (const c of pedals) tape.add([t, 0xB0 | c, 64, 0]); clearLive(); }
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
$('#rec').onclick = () => { if (rec) return stopRec(); closePlayer(); closeAsk(true); rec = { from: performance.now() }; lastDraft = rec.from; $('#clock').textContent = '0:00'; buttons(); };
function stopRec() { const from = rec.from, to = performance.now(); rec = null; finish(tape.cut(from, to), to); }
$('#keep').onclick = () => { const to = performance.now(); closeAsk(true); finish(tape.cut(Math.max(kept, to - KEEP), to), to); };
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
    delete r.again; const { song, note, gone } = r;
    try { r.file = await S.toFolder({ ...r }); r.inBin = !!gone; r.dirty = r.song !== song || r.note !== note || r.gone !== gone; failed.delete(r); try { await S.put(r); lost.delete(r); } catch (e) { lost.add(r); } }
    catch (e) { failed.add(r); break; }
  } while (r.dirty);
  busy.delete(r); delete r.again; cards(); banners();
}
async function useFolder() {
  try { folder = await S.folderState(); } catch (e) { folder = 'pick'; } banners(); if (folder !== 'ok') return;
  for (const r of recs.filter(r => r.dirty)) await sync(r);
  try { const { found, erased } = await S.fromFolder(recs), back = found.filter(r => !r.gone); recs = recs.filter(r => !erased.includes(r)); recs.push(...found); cards(); if (back.length) { toast(back.length === 1 ? 'Found 1 more recording in your folder.' : `Found ${back.length} more recordings in your folder.`); } } catch (e) { toast("Couldn't look through your folder."); }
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
    if (what === 'pick') { await S.pickFolder(); recs.forEach(r => { r.file = ''; r.inBin = false; r.dirty = true; }); failed.clear(); }
    if (what === 'allow' && !(await S.askFolder())) return;
    if (what === 'download') { for (const r of lost) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([window.MidiFile.encode(r.ev, r.song, r.len)], { type: 'audio/midi' })); a.download = S.stamp(r.at) + '.mid'; a.click(); } return; }
    await useFolder();
  } catch (x) { if (x.name !== 'AbortError') toast("That didn't work. Pick a folder inside Documents, not Documents itself."); }
};

/* ---------- song and note ---------- */
const shown = () => recs.filter(r => !r.gone).sort((a, b) => b.at - a.at); // newest first, without deleted ones
let ask = null; const songs = () => { const m = new Map(); for (const r of shown()) if (r.song && !m.has(r.song.toLowerCase())) m.set(r.song.toLowerCase(), r.song); return m; };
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
let opened = '', binOpen = false; const cutFrom = r => r.cut ? `Cropped from ${when(r.cut)}` : '';
function cards() {
  const groups = new Map(); for (const r of shown()) { const k = r.song ? 's' + r.song.toLowerCase() : 'r' + r.id; groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]); }
  const box = $('#cards'), focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.f : '';
  box.innerHTML = [...groups].map(([k, g]) => {
    const r = g[0], open = k === opened, note = g.map(x => x.note).find(Boolean);
    return `<article class="card"><button data-f="${esc(k)}" data-card="${esc(k)}" aria-expanded="${open}"><h2>${esc(r.song || when(r.at))}</h2><span class="len">${long(r)}</span><span class="about">${[r.song ? when(r.at) : 'No name yet', g.length === 1 ? cutFrom(r) : '', g.length > 1 ? g.length + ' recordings' : ''].filter(Boolean).join(' · ')}</span>${note ? `<span class="about">${esc(note)}</span>` : ''}</button>${open ? `<ul class="takes">${g.map(x => `<li><button class="solid play${pl && pl.r === x && pl.on ? ' on' : ''}" data-f="p${x.id}" data-play="${x.id}">${pl && pl.r === x && pl.on ? 'Pause' : 'Play'}</button><div class="what">${when(x.at)} · ${long(x)}${x.cut ? `<small>${cutFrom(x)}</small>` : ''}${x.note ? `<small>${esc(x.note)}</small>` : ''}${x.dirty && !busy.has(x) ? '<small>Only in the browser, not in a folder yet</small>' : ''}</div><button class="line" data-f="e${x.id}" data-edit="${x.id}">Name or note</button><button class="line" data-f="d${x.id}" data-del="${x.id}">Delete</button></li>`).join('')}</ul>` : ''}</article>`;
  }).join('') || (ready ? '<p>Nothing recorded yet. Press Record and play, or just play and keep the last 2 minutes.</p>' : '');
  const gone = recs.filter(r => r.gone).sort((a, b) => b.gone - a.gone);
  $('#bin').innerHTML = gone.length ? `<button aria-expanded="${binOpen}">Deleted recordings (${gone.length})</button>${binOpen ? `<ul class="takes">${gone.map(x => `<li><div class="what">${esc(x.song || 'No name')} · ${when(x.at)} · ${long(x)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</div><button class="line" data-back="${x.id}">Put back</button></li>`).join('')}</ul>` : ''}` : '';
  if (focus) { const f = [...box.querySelectorAll('[data-f]')].find(x => x.dataset.f === focus); if (f) f.focus({ preventScroll: true }); }
}
$('#cards').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return; const find = id => recs.find(r => r.id === id);
  if (b.dataset.card) { opened = opened === b.dataset.card ? '' : b.dataset.card; return cards(); }
  if (b.dataset.edit) return openAsk(find(b.dataset.edit), false);
  if (b.dataset.del) return remove(find(b.dataset.del));
  if (b.dataset.play) { const r = find(b.dataset.play); if (rec) return toast('Stop recording first, then play.'); if (pl && pl.r === r) return pl.on ? P.stop() : playOn(); openPlayer(r); playOn(); scrollTo({ top: 0 }); }
};
/* Delete only hides a recording and moves its files to the Deleted folder */
function remove(r) { if (pl && pl.r === r) closePlayer(); if (ask === r) closeAsk(false); r.gone = Date.now(); save(r); toast(`Deleted ${r.song ? 'one recording of ' + r.song : 'that recording'}.`, 'Undo', () => putBack(r)); }
function putBack(r) { if (!r || !r.gone) return; r.gone = 0; opened = r.song ? 's' + r.song.toLowerCase() : 'r' + r.id; save(r); }
$('#bin').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.back) return putBack(recs.find(r => r.id === b.dataset.back)); binOpen = !binOpen; cards(); };

/* ---------- replay, scrub and crop ---------- */
/* pl: the recording being replayed, where we are, the part marked for cropping (a to b), and whether the keys are showing live playing while paused */
let pl = null, wasOn = false; const tenths = ms => mins(ms) + '.' + Math.floor(ms / 100) % 10;
function openPlayer(r) { closeAsk(true); closePlayer(); letGo(); pl = { r, pos: 0, a: 0, b: r.len, crop: false, on: false, live: false }; document.body.classList.add('replay'); $('#player').hidden = $('#replay').hidden = false; $('#chord').textContent = ''; roll(); player(); }
function closePlayer() { if (!pl) return; P.stop(); if (!pl.live) clearLive(); pl = null; document.body.classList.remove('replay'); $('#player').hidden = $('#replay').hidden = true; $('#chord').textContent = ''; cards(); }
async function playOn() {
  const p = pl; if (!p) return; if (p.pos >= p.b - 20 || p.pos < p.a) p.pos = p.a; letGo(); p.live = false; showAt();
  const ok = await P.start(p.r.ev, { from: p.pos, to: p.b, since: p.crop ? p.a : 0, show, on: t => { p.pos = t; place(); }, done: why => { p.on = false; if (why === 'end') p.pos = p.b; if (pl === p) { if (why === 'end') clearLive(); player(); } cards(); if (why === 'lost') toast('The piano disconnected, so playback stopped.'); } });
  if (ok === false) toast("The piano isn't connected, so there's no sound. You can still look through the recording."); if (ok) { p.on = true; player(); cards(); }
}
/* Lights the keys that were sounding at this point in the recording */
function showAt() { held.clear(); ringing.clear(); pedals.clear(); const since = pl.crop ? pl.a : 0; for (const e of pl.r.ev) { if (e[0] > pl.pos) break; if (!isOn(e) || e[0] >= since) show(e); } redraw(); }
function label() { if (!pl) return; const what = `${pl.r.song || 'Recording'}, ${when(pl.r.at)}`; $('#replay').textContent = pl.on ? `Replay: ${what}` : pl.live ? 'Replay paused. The keys show what you’re playing now.' : `Replay paused: ${what}`; }
function player() { if (!pl) return; label(); $('#go').textContent = pl.on ? 'Pause' : pl.crop ? 'Play this part' : 'Play'; $('#crop').hidden = pl.crop; for (const s of ['#copy', '#uncrop', '#from', '#to']) $(s).hidden = !pl.crop; place(); }
function place() {
  if (!pl) return; const { len } = pl.r, pc = t => t / len * 100 + '%'; $('#time').textContent = pl.crop ? `${tenths(pl.a)} to ${tenths(pl.b)}` : `${mins(pl.pos)} of ${long(pl.r)}`;
  $('#cutA').style.width = pc(pl.a); $('#cutB').style.width = pc(len - pl.b); for (const [s, t] of [['#head', pl.pos], ['#from', pl.a], ['#to', pl.b]]) { const g = $(s); g.style.left = pc(t); g.setAttribute('aria-valuemax', len); g.setAttribute('aria-valuenow', Math.round(t)); g.setAttribute('aria-valuetext', tenths(t)); }
}
/* A small picture of the notes behind the bar, so it's easy to see where a part starts */
function roll() {
  const c = $('#track canvas'), w = c.width = c.clientWidth * devicePixelRatio, h = c.height = c.clientHeight * devicePixelRatio, x = c.getContext('2d'), on = new Map(), { ev, len } = pl.r; x.fillStyle = '#8fb0f0';
  const bar = (n, a, b) => x.fillRect(a / len * w, h - (n - 20) / 90 * h, Math.max(2, (b - a) / len * w), Math.max(2, h / 45));
  for (const e of ev) { const k = (e[1] & 15) * 128 + e[2]; if ((isOn(e) || isOff(e)) && on.has(k)) { bar(e[2], on.get(k), e[0]); on.delete(k); } if (isOn(e)) on.set(k, e[0]); }
}
addEventListener('resize', () => { if (pl) roll(); });
function move(what, t) {
  t = Math.max(0, Math.min(pl.r.len, t)); if (what === 'from') { pl.a = Math.min(t, pl.b - 500 < 0 ? 0 : pl.b - 500); pl.pos = pl.a; } else if (what === 'to') { pl.b = Math.max(t, Math.min(pl.r.len, pl.a + 500)); pl.pos = pl.a; } else pl.pos = pl.crop ? Math.max(pl.a, Math.min(pl.b, t)) : t;
  if (pl.live) letGo(); pl.live = false; showAt(); label(); place();
}
const track = $('#track'); let drag = null;
track.onpointerdown = e => { if (!pl || e.button) return; const id = e.target.id; drag = id === 'from' || id === 'to' ? id : 'head'; wasOn = pl.on; P.stop(); track.setPointerCapture(e.pointerId); if (drag === 'head') move(drag, at(e)); e.preventDefault(); };
const at = e => { const b = track.getBoundingClientRect(); return (e.clientX - b.left) / b.width * pl.r.len; };
track.onpointermove = e => { if (drag && pl) move(drag, at(e)); };
track.onpointerup = track.onpointercancel = () => { if (!drag) return; const was = drag; drag = null; if (pl && wasOn && was === 'head') playOn(); };
track.onkeydown = e => { const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!dir || !pl) return; e.preventDefault(); const id = e.target.id, on = pl.on; P.stop(); move(id, (id === 'from' ? pl.a : id === 'to' ? pl.b : pl.pos) + dir * (id === 'head' ? 2000 : 100)); if (on && id === 'head') playOn(); };
$('#go').onclick = () => pl.on ? P.stop() : playOn(); $('#live').onclick = closePlayer;
$('#crop').onclick = () => { P.stop(); pl.crop = true; pl.a = 0; pl.b = pl.r.len; player(); };
$('#uncrop').onclick = () => { P.stop(); pl.crop = false; pl.a = 0; pl.b = pl.r.len; player(); };
$('#copy').onclick = () => {
  P.stop(); const r = pl.r, c = crop(r.ev, pl.a, pl.b); if (!c) return toast('There are no notes in that part.');
  const n = make(c, Date.now()); n.song = r.song; n.note = r.note; n.cut = r.cut || r.at; opened = n.song ? 's' + n.song.toLowerCase() : 'r' + n.id; save(n); openPlayer(n); toast(`Saved a copy, ${long(n)} long. The original hasn't changed.`);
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

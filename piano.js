/* The cable: hears the Roland, and plays recordings back through it. */
(function (root) {
'use strict';
const st = { state: 'wait', name: '', heard: false }; // wait, ok, missing, busy, blocked, none
let access = null, active = null, onMsg = () => { }, onState = () => { }, seq = 0;
/* Not pianos: Windows' own synth, loopback ports, and the extra port some Rolands add for controlling music software */
const notPiano = /microsoft|wavetable|through|loop|daw|ctrl/i, roland = /roland|digital piano|\b(fp|rd|hp|lx|gp|dp|f|go)-?\d|go:/i;
const ports = m => [...m.values()].filter(p => p.state === 'connected' && !notPiano.test(p.name || '')).sort((a, b) => roland.test(`${b.manufacturer} ${b.name}`) - roland.test(`${a.manufacturer} ${a.name}`));
const set = (state, name) => { const was = st.state; st.state = state; st.name = name || ''; if (state !== 'ok') { st.heard = false; active = null; } onState(was); };
async function hook() {
  const my = ++seq, ins = ports(access.inputs); if (!ins.length) return set('missing');
  let good = [];
  for (const p of ins) { p.onmidimessage = m => hear(p, m); try { await p.open(); good.push(p); } catch (e) { /* another program has it */ } }
  if (my !== seq) return; if (!good.length) return set('busy');
  if (active && !good.some(p => p.id === active)) { active = null; st.heard = false; }
  set('ok', (good.find(p => p.id === active) || good[0]).name);
}
function hear(p, m) {
  const d = m.data; if (!d || d[0] < 0x80 || d[0] >= 0xF0) return; // skips the clock and "still here" messages
  if (active && active !== p.id) return; if (!active) { active = p.id; st.name = p.name; }
  if (!st.heard) { st.heard = true; onState(st.state); }
  const now = performance.now(), t = m.timeStamp > 0 && Math.abs(now - m.timeStamp) < 2000 ? m.timeStamp : now; onMsg([t, d[0], d[1], d[2] || 0]);
}
async function connect() {
  if (!navigator.requestMIDIAccess) return set('none');
  try { access = await navigator.requestMIDIAccess(); } catch (e) { return set('blocked'); }
  let tm = 0; access.onstatechange = () => { clearTimeout(tm); tm = setTimeout(hook, 150); }; await hook();
}
/* ---- playing back ---- */
let play = null, ticker = null;
const AHEAD = 120; // ms sent early. Kept short so Stop is quick.
function output() { const o = ports(access ? access.outputs : new Map()); return o.find(p => p.name === st.name) || o.find(p => roland.test(`${p.manufacturer} ${p.name}`)) || o[0] || null; }
/* Lets go of every note and lifts the pedals, now and again after anything already on its way */
function quiet(out, chans, notes, when) {
  const go = t => { for (const k of notes) out.send([0x80 | k >> 7, k & 127, 0], t); for (const c of chans) for (const x of [64, 66, 67, 123]) out.send([0xB0 | c, x, 0], t); };
  try { go(); if (when > performance.now()) go(when + 5); } catch (e) { /* unplugged */ }
}
function send(p, [, s, a, b], at) { const k = (s & 15) * 128 + a, h = s & 0xF0; p.chans.add(s & 15); if (h === 0x90 && b) p.used.add(k); p.last = Math.max(p.last, at); p.out.send(h === 0xC0 || h === 0xD0 ? [s, a] : [s, a, b], at); }
function tick() {
  const p = play; if (!p) return; const now = performance.now(), at = now - p.base;
  try { while (p.i < p.ev.length && p.ev[p.i][0] < p.to && p.ev[p.i][0] < at + AHEAD) { const e = p.ev[p.i++]; send(p, e, p.base + e[0]); } } catch (e) { return stop('lost'); }
  while (p.j < p.i && p.ev[p.j][0] <= at) p.show(p.ev[p.j++]); // the screen follows the sound, not the early sending
  if (at > p.to) stop('end'); else p.on(Math.max(p.from, at));
}
/* What was going on just before a moment: pedals and settings, and which keys were down. Keys pressed before "since" don't count. */
function before(ev, t, since) {
  const set = new Map(), down = new Map();
  for (const e of ev) { if (e[0] >= t) break; const h = e[1] & 0xF0, k = (e[1] & 15) * 128 + e[2]; if (h === 0x90 && e[3]) { if (e[0] >= since) down.set(k, e); } else if (h === 0x80 || h === 0x90) down.delete(k); else if (h === 0xB0 ? e[2] < 120 : h === 0xC0 || h === 0xE0) set.set(h === 0xB0 ? 'c' + k : h + '-' + (e[1] & 15), e); }
  return { set: [...set.values()], down: [...down.values()] };
}
/* o: from, to, since (in ms), show(event) as each thing sounds, on(time), done(why). Gives false if there's no piano. */
let tries = 0;
async function start(ev, o) {
  stop('stop'); const my = ++tries, out = output(); if (!out) return false;
  try { await out.open(); } catch (e) { return false; }
  if (my !== tries) return null; // something newer happened while we waited
  const i = ev.findIndex(e => e[0] >= o.from), n = i < 0 ? ev.length : i, was = before(ev, o.from, o.since || 0), t = performance.now() + 150;
  const p = play = { ev, ...o, out, i: n, j: n, base: t - o.from, last: 0, used: new Set(), chans: new Set([0]) };
  try { for (const e of was.set) send(p, e, t - 10); for (const e of was.down) if (o.from - e[0] < 10000) send(p, e, t); } catch (e) { stop('lost'); return false; }
  /* A worker keeps time, because browsers slow a page's own timers down when it's in the background */
  if (!ticker) { ticker = new Worker('ticker.js'); ticker.onmessage = tick; } ticker.postMessage(25); return true;
}
function stop(why) { tries++; const p = play; if (!p) return; play = null; if (ticker) ticker.postMessage(0); quiet(p.out, p.chans, p.used, p.last); p.done(why || 'stop'); }
addEventListener('pagehide', () => stop('stop'));
root.Piano = { st, connect, start, before, stop, get playing() { return !!play; }, on(msg, state) { onMsg = msg; onState = state; } };
})(window);

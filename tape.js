/* Always listening while the tool is open. Keeps everything since Record was pressed, or the last two minutes. */
(function (root) {
'use strict';
const HELD = [64, 66, 67]; // sustain, sostenuto and soft pedals
const isOn = e => (e[1] & 0xF0) === 0x90 && e[3] > 0, isOff = e => (e[1] & 0xF0) === 0x80 || ((e[1] & 0xF0) === 0x90 && e[3] === 0), isPedal = e => (e[1] & 0xF0) === 0xB0 && HELD.includes(e[2]);
function Tape() {
  let log = [], before = new Map(); // where each pedal stood before the oldest thing we still have
  const pk = e => (e[1] & 15) * 128 + e[2];
  return {
    add(e) { log.push(e); },
    trim(t) { let i = 0; while (i < log.length && log[i][0] < t) { if (isPedal(log[i])) before.set(pk(log[i]), log[i][3]); i++; } if (i) log.splice(0, i); },
    notesSince(t) { let n = 0; for (let i = log.length - 1; i >= 0 && log[i][0] >= t; i--) if (isOn(log[i])) n++; return n; },
    /* A finished performance: starts just before the first note, with the pedal where it was, and lets go of everything at the end */
    cut(from, to) {
      const ped = new Map(before), down = new Set(), body = []; let first = null;
      for (const e of log) {
        if (e[0] > to) break;
        if (e[0] < from || first === null && !isOn(e)) { if (isPedal(e)) { ped.set(pk(e), e[3]); if (e[0] >= from) body.push(e); } continue; }
        if (first === null) first = e[0];
        const k = (e[1] & 15) * 128 + e[2];
        if (isOn(e)) down.add(k); else if (isOff(e)) { if (!down.delete(k)) continue; } else if (isPedal(e)) ped.set(k, e[3]);
        body.push(e);
      }
      if (first === null) return null;
      const start = Math.max(from, first - 300), at = new Map(before), ev = [];
      for (const e of log) { if (e[0] >= start) break; if (isPedal(e)) at.set(pk(e), e[3]); }
      for (const [k, v] of at) if (v) ev.push([0, 0xB0 | k >> 7, k & 127, v]);
      for (const e of body) if (e[0] >= start) ev.push([Math.round(e[0] - start), e[1], e[2], e[3]]);
      let last = ev[ev.length - 1][0];
      if (down.size || [...ped.values()].some(v => v)) last = Math.max(last, Math.min(Math.round(to - start), last + 8000));
      for (const k of down) ev.push([last, 0x80 | k >> 7, k & 127, 0]);
      for (const [k, v] of ped) if (v) ev.push([last, 0xB0 | k >> 7, k & 127, 0]);
      return { ev, len: last + 300, notes: ev.filter(isOn).length };
    },
  };
}
/* Part of a recording, as a new performance. The recording itself isn't touched. */
function crop(ev, a, b) {
  const near = ev.find(e => isOn(e) && e[0] <= a && a - e[0] <= 50); if (near) a = near[0]; // a marker a hair late still catches the note
  const t = Tape(), set = new Map(); for (const e of ev) { t.add(e); const h = e[1] & 0xF0; if (e[0] < a && (h === 0xC0 || h === 0xB0 && (e[2] === 0 || e[2] === 32))) { const k = e[1] + '-' + (h === 0xB0 ? e[2] : ''); set.delete(k); set.set(k, e); } }
  const c = t.cut(a, b); if (c) c.ev.unshift(...[...set.values()].map(e => [0, e[1], e[2], e[3]])); return c;
}
const api = { Tape, crop, isOn, isOff, isPedal };
if (typeof module !== 'undefined') module.exports = api; else root.TapeKit = api;
})(typeof window !== 'undefined' ? window : globalThis);

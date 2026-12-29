/* Names the chord in a set of notes. No screen or piano code, so it can be tested on its own.
   Adapted from Woodshed's chord namer, with better spelling (F♯m, not G♭m), slash chords and power chords. */
(function (root) {
'use strict';
const mod = (n, m) => ((n % m) + m) % m;
const LETTERS = 'CDEFGAB', NATURAL = [0, 2, 4, 5, 7, 9, 11];
/* symbol, notes as scale degrees, extra cost for names people rarely mean */
const KINDS = [
  ['', '1 3 5'], ['m', '1 b3 5'], ['dim', '1 b3 b5'], ['aug', '1 3 #5'], ['sus4', '1 4 5'], ['sus2', '1 2 5', 1],
  ['6', '1 3 5 6', 1], ['m6', '1 b3 5 6', 1], ['6/9', '1 3 5 6 9', 1], ['add9', '1 3 5 9'], ['m(add9)', '1 b3 5 9'],
  ['add11', '1 3 5 11', 1], ['m(add11)', '1 b3 5 11', 1],
  ['maj7', '1 3 5 7'], ['7', '1 3 5 b7'], ['m7', '1 b3 5 b7'], ['m(maj7)', '1 b3 5 7'], ['m7♭5', '1 b3 b5 b7'], ['dim7', '1 b3 b5 bb7'],
  ['7♯5', '1 3 #5 b7'], ['7♭5', '1 3 b5 b7', 1], ['7sus4', '1 4 5 b7'], ['maj9', '1 3 5 7 9'], ['9', '1 3 5 b7 9'], ['m9', '1 b3 5 b7 9'],
  ['9sus4', '1 4 5 b7 9'], ['m11', '1 b3 5 b7 11'], ['m11', '1 b3 5 b7 9 11'], ['13', '1 3 5 b7 13'], ['13', '1 3 5 b7 9 13'],
  ['maj13', '1 3 5 7 9 13'], ['7♭9', '1 3 5 b7 b9'], ['7♯9', '1 3 5 b7 #9'], ['7♯11', '1 3 5 b7 #11', 1], ['maj7♯11', '1 3 5 7 #11'],
].map(([sym, deg, cost]) => ({ sym, cost: cost || 0, deg: deg.split(' ').map(d => { const m = /^([b#]*)(\d+)$/.exec(d), step = +m[2] - 1, acc = [...m[1]].reduce((a, c) => a + (c === '#' ? 1 : -1), 0); return { step: step % 7, semis: mod(NATURAL[step % 7] + acc, 12) }; }) }));
const MAJOR = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
const PLAIN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const rootName = (pc, kind) => (kind.deg.some(d => d.semis === 3) && !kind.deg.some(d => d.semis === 4) ? MINOR : MAJOR)[pc];
/* Spell a note as a step above the root, so the third of D is F♯ and never G♭ */
function spell(rootStr, d) {
  const li = LETTERS.indexOf(rootStr[0]), rp = NATURAL[li] + (rootStr[1] === '♯' ? 1 : rootStr[1] === '♭' ? -1 : 0), l = (li + d.step) % 7, off = mod(rp + d.semis - NATURAL[l] + 6, 12) - 6;
  return Math.abs(off) > 1 ? PLAIN[mod(rp + d.semis, 12)] : LETTERS[l] + (off === 1 ? '♯' : off === -1 ? '♭' : '');
}
function fit(set, low) {
  let best = null;
  for (const r of set) for (const k of KINDS) {
    const need = k.deg.map(d => (r + d.semis) % 12), miss = need.filter(p => !set.includes(p));
    if (set.some(p => !need.includes(p))) continue;
    if (miss.length && !(need.length > 3 && miss.length === 1 && miss[0] === (r + 7) % 12)) continue;
    const s = 10 - miss.length * 2 - (r === low ? 0 : 1.5) - need.length * .1 - k.cost - (k.sym === 'aug' && r !== low ? 1 : 0);
    if (!best || s > best.s) best = { s, r, k };
  }
  return best;
}
/* notes: MIDI numbers. Gives { name, spell: {pitch class: letter} }, or null when it isn't sure. */
function name(notes) {
  const ns = [...new Set(notes)].sort((a, b) => a - b); if (ns.length < 2) return null;
  const low = ns[0] % 12, set = [...new Set(ns.map(n => n % 12))];
  if (set.length === 2) { const iv = mod(set.find(p => p !== low) - low, 12); if (iv !== 7) return null; const n = MAJOR[low]; return { name: n + '5', spell: { [low]: n, [(low + 7) % 12]: spell(n, { step: 4, semis: 7 }) } }; }
  if (set.length < 3) return null;
  let b = fit(set, low), over = false;
  /* A plain chord over a different bass note, such as F/G or Am/G */
  const rest = set.filter(p => p !== low);
  if (rest.length >= 3 && !ns.slice(1).some(n => n % 12 === low && n - ns[0] > 12)) {
    const up = Math.min(...ns.filter(n => n % 12 !== low)) % 12, f = fit(rest, up);
    if (f && f.k.deg.length <= 4 && f.k.deg.length === rest.length) { const s = f.k.sym === '' || f.k.sym === 'm' ? 8.3 : 7; if (!b || s > b.s) { b = { ...f, s }; over = true; } }
  }
  if (!b) return null;
  const rn = rootName(b.r, b.k), sp = {}; for (const d of b.k.deg) sp[(b.r + d.semis) % 12] = spell(rn, d);
  if (over) sp[low] = /♯/.test(rn) || 'DAEB'.includes(rn) ? ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][low] : PLAIN[low];
  return { name: rn + b.k.sym + (b.r === low ? '' : '/' + sp[low]), spell: sp };
}
/* What the live view shows. held = keys down now, ringing = let go but still sounding under the pedal.
   With the pedal down, tune notes pile up on top of the chord, so if the whole pile has no name, try it without the top notes. */
function live(held, ringing) {
  const all = [...new Set([...held, ...(ringing || [])])].sort((a, b) => a - b); let c = name(all);
  if (!c && (ringing || []).length) c = held.length > 2 ? name(held) : null;
  if (!c && all.length > 4) for (let i = 1; i <= 3 && !c && all.length - i >= 3; i++) c = name(all.slice(0, -i));
  return c;
}
const label = (n, c) => (c && c.spell[n % 12]) || PLAIN[n % 12];
const api = { name, live, label, KINDS };
if (typeof module !== 'undefined') module.exports = api; else root.Chords = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* Turns a performance into a MIDI file and back.
   A performance is a list of [time in ms, status, data 1, data 2]: exactly what the piano sent, pedal included.
   At 120 beats a minute with 500 ticks a beat, one tick is one millisecond, so nothing is rounded away. */
(function (root) {
'use strict';
const MARK = 'piano-capture 1';
const vlq = n => { const b = [n & 127]; while ((n = Math.floor(n / 128))) b.unshift((n & 127) | 128); return b; };
const u32 = n => [n >>> 24 & 255, n >> 16 & 255, n >> 8 & 255, n & 255];
const two = s => (s & 0xF0) !== 0xC0 && (s & 0xF0) !== 0xD0;
function encode(ev, title, len) {
  const text = (type, s) => { const b = [...new TextEncoder().encode(s)]; return [0, 255, type, ...vlq(b.length), ...b]; };
  const d = [...text(3, title || 'Piano'), ...text(1, MARK), 0, 255, 81, 3, 7, 161, 32]; let last = 0;
  for (const [t, s, a, b] of ev) { for (const x of vlq(t - last)) d.push(x); d.push(s, a); if (two(s)) d.push(b); last = t; }
  d.push(...vlq(Math.max(0, (len || 0) - last)), 255, 47, 0);
  const out = new Uint8Array(22 + d.length); out.set([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 244, 77, 84, 114, 107, ...u32(d.length)]); out.set(d, 22); return out;
}
/* Reads only files this tool wrote. Anything else gives null. */
function decode(bytes) {
  try {
    const b = bytes; if (String.fromCharCode(...b.slice(0, 4)) !== 'MThd' || b[12] !== 1 || b[13] !== 244) return null;
    const end = 22 + ((b[18] << 24 | b[19] << 16 | b[20] << 8 | b[21]) >>> 0); if (end !== b.length) return null;
    let i = 22, t = 0, title = '', mine = false, done = false; const ev = [], num = () => { let n = 0, x; do { x = b[i++]; n = n * 128 + (x & 127); } while (x & 128); return n; };
    while (i < end) {
      t += num(); const s = b[i++];
      if (s === 255) { const type = b[i++], n = num(), body = b.slice(i, i + n); i += n; if (type === 47) { done = true; break; } const str = new TextDecoder().decode(body); if (type === 3) title = str; if (type === 1 && str === MARK) mine = true; }
      else if (s >= 0x80 && s < 0xF0) { const a = b[i++]; ev.push([t, s, a, two(s) ? b[i++] : 0]); } else return null;
    }
    return mine && done ? { ev, title, len: t } : null;
  } catch (e) { return null; }
}
const api = { encode, decode };
if (typeof module !== 'undefined') module.exports = api; else root.MidiFile = api;
})(typeof window !== 'undefined' ? window : globalThis);

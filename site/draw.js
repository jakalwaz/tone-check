// The pitch chart and the report image.
import { semis } from './tone.js';
import { GRADE, clock, readingHead, redo, signs, tone, verdict } from './words.js';

const BLUE = '#1239c9', PINK = '#ffb3a0', PALE = '#fbdcd4', INK = '#1b1210', YELLOW = '#ffd84a';
const font = (size, big) => (big ? `400 ${size}px Anton,Impact,sans-serif` : `${size}px Inter,system-ui,sans-serif`);

/** Two made-up lines for the empty page. */
function example() {
  const f0 = new Float32Array(1200), at = (i, st) => { f0[i] = 160 * 2 ** (st / 12); };
  for (let i = 40; i < 560; i++) if (i % 130 > 14) at(i, .5 * Math.sin(i / 17) - (i % 130) / 130);
  for (let i = 640; i < 1160; i++) if (i % 130 > 14) at(i, 5 * Math.sin(i / 24) + 2.5 * Math.sin(i / 9.3) - (i % 130) / 60);
  return { f0, middle: 160, length: 12, lines: [{ a: 40, b: 560, flat: true }, { a: 640, b: 1160, flat: false }], example: true };
}
const EXAMPLE = example();

/** Pitch over time. Flat lines sit on a yellow band. */
export function chart(x, w, h, r = EXAMPLE, now = -1) {
  const X = (i) => 16 + (i / (r.length * 100)) * (w - 32), Y = (hz) => h / 2 - Math.max(-11, Math.min(11, semis(hz, r.middle))) * (h - 90) / 22;
  x.fillStyle = BLUE; x.fillRect(0, 0, w, h); x.textBaseline = 'alphabetic'; x.lineJoin = x.lineCap = 'round';
  for (const l of r.lines) if (l.flat) { x.fillStyle = 'rgba(255,216,74,.22)'; x.fillRect(X(l.a), 34, X(l.b) - X(l.a), h - 68); }
  x.font = font(14); x.fillStyle = PALE; x.textAlign = 'left'; x.fillText('higher', 16, 24);
  x.textAlign = 'right'; if (!r.example) { x.fillStyle = YELLOW; x.fillText(r.lines.some((l) => l.flat) ? 'yellow = flat' : 'no flat lines', w - 16, 24); }
  if (r.example) { x.textAlign = 'center'; x.fillText('Flat', X(300), 24); x.fillText('Lively', X(900), 24); }
  for (const l of r.lines) {
    x.strokeStyle = l.flat ? YELLOW : PINK; x.lineWidth = 3.5; x.beginPath();
    for (let i = l.a, on = false; i < l.b; i++) { if (!r.f0[i]) { on = false; continue; } x[on ? 'lineTo' : 'moveTo'](X(i), Y(r.f0[i])); on = true; }
    x.stroke();
  }
  if (!r.example) { x.fillStyle = PALE; x.textAlign = 'center'; const step = [1, 2, 5, 10, 15, 30, 60, 120].find((s) => (r.length / s) * 60 < w) ?? 300; for (let t = 0; t <= r.length; t += step) x.fillText(clock(t), Math.max(28, Math.min(w - 28, X(t * 100))), h - 12); }
  if (now >= 0) { x.fillStyle = '#fff'; x.fillRect(X(now * 100) - 1, 32, 2, h - 64); }
}

function wrap(x, words, left, top, width, line) {
  let row = '', y = top;
  for (const w of words.split(/\s+/)) { if (row && x.measureText(`${row} ${w}`).width > width) { x.fillText(row, left, y); row = w; y += line; } else row = row ? `${row} ${w}` : w; }
  x.fillText(row, left, y); return y + line;
}

/** A tall picture the coach can send. The canvas grows to fit the words. */
export function report(cv, r, s, { name, call, own }) {
  const W = 1080, M = 64, x = cv.getContext('2d');
  const paint = () => {
    x.fillStyle = PALE; x.fillRect(0, 0, W, cv.height); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    const big = (t, size, y) => { x.fillStyle = BLUE; x.font = font(size, true); return wrap(x, t, M, y, W - 2 * M, size * 1.12); };
    const body = (t, y, bold) => { x.fillStyle = INK; x.font = (bold ? '600 ' : '') + font(30); return wrap(x, t, M, y, W - 2 * M, 42); };
    let y = body(name ? `Tone report for ${name}` : 'Tone report', 80, true);
    y = big(verdict(r), 84, y + 66);
    x.save(); x.translate(0, y - 40); x.scale(1.8, 1.8); chart(x, W / 1.8, 230, r); x.restore(); y += 230 * 1.8 + 30;
    for (const t of tone(r).filter((v) => v.grade !== 'none')) { y = body(`${t.name}: ${t.tag ?? GRADE[t.grade]}`, y, true); y = body(t.say, y) + 14; }
    if (call) {
      y = big(call === 'read' ? 'It sounds like you are reading' : 'It sounds like you are talking', 48, y + 46);
      const seen = signs(s).filter((v) => v.sign === (call === 'read' ? 'read' : 'natural')); for (const v of seen) y = body(`${v.name === 'No hesitations' && v.sign === 'natural' ? 'Hesitations' : v.sign === 'read' ? v.name : v.name.replace('Even', 'Varied').replace('Same slide down', 'Mixed pitch direction').replace('Matching', 'Varied')}: ${v.say}`, y) + 8;
    }
    const again = redo(r);
    if (again.length) { y = big('Say these again', 48, y + 46); for (const { line, say } of again) { y = body(`${clock(line.start)} to ${clock(line.end)}`, y, true); y = body(say, y) + 14; } }
    if (own) { y = big('Note', 48, y + 46); y = body(own, y); }
    return y + 30;
  };
  const tall = Math.ceil(paint()); if (cv.height !== tall) { cv.height = tall; paint(); }
  cv.setAttribute('aria-label', `Report preview. ${verdict(r)}. ${call ? readingHead(s) : ''}`);
}

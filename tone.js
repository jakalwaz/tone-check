// Measures how a voice moves. Input: mono samples at 16 kHz. No page code in here, so it can be tested on its own.
export const RATE = 16000, HOP = 160;
const STEP = HOP / RATE, WIN = 480, MIN = 32, MAX = 229; // 10 ms steps, 30 ms windows, 70 to 500 Hz

// Pitch spread divided by average pitch. Hincks 2005: listeners heard speech under about .15 as monotone, and about .25 as lively.
export const LINE = { flat: .15, lively: .25 };
// ponytail: the studies behind these give a direction, not a number. These cut-offs are starting points; tune them on clips you have judged by ear.
export const OURS = { loud: [2.5, 4], pace: [.12, .22], lineFlat: .11, slide: [.65, .85], pause: [.35, .6] };

const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
const pick = (a, q) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0;
export const semis = (a, b) => 12 * Math.log2(a / b);

/** Loudness in dB for every 10 ms. */
function levels(x) {
  return Float32Array.from({ length: Math.max(0, Math.floor((x.length - WIN - MAX) / HOP)) }, (_, f) => {
    let e = 1e-10; for (let i = f * HOP; i < f * HOP + WIN; i++) e += x[i] * x[i];
    return 10 * Math.log10(e / WIN);
  });
}

/** For every 10 ms, the likely pitch periods with how well the sound repeats at each. */
async function candidates(x, db, gate, progress) {
  const y = new Float32Array(x.length); let s = 0;
  for (let i = 0; i < x.length; i++) { s += x[i] - (i >= 8 ? x[i - 8] : 0); y[i] = s / 8; } // keep the low part, where pitch lives
  const out = [], r = new Float32Array(MAX + 2);
  for (let f = 0; f < db.length; f++) {
    if (f % 400 === 0) await progress?.(f / db.length);
    if (db[f] < gate) { out.push([]); continue; }
    const o = f * HOP; let e0 = 1e-9, el = 1e-9;
    for (let i = 0; i < WIN; i++) { e0 += y[o + i] ** 2; el += y[o + i + MIN - 1] ** 2; }
    for (let l = MIN - 1; l <= MAX + 1; l++) {
      let c = 0; for (let i = 0; i < WIN; i++) c += y[o + i] * (y[o + i + l] || 0);
      r[l] = c / Math.sqrt(e0 * el);
      el += (y[o + l + WIN] || 0) ** 2 - y[o + l] ** 2;
    }
    const peaks = [];
    for (let l = MIN; l <= MAX; l++) if (r[l] > .45 && r[l] >= r[l - 1] && r[l] > r[l + 1]) {
      const d = (r[l - 1] - r[l + 1]) / (2 * (r[l - 1] - 2 * r[l] + r[l + 1]) || 1);
      peaks.push({ hz: RATE / (l + d), fit: r[l] - .1 * l / MAX }); // on a tie the shorter period wins
    }
    out.push(peaks.sort((a, b) => b.fit - a.fit).slice(0, 6));
  }
  return out;
}

/** The smoothest believable path through the candidates. 0 means no pitch there. */
function path(cands, lo, hi) {
  let last = [{ hz: 0, cost: 0, from: null }];
  for (const c of cands) {
    const now = [{ hz: 0, own: .5 }, ...c.filter((p) => p.hz >= lo && p.hz <= hi).map((p) => ({ hz: p.hz, own: 1 - p.fit }))];
    last = now.map((n) => {
      let best = null, cost = Infinity;
      for (const p of last) { const v = p.cost + (n.hz && p.hz ? .9 * Math.abs(Math.log2(n.hz / p.hz)) : n.hz || p.hz ? .14 : 0); if (v < cost) { cost = v; best = p; } }
      return { hz: n.hz, cost: cost + n.own, from: best };
    });
  }
  const out = new Float32Array(cands.length);
  for (let n = last.reduce((a, b) => (b.cost < a.cost ? b : a)), i = cands.length - 1; i >= 0; i--, n = n.from) out[i] = n.hz;
  return out;
}

/** Stretches of talking, split at pauses, then at the quietest point while longer than 5 seconds. */
function phrases(f0, db, gate) {
  const on = Array.from(db, (v, i) => v > gate || f0[i] > 0), out = [];
  let start = -1, quiet = 0;
  for (let i = 0; i <= on.length; i++) {
    if (on[i]) { if (start < 0) start = i; quiet = 0; } else if (start >= 0 && (++quiet >= 25 || i >= on.length)) { out.push([start, i - quiet + 1]); start = -1; quiet = 0; }
  }
  const cut = ([a, b]) => {
    if (b - a <= 500) return [[a, b]];
    let at = a + 100, low = Infinity;
    for (let i = a + 100; i < b - 100; i++) { const v = mean([...db.slice(i - 6, i + 7)]); if (v < low) { low = v; at = i; } }
    return [...cut([a, at]), ...cut([at, b])];
  };
  return out.flatMap(cut);
}

/** Syllables: loudness peaks that carry pitch, with a dip of 2 dB between them. */
function syllables(db, f0, a, b) {
  const s = Array.from({ length: b - a }, (_, i) => mean([...db.slice(Math.max(a, a + i - 2), a + i + 3)])), out = [];
  let top = 0, low = Infinity, rising = true;
  s.forEach((v, i) => {
    if (rising) { if (v > s[top]) top = i; else if (v < s[top] - 2) { if (f0[a + top] > 0) out.push({ at: a + top, db: s[top] }); rising = false; low = v; } }
    else if (v < low) low = v; else if (v > low + 2) { rising = true; top = i; }
  });
  if (rising && s.length && f0[a + top] > 0) out.push({ at: a + top, db: s[top] });
  return out;
}

const spread = (hz) => (hz.length > 15 ? sd(hz) / mean(hz) : 0);

function ending(hz) {
  if (hz.length < 25) return 'level';
  const move = semis(mean(hz.slice(-7)), mean(hz.slice(-32, -20)));
  return move > 1.5 ? 'rises' : move < -1.5 ? 'falls' : 'level';
}

export async function analyse(x, progress) {
  const db = levels(x), top = pick(db, .95), floor = pick(db, .05);
  if (x.length < RATE * 2) throw new Error('short');
  if (top < -60) throw new Error('silent');
  const gate = Math.max(top - 32, Math.min(floor + 6, top - 12));
  const cands = await candidates(x, db, gate, progress);
  const rough = [...path(cands, 70, 500)].filter(Boolean);
  if (rough.length < 80) throw new Error('novoice');
  const f0 = path(cands, Math.max(70, pick(rough, .25) * .6), Math.min(500, pick(rough, .75) * 2.2)); // second pass, held to this speaker's range
  const lines = phrases(f0, db, gate).map(([a, b]) => {
    const hz = [...f0.slice(a, b)].filter(Boolean), syl = syllables(db, f0, a, b);
    return { a, b, start: a * STEP, end: b * STEP, hz, syl, move: spread(hz), pitch: pick(hz, .5), loud: sd(syl.map((s) => s.db)), rate: syl.length / ((b - a) * STEP), ending: ending(hz) };
  }).filter((l) => l.hz.length >= 30 && l.syl.length >= 2)
    .map(({ hz, syl, ...l }) => ({ ...l, syllables: syl.length, flat: l.move < OURS.lineFlat }));
  if (!lines.length) throw new Error('novoice');
  const all = lines.flatMap((l) => [...f0.slice(l.a, l.b)].filter(Boolean));
  const blocks = Math.max(1, Math.round(all.length / 600)), size = Math.ceil(all.length / blocks); // the study averaged 10-second pieces, about 6 seconds of them voiced
  const long = lines.filter((l) => l.syllables >= 4), use = long.length > 1 ? long : lines;
  return {
    f0, db, lines, middle: pick(all, .5), length: x.length / RATE,
    move: mean(Array.from({ length: blocks }, (_, i) => spread(all.slice(i * size, (i + 1) * size)))),
    loud: mean(use.map((l) => l.loud)), pace: use.length > 1 ? sd(use.map((l) => l.rate)) / mean(use.map((l) => l.rate)) : null, rate: mean(use.map((l) => l.rate)),
    noisy: top - floor < 20, // speech with real gaps drops much further than this; music underneath does not
  };
}

/** The same line with its ups and downs stretched. Overlaps one pitch period at a time, so speed and voice stay the same. */
export function stretch(x, f0, line, factor) {
  const from = line.a * HOP, to = Math.min(x.length, line.b * HOP + WIN), out = new Float32Array(to - from), weight = new Float32Array(to - from);
  const hz = (t) => f0[Math.min(f0.length - 1, Math.max(0, Math.round((t - WIN / 2) / HOP)))] || 0;
  const marks = [];
  for (let t = from; t < to;) {
    const h = hz(t), p = h ? RATE / h : 80;
    let at = Math.round(t);
    if (h) for (let i = Math.round(t - p * (marks.at(-1)?.h ? .2 : .5)), e = t + p * (marks.at(-1)?.h ? .2 : .5), v = -Infinity; i < e; i++) if (x[i] > v) { v = x[i]; at = i; }
    if (marks.length && at <= marks.at(-1).at) at = marks.at(-1).at + Math.round(p);
    marks.push({ at, p, h }); t = at + p;
  }
  for (let t = from, m = 0; t < to;) {
    while (m < marks.length - 1 && Math.abs(marks[m + 1].at - t) < Math.abs(marks[m].at - t)) m++;
    const { at, p, h } = marks[m], half = Math.round(p);
    for (let i = -half; i <= half; i++) { const o = Math.round(t) + i - from; if (o < 0 || o >= out.length) continue; const w = .5 + .5 * Math.cos(Math.PI * i / half); out[o] += (x[at + i] || 0) * w; weight[o] += w; }
    t += h ? RATE / Math.min(550, Math.max(60, line.pitch * (h / line.pitch) ** factor)) : p;
  }
  return out.map((v, i) => v / Math.max(.6, weight[i]));
}

/** Low, middle or high, against the study's line or a saved target clip. */
export function grade(value, [low, high]) { return value < low ? 'fail' : value < high ? 'close' : 'pass'; }

/** Pitch slope of one line in semitones per second. */
function slope(f0, { a, b, pitch }) {
  const pts = []; for (let i = a; i < b; i++) if (f0[i]) pts.push([(i - a) * STEP, semis(f0[i], pitch)]);
  const mx = mean(pts.map((p) => p[0])), my = mean(pts.map((p) => p[1]));
  return pts.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / (pts.reduce((s, [x]) => s + (x - mx) ** 2, 0) || 1);
}

/** Drawn-out sounds on one steady note, like "um", "uh" or a stretched "sooo". */
function hesitations(f0, db) {
  const out = []; let a = 0;
  for (let i = 1; i <= f0.length; i++) {
    const steady = i < f0.length && f0[i] && f0[i - 1] && Math.abs(semis(f0[i], f0[a])) < .8 && Math.abs(db[i] - db[a]) < 6;
    if (steady) continue;
    if (f0[a] && i - a >= 32) out.push(a * STEP);
    a = i;
  }
  return out;
}

/** Signs that a line is being read out. Evidence for a coach's ear, not proof: no single sign separates the two styles. */
export function reading({ f0, db, lines, pace }) {
  const long = lines.filter((l) => l.syllables >= 4), gaps = lines.slice(1).map((l, i) => l.start - lines[i].end).filter((g) => g >= .25);
  const down = mean(long.map((l) => (slope(f0, l) < 0 ? 1 : 0))), alike = gaps.length ? sd(gaps) / mean(gaps) : 0, um = hesitations(f0, db);
  const enough = long.length >= 4, paused = gaps.length >= 3;
  const low = (v, [lo, hi]) => (v < lo ? 'read' : v < hi ? 'mixed' : 'natural');
  const signs = [
    { key: 'pace', sign: enough && pace != null ? low(pace, OURS.pace) : 'unknown', value: pace },
    { key: 'slide', sign: enough ? (down >= OURS.slide[1] ? 'read' : down >= OURS.slide[0] ? 'mixed' : 'natural') : 'unknown', value: down },
    { key: 'pauses', sign: paused ? low(alike, OURS.pause) : 'unknown', value: alike },
    { key: 'um', sign: um.length ? 'natural' : paused && enough ? 'read' : 'unknown', value: um.length, at: um },
  ];
  const known = signs.filter((s) => s.sign !== 'unknown').length, read = signs.filter((s) => s.sign === 'read').length;
  return { signs, known, read, verdict: known < 2 ? 'unknown' : read >= 3 ? 'read' : read === 2 ? 'mixed' : 'natural' };
}

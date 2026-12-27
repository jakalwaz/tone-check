import assert from 'node:assert/strict';
import test from 'node:test';
import { RATE, analyse, reading, semis, stretch } from '../site/tone.js';

/** A buzzing voice with a known pitch curve and pauses: 2 seconds on, half a second off. */
function voice(pitch, seconds = 12, loud = () => 1) {
  let phase = 0; const x = new Float32Array(seconds * RATE);
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE; phase += pitch(t) / RATE;
    if (t % 2.5 > 2) { x[i] = (Math.random() - .5) * 1e-3; continue; }
    let v = 0; for (let k = 1; k < 12; k++) v += Math.sin(2 * Math.PI * k * phase) / k * (k === 3 || k === 4 ? 2 : 1);
    x[i] = v * .12 * loud(t) * (.15 + .85 * Math.abs(Math.sin(Math.PI * 4 * t))) ;
  }
  return x;
}

for (const base of [95, 180, 260]) test(`finds a known pitch around ${base} Hz`, async () => {
  const pitch = (t) => base * 2 ** (4 * Math.sin(t * 3) / 12), r = await analyse(voice(pitch));
  const off = [...r.f0].map((h, i) => h && Math.abs(semis(h, pitch(i * .01 + .015)))).filter(Boolean);
  assert.ok(off.length > 600); assert.ok(off.filter((v) => v > .5).length / off.length < .03);
});

test('a flat voice is flat and a moving one is not', async () => {
  const flat = await analyse(voice(() => 140)), live = await analyse(voice((t) => 140 * 2 ** (6 * Math.sin(t * 4) / 12)));
  assert.ok(flat.move < .03); assert.ok(live.move > .2); assert.ok(flat.lines.every((l) => l.flat)); assert.ok(live.lines.every((l) => !l.flat));
  assert.equal(flat.lines.length, 5);
});

test('says how lines end', async () => {
  const up = await analyse(voice((t) => 150 * 2 ** (Math.max(0, t % 2.5 - 1.5) * 10 / 12))), down = await analyse(voice((t) => 200 * 2 ** (-Math.max(0, t % 2.5 - 1.5) * 10 / 12)));
  assert.ok(up.lines.every((l) => l.ending === 'rises')); assert.ok(down.lines.every((l) => l.ending === 'falls'));
});

test('the livelier version really moves more and keeps its length', async () => {
  const x = voice((t) => 140 * 2 ** (1.2 * Math.sin(t * 4) / 12)), a = await analyse(x), line = a.lines[1], y = stretch(x, a.f0, line, 3);
  const pad = new Float32Array(RATE), z = new Float32Array(y.length + 2 * RATE); z.set(pad); z.set(y, RATE);
  const b = await analyse(z);
  assert.ok(b.lines[0].move > line.move * 2.3, `${line.move} ${b.lines[0].move}`); assert.ok(Math.abs(y.length / RATE - (line.end - line.start)) < .05);
});

test('refuses silence, noise and tiny clips', async () => {
  await assert.rejects(analyse(new Float32Array(RATE * 4)), /silent/); await assert.rejects(analyse(new Float32Array(RATE)), /short/);
  await assert.rejects(analyse(Float32Array.from({ length: RATE * 4 }, () => Math.random() - .5)), /novoice/);
});

test('evenly timed lines that all slide down look read; varied ones do not', async () => {
  const read = reading(await analyse(voice((t) => 190 * 2 ** (-(t % 2.5) * 3 / 12), 20)));
  assert.equal(read.verdict, 'read');
  let phase = 0, at = 0; const x = new Float32Array(RATE * 24), parts = [[2, .3, 5, 3], [1.2, 1.4, 3, -2], [3, .4, 6.5, 2], [1.5, .9, 3.2, -3], [2.6, .3, 4, 3], [1.8, 1.7, 6, 1]];
  for (const [len, gap, beat, rise] of parts) { for (let i = 0; i < len * RATE; i++) { const t = i / RATE; phase += 150 * 2 ** (rise * t / 12) / RATE; let v = 0; for (let k = 1; k < 12; k++) v += Math.sin(6.2832 * k * phase) / k; x[at++] = v * .12 * (.12 + .88 * Math.abs(Math.sin(Math.PI * beat * t))); } at += Math.round(gap * RATE); }
  assert.equal(reading(await analyse(x)).verdict, 'natural');
});

test('will not guess about reading from two lines', async () => { assert.equal(reading(await analyse(voice(() => 140, 5))).verdict, 'unknown'); });

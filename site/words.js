// Turns measurements into plain words. Used by the page, the report image and the copied text, so they always agree.
import { LINE, OURS, grade } from './tone.js';

export const pct = (n) => `${Math.round(n * 100)}%`;
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const GRADE = { pass: 'Good', close: 'Could move more', fail: 'Flat', none: 'Not enough speech' };

export function verdict(r) {
  const g = grade(r.move, [LINE.flat, LINE.lively]);
  return { fail: 'Sounds monotone', close: 'Some movement, not lively yet', pass: 'Sounds lively' }[g];
}

export function tone(r) {
  const up = r.lines.filter((l) => l.ending === 'rises').length, level = r.lines.filter((l) => l.ending === 'level').length, n = r.lines.length;
  const same = Math.max(up, level, n - up - level) / n, which = up / n === same ? 'go up' : level / n === same ? 'stay level' : 'drop';
  return [
    { name: 'Pitch', grade: grade(r.move, [LINE.flat, LINE.lively]), say: `Moves ${pct(r.move)} around its average. Under 15% sounds monotone, about 25% sounds lively.` },
    { name: 'Volume', grade: grade(r.loud, OURS.loud), say: r.loud < OURS.loud[0] ? 'Every word is about as loud as the next. Hit the word that matters harder.' : 'Some words hit harder than others.' },
    { name: 'Pace', grade: r.pace == null ? 'none' : grade(r.pace, OURS.pace), say: r.pace == null ? 'Needs at least two lines.' : `About ${r.rate.toFixed(1)} syllables a second. ${r.pace < OURS.pace[0] ? 'Every line runs at the same speed. Slow down for the point.' : 'The speed changes between lines.'}` },
    { name: 'Line endings', tag: n < 4 ? GRADE.none : same > .85 ? 'All the same' : same > .7 ? 'Mostly the same' : 'Good', grade: n < 4 ? 'none' : same > .85 ? 'fail' : same > .7 ? 'close' : 'pass', say: n < 4 ? 'Needs at least four lines.' : `${Math.round(same * n)} of ${n} ${which}. ${same > .7 ? 'Mix it up so lines do not all land the same way.' : 'Good mix.'}` },
  ];
}

const SIGNS = {
  pace: ['Even pace', (v) => `Speed varies ${pct(v)} between lines. Talking usually varies more than reading.`],
  slide: ['Same slide down', (v) => `${pct(v)} of lines slide down in pitch. Read lines do this more.`],
  pauses: ['Matching pauses', (v) => `Pause lengths vary ${pct(v)}. Talking mixes short and long ones.`],
  um: ['No hesitations', (v) => (v ? `${v} drawn-out ${v === 1 ? 'sound' : 'sounds'}, like “um” or “sooo”.` : 'No “um” or drawn-out word found.')],
};
const WHY = { pace: 'Needs four full lines.', slide: 'Needs four full lines.', pauses: 'Too few pauses, maybe cut in the edit.', um: 'Too few pauses to tell, maybe cut in the edit.' };
export const SIGN = { read: ['fail', 'Like reading'], mixed: ['close', 'In between'], natural: ['pass', 'Like talking'], unknown: ['none', 'Can’t tell'] };
export const readingHead = (s) => ({ read: 'Sounds read', mixed: 'Some signs of reading', natural: 'Sounds like talking', unknown: 'Too little to tell if it is read' })[s.verdict];
export const signs = (s) => s.signs.map(({ key, sign, value }) => ({ name: SIGNS[key][0], sign, say: sign === 'unknown' ? WHY[key] : SIGNS[key][1](value) }));

const DRILLS = ['Pick the one word that matters. Go up in pitch and louder on it, then come back down.', 'Say it once far too big, like you are telling a kid a story. Then record it at half of that.', 'Look away from the words and tell it to a friend. Pause just before the best part.'];

/** The three lines that would gain most from another go. */
export function redo(r) {
  const long = r.lines.filter((l) => l.syllables >= 4);
  return (long.length ? long : r.lines).toSorted((a, b) => a.move - b.move).filter((l) => l.move < LINE.flat).slice(0, 3).toSorted((a, b) => a.start - b.start)
    .map((l, i) => ({ line: l, say: `${l.ending === 'rises' ? 'It goes up at the end, like a question, so drop on the last word. ' : ''}${DRILLS[i]}` }));
}

export function text(r, s, { name, call, own }) {
  return [`Tone report${name ? ` for ${name}` : ''}`, '', verdict(r), ...tone(r).map((t) => `${t.name}: ${t.tag ?? GRADE[t.grade]}. ${t.say}`), '',
    call === 'read' ? 'It sounds like you are reading.' : call === 'talk' ? 'It sounds like you are talking, not reading.' : '', ...(call === 'talk' ? [] : signs(s).filter((x) => x.sign === 'read').map((x) => `${x.name}: ${x.say}`)),
    '', ...redo(r).map(({ line, say }) => `Say again, ${clock(line.start)} to ${clock(line.end)}: ${say}`), '', own].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

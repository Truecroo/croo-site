// The typist controls each gesture; the engine chooses a contextual response.
const jazzChanges = [
  { name: 'Dm9', root: 50, voicing: [53, 60, 64, 69], melody: [62, 64, 65, 69, 72, 74], color: [4] },
  { name: 'G13', root: 55, voicing: [53, 59, 64, 69], melody: [59, 62, 65, 69, 71, 74], color: [4, 9] },
  { name: 'Cmaj9', root: 48, voicing: [52, 59, 62, 67], melody: [60, 62, 64, 67, 71, 74], color: [2, 11] },
  { name: 'A7alt', root: 45, voicing: [55, 61, 65, 70], melody: [60, 61, 63, 65, 67, 70, 73], color: [5, 10] },
];
const tritoneSub = { name: 'Db9', root: 49, voicing: [53, 59, 63, 68], melody: [61, 63, 65, 68, 71, 73], color: [3, 11] };

const cBlues = { name: 'C9', root: 48, voicing: [52, 58, 62, 67], melody: [60, 63, 65, 66, 67, 70, 72], color: [3, 6, 10] };
const fBlues = { name: 'F9', root: 53, voicing: [57, 63, 67, 72], melody: [65, 68, 70, 71, 72, 75, 77], color: [8, 11, 3] };
const gBlues = { name: 'G9', root: 55, voicing: [59, 65, 69, 74], melody: [67, 70, 72, 73, 74, 77, 79], color: [10, 1, 5] };

const soulChanges = [
  { name: 'Fmaj9', root: 41, voicing: [57, 60, 64, 67], melody: [60, 62, 65, 67, 69, 72, 74] },
  { name: 'Em7', root: 40, voicing: [55, 59, 62, 67], melody: [59, 62, 64, 67, 69, 71, 74] },
  { name: 'Am9', root: 45, voicing: [55, 60, 64, 71], melody: [60, 62, 64, 67, 69, 72, 76] },
  { name: 'G13', root: 43, voicing: [53, 59, 64, 69], melody: [59, 62, 64, 67, 69, 71, 74] },
];

const settings = {
  jazz: { changes: jazzChanges, minWords: 2, minNotes: 5, approachChance: 0.2, chordDuration: 1.65, noteDuration: 1.28, velocity: 0.72 },
  blues: { changes: [cBlues, cBlues, cBlues, cBlues, fBlues, fBlues, cBlues, cBlues, gBlues, fBlues, cBlues, gBlues], minWords: 2, minNotes: 4, approachChance: 0.06, chordDuration: 1.4, noteDuration: 1.1, velocity: 0.8 },
  soul: { changes: soulChanges, minWords: 3, minNotes: 6, approachChance: 0, chordDuration: 2.2, noteDuration: 1.7, velocity: 0.62 },
};

export const MODES = Object.freeze(Object.keys(settings));
export const RELEASE_SECONDS = Object.freeze({
  jazz: Object.freeze({ lead: 0.14, harmony: 0.16 }),
  blues: Object.freeze({ lead: 0.22, harmony: 0.20 }),
  soul: Object.freeze({ lead: 0.29, harmony: 0.28 }),
});

function weightedChoice(values, previous, direction, ending, chord, mode, random) {
  const weights = values.map((pitch) => {
    const distance = previous === null ? 0 : Math.abs(pitch - previous);
    const movement = previous === null ? direction : Math.sign(pitch - previous);
    const repeated = mode === 'blues' ? 1.35 : mode === 'soul' ? 0.7 : 0.45;
    const contour = movement === direction ? (mode === 'jazz' ? 1.45 : 1.2) : movement === 0 ? repeated : 0.85;
    const chordTone = ending && chord.voicing.some((note) => note % 12 === pitch % 12) ? 1.8 : 1;
    const color = chord.color?.includes(pitch % 12) ? (mode === 'blues' ? 2.8 : 1.7) : 1;
    const distanceWeight = Math.max(0.35, (mode === 'jazz' ? 4.5 : 4) - distance / (mode === 'jazz' ? 3.2 : 2.3));
    return distanceWeight * contour * chordTone * color;
  });
  let choice = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < values.length; index++) {
    choice -= weights[index];
    if (choice < 0) return values[index];
  }
  return values.at(-1);
}

function voiceLedVoicing(notes, previous, random) {
  const base = [...notes];
  if (!previous) return base;
  const raised = [...notes.slice(1), notes[0] + 12].sort((a, b) => a - b);
  const lowered = [notes.at(-1) - 12, ...notes.slice(0, -1)].sort((a, b) => a - b);
  const choices = [base, raised, lowered].filter((voicing) => voicing.every((pitch) => pitch >= 48 && pitch <= 81));
  choices.sort((a, b) => {
    const cost = (voicing) => voicing.reduce((sum, pitch, index) => sum + Math.abs(pitch - previous[index]), 0);
    return cost(a) - cost(b);
  });
  if (choices.length > 1 && random() < 0.18) {
    const cost = (voicing) => voicing.reduce((sum, pitch, index) => sum + Math.abs(pitch - previous[index]), 0);
    if (cost(choices[1]) - cost(choices[0]) <= 7) return choices[1];
  }
  return choices[0];
}

export function createMusicEngine(mode = 'jazz', random = Math.random) {
  if (!settings[mode]) throw new RangeError(`Unknown music mode: ${mode}`);
  const config = settings[mode];
  let changeIndex = 0;
  let substitute = null;
  let wordsOnChord = 0;
  let notesOnChord = 0;
  let previousPitch = null;
  let previousVoicing = null;
  let phraseDirection = 1;
  let phraseNotes = 0;
  let phraseLimit = mode === 'blues' ? 3 : mode === 'soul' ? 6 : 4;
  let hasPlayed = false;

  function current() { return substitute || config.changes[changeIndex]; }
  function make(kind, notes, velocity, duration, strum = 0.012) {
    hasPlayed = true;
    return { kind, notes, velocity, duration, strum, name: current().name, mode };
  }
  function beginPhrase() {
    phraseDirection *= -1;
    phraseNotes = 0;
    phraseLimit = (mode === 'blues' ? 2 : mode === 'soul' ? 5 : 3) + Math.floor(random() * 3);
  }
  function advance() {
    changeIndex = (changeIndex + 1) % config.changes.length;
    substitute = mode === 'jazz' && changeIndex === 1 && random() < 0.22 ? tritoneSub : null;
    wordsOnChord = 0;
    notesOnChord = 0;
    beginPhrase();
  }
  function chordGesture(kind = 'chord', velocity = config.velocity) {
    const voicing = voiceLedVoicing(current().voicing, previousVoicing, random);
    previousVoicing = voicing;
    previousPitch = voicing.at(-1);
    phraseDirection = previousPitch >= 72 ? -1 : 1;
    return make(kind, voicing, velocity, config.chordDuration);
  }
  function bassGesture(kind = 'bass') {
    return make(kind, [current().root], config.velocity * 0.87, 1.1);
  }
  function nextMelody(action, gap) {
    const chord = current();
    const pitch = weightedChoice(chord.melody, previousPitch, phraseDirection, phraseNotes >= phraseLimit - 1, chord, mode, random);
    if (action.kind === 'letter' && gap < 300 && random() < config.approachChance) {
      const approach = pitch + (phraseDirection > 0 ? -1 : 1);
      previousPitch = pitch;
      notesOnChord++;
      phraseNotes++;
      const gesture = make('approach', [approach, pitch], config.velocity * 0.65, 0.52, 0.11);
      if (phraseNotes >= phraseLimit) beginPhrase();
      return gesture;
    }
    previousPitch = pitch;
    notesOnChord++;
    phraseNotes++;

    if (action.kind === 'uppercase') {
      const upper = pitch <= 72 ? pitch + 12 : pitch;
      const gesture = make('accent', upper === pitch ? [pitch] : [pitch, upper], config.velocity * 1.16, config.noteDuration * 1.1);
      if (phraseNotes >= phraseLimit) beginPhrase();
      return gesture;
    }
    if (phraseNotes >= phraseLimit) {
      const harmony = chord.voicing.filter((note) => note < pitch && pitch - note <= 7).at(-1);
      const gesture = make('resolution', harmony ? [harmony, pitch] : [pitch], config.velocity * 0.84, config.noteDuration * 1.15);
      beginPhrase();
      return gesture;
    }
    if (mode === 'soul' && gap > 250 && random() < 0.2) {
      const nextHigh = chord.melody.find((note) => note > pitch && note <= pitch + 5);
      if (nextHigh) return make('dyad', [pitch, nextHigh], config.velocity * 0.78, 1.85);
    }
    const touch = 0.86 + random() * 0.28;
    return make('note', [pitch], config.velocity * (gap < 140 ? 0.94 : 1) * touch, config.noteDuration);
  }

  function next(action, gap = Infinity) {
    if (action.kind === 'delete') {
      const high = previousPitch ?? current().melody[0];
      const low = current().melody.filter((note) => note < high).at(-1) ?? high - 2;
      previousPitch = low;
      return make('delete', [high, low], 0.34, 0.75, 0.065);
    }
    if (action.kind === 'undo' || action.kind === 'redo') {
      const root = current().root;
      return make(action.kind, action.kind === 'undo' ? [root + 12, root] : [root, root + 12], 0.42, 1.0, 0.08);
    }
    if (action.kind === 'navigation') {
      return make('navigation', [current().root + 12], 0.24, 0.5);
    }
    if (action.kind === 'paste') {
      beginPhrase();
      const voicing = voiceLedVoicing(current().voicing, previousVoicing, random);
      previousVoicing = voicing;
      previousPitch = voicing.at(-1);
      return make('paste', [current().root, ...voicing], 0.48, config.chordDuration, 0.022);
    }
    if (!hasPlayed) {
      if (action.kind === 'space') return bassGesture();
      if (action.kind === 'number') {
        const digit = Number(action.text.match(/[0-9]/u)?.[0] ?? 0);
        return make('number', [current().root + (digit % 2 ? 12 : 0)], config.velocity * 0.73, 0.95);
      }
      if (action.kind === 'enter' || action.kind === 'stop') return chordGesture('cadence', config.velocity * 1.08);
      return chordGesture(action.kind === 'uppercase' ? 'accent' : 'chord', action.kind === 'uppercase' ? config.velocity * 1.15 : config.velocity);
    }

    if (action.kind === 'enter' || action.kind === 'stop') {
      advance();
      return chordGesture('cadence', config.velocity * 1.08);
    }
    if (action.kind === 'comma') {
      if (notesOnChord >= 3) {
        advance();
        return chordGesture('pivot', config.velocity * 0.75);
      }
      beginPhrase();
      return make('symbol', current().voicing.slice(-2), config.velocity * 0.55, 0.95);
    }
    if (action.kind === 'space') {
      wordsOnChord++;
      if (wordsOnChord >= config.minWords && notesOnChord >= config.minNotes) {
        advance();
        return chordGesture('chord', config.velocity * 0.9);
      }
      return bassGesture();
    }
    if (action.kind === 'number') {
      notesOnChord++;
      const digit = Number(action.text.match(/[0-9]/u)?.[0] ?? 0);
      return make('number', [current().root + (digit % 2 ? 12 : 0)], config.velocity * 0.73, 0.95);
    }
    if (action.kind === 'symbol') {
      notesOnChord++;
      const note = weightedChoice(current().melody, previousPitch, phraseDirection, false, current(), mode, random);
      previousPitch = note;
      return make('symbol', [note], config.velocity * 0.58, 0.75);
    }
    if (gap > 1100) {
      if (notesOnChord >= config.minNotes && random() < 0.65) advance();
      else beginPhrase();
      return chordGesture(action.kind === 'uppercase' ? 'accent' : 'chord', config.velocity * (action.kind === 'uppercase' ? 1.12 : 0.82));
    }
    return nextMelody(action, gap);
  }

  return { next };
}

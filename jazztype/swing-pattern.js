// A quiet 4/4 ride pattern. The second note of the skip beat lands late,
// leaving space for the typist's melody rather than quantizing it.
export const SWING_BPM = 94;
export const BEAT_SECONDS = 60 / SWING_BPM;
export const MODE_BPM = Object.freeze({ jazz: SWING_BPM, blues: 86, soul: 80 });

export function beatSeconds(mode) {
  if (!MODE_BPM[mode]) throw new RangeError(`Unknown rhythm mode: ${mode}`);
  return 60 / MODE_BPM[mode];
}

export function swingHits(beatIndex) {
  if (!Number.isInteger(beatIndex) || beatIndex < 0) throw new RangeError('Invalid beat');
  const beat = beatIndex % 4;
  const bar = Math.floor(beatIndex / 4);
  const rideLevel = [0.22, 0.19, 0.23, 0.2][beat] * (bar % 4 === 3 ? 0.88 : 1);
  const hits = [{ sound: 'ride', offset: 0, velocity: rideLevel }];

  if (beat === 1 || beat === 3) {
    hits.push({ sound: 'ride', offset: BEAT_SECONDS * 2 / 3, velocity: 0.13 });
    hits.push({ sound: 'snare', offset: 0.012, velocity: beat === 1 ? 0.15 : 0.13 });
  } else {
    hits.push({ sound: 'kick', offset: 0, velocity: beat === 0 ? 0.16 : 0.12 });
  }
  return hits;
}

export function grooveHits(mode, beatIndex) {
  if (!Number.isInteger(beatIndex) || beatIndex < 0) throw new RangeError('Invalid beat');
  if (mode === 'jazz') return swingHits(beatIndex);
  const beat = beatIndex % 4;
  if (mode === 'blues') {
    const hits = [
      { sound: 'ride', offset: 0, velocity: beat % 2 ? 0.17 : 0.19 },
      { sound: 'ride', offset: beatSeconds(mode) * 2 / 3, velocity: 0.11 },
    ];
    hits.push(beat % 2
      ? { sound: 'snare', offset: 0, velocity: 0.18 }
      : { sound: 'kick', offset: 0, velocity: beat === 0 ? 0.17 : 0.13 });
    return hits;
  }
  if (mode === 'soul') {
    const hits = [
      { sound: 'ride', offset: 0, velocity: 0.13 },
      { sound: 'ride', offset: beatSeconds(mode) / 2, velocity: 0.09 },
    ];
    hits.push(beat % 2
      ? { sound: 'snare', offset: 0, velocity: 0.2 }
      : { sound: 'kick', offset: 0, velocity: beat === 0 ? 0.18 : 0.14 });
    return hits;
  }
  throw new RangeError(`Unknown rhythm mode: ${mode}`);
}

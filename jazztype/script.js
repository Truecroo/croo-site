import { createMusicEngine, RELEASE_SECONDS } from './music-engine.js?v=8';
import { classifyInput } from './typing-actions.js';
import { beatSeconds, grooveHits } from './swing-pattern.js?v=7';
import { routeGesture } from './instrument-routing.js?v=6';
import { leadVictims, releaseAt } from './voice-policy.js?v=8';

const input = document.querySelector('#composer-input');
const replayButton = document.querySelector('#replay');
const startButton = document.querySelector('#start-button');
const settingsDialog = document.querySelector('#settings-dialog');
const settingsOpen = document.querySelector('#settings-open');
const settingsClose = document.querySelector('#settings-close');
const soundButton = document.querySelector('#sound-toggle');
const modeButtons = [...document.querySelectorAll('[data-mode]')];
const instrumentButtons = [...document.querySelectorAll('[data-instrument]')];
const swingButton = document.querySelector('#swing-toggle');
const events = [];
const replayTimers = [];
const pianoSamples = [
  [36, 'C2'], [39, 'Ds2'], [42, 'Fs2'], [45, 'A2'],
  [48, 'C3'], [51, 'Ds3'], [54, 'Fs3'], [57, 'A3'],
  [60, 'C4'], [63, 'Ds4'], [66, 'Fs4'], [69, 'A4'],
  [72, 'C5'], [75, 'Ds5'], [78, 'Fs5'], [81, 'A5'], [84, 'C6'],
];
const saxPitches = Array.from({ length: 21 }, (_, index) => 60 + index);
const drumNames = ['ride', 'snare', 'kick'];

let audio;
let master;
let instrumentBus;
let drumBus;
let pianoBuffers = [];
let saxBuffers = [];
let drumBuffers = {};
let activeMode = 'jazz';
let activeInstrument = 'piano';
let engine = createMusicEngine(activeMode);
let started = false;
let muted = false;
let replaying = false;
let swingOn = false;
let swingTimer;
let nextSwingAt = 0;
let swingBeat = 0;
const scheduledDrums = new Set();
let firstKeyAt = null;
let lastKeyAt = null;
let lastRecordedText = '';
let finalText = '';
let compositionFallbackTimer;
let settingsCloseTimer;
const activeVoices = new Set();
const saxRoundRobin = new Map();
let soundingHarmony = null;
const melodicKinds = new Set(['note', 'approach', 'accent', 'resolution', 'dyad', 'symbol', 'delete']);
const chordKinds = new Set(['chord', 'cadence', 'pivot', 'paste']);

function closeSettings() {
  if (!settingsDialog.open || settingsDialog.classList.contains('closing')) return;
  settingsDialog.classList.add('closing');
  settingsOpen.setAttribute('aria-expanded', 'false');
  settingsCloseTimer = setTimeout(() => {
    settingsDialog.close();
    settingsDialog.classList.remove('closing');
    if (started) input.focus();
    else settingsOpen.focus();
  }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
}

settingsOpen.addEventListener('click', () => {
  clearTimeout(settingsCloseTimer);
  settingsDialog.classList.remove('closing');
  settingsDialog.showModal();
  settingsOpen.setAttribute('aria-expanded', 'true');
});
settingsClose.addEventListener('click', closeSettings);
settingsDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeSettings();
});
settingsDialog.addEventListener('click', (event) => {
  if (event.target !== settingsDialog) return;
  const bounds = settingsDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right) closeSettings();
});

function setupAudio() {
  audio = new (window.AudioContext || window.webkitAudioContext)();
  master = audio.createGain();
  master.gain.value = 0.8;
  const compressor = audio.createDynamicsCompressor();
  compressor.threshold.value = -20;
  compressor.knee.value = 14;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.01;
  compressor.release.value = 0.24;
  master.connect(compressor).connect(audio.destination);

  instrumentBus = audio.createBiquadFilter();
  instrumentBus.type = 'lowpass';
  instrumentBus.frequency.value = 9500;
  instrumentBus.connect(master);

  drumBus = audio.createGain();
  drumBus.gain.value = 0.25;
  drumBus.connect(master);
}

async function loadSamples() {
  async function decode(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Cannot load sample ${path}`);
    return audio.decodeAudioData(await response.arrayBuffer());
  }
  const [piano, sax, drums] = await Promise.all([
    Promise.all(pianoSamples.map(async ([pitch, name]) => ({ pitch, buffer: await decode(`./samples/${name}.mp3`) }))),
    Promise.all(saxPitches.map(async (pitch) => ({
      pitch,
      soft: [await decode(`./samples/sax/${pitch}-p.mp3?v=5`)],
      forte: [await decode(`./samples/sax/${pitch}-f.mp3?v=5`)],
    }))),
    Promise.all(drumNames.map(async (name) => [name, await decode(`./samples/drums/${name}.mp3`)])),
  ]);
  pianoBuffers = piano;
  saxBuffers = sax;
  drumBuffers = Object.fromEntries(drums);
  for (const sample of saxBuffers) {
    Promise.all([
      decode(`./samples/sax/${sample.pitch}-p2.mp3?v=8`),
      decode(`./samples/sax/${sample.pitch}-f2.mp3?v=8`),
    ]).then(([soft, forte]) => {
      sample.soft.push(soft);
      sample.forte.push(forte);
    }).catch((error) => console.warn('Alternate sax take unavailable', error));
  }
}

function keepVoice(source, envelope, role, startedAt) {
  const voice = { source, envelope, role, startedAt };
  activeVoices.add(voice);
  source.onended = () => activeVoices.delete(voice);
}

function releaseVoices(predicate, time, fade = 0.16) {
  for (const voice of activeVoices) {
    if (!predicate(voice)) continue;
    const at = releaseAt(voice, time);
    const gain = voice.envelope.gain;
    if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(at);
    else gain.cancelScheduledValues(at);
    gain.setTargetAtTime(0.001, at, fade / 3);
    try { voice.source.stop(at + fade * 3); } catch { /* Already stopped. */ }
    activeVoices.delete(voice);
  }
}

function playPiano(note, time, velocity, duration = 1.4, mode = 'jazz', role = 'lead') {
  const nearest = pianoBuffers.reduce((best, sample) =>
    Math.abs(sample.pitch - note) < Math.abs(best.pitch - note) ? sample : best);
  const source = audio.createBufferSource();
  const color = audio.createBiquadFilter();
  const envelope = audio.createGain();
  source.buffer = nearest.buffer;
  source.playbackRate.value = 2 ** ((note - nearest.pitch) / 12);
  color.type = 'lowpass';
  color.frequency.value = { jazz: 9500, blues: 7200, soul: 5200 }[mode];
  source.connect(color).connect(envelope).connect(instrumentBus);

  const level = velocity * (note < 50 ? 0.42 : 0.28);
  envelope.gain.setValueAtTime(0.001, time);
  envelope.gain.exponentialRampToValueAtTime(level, time + 0.008);
  envelope.gain.setValueAtTime(level, time + duration);
  envelope.gain.exponentialRampToValueAtTime(0.001, time + duration + 0.23);
  source.start(time);
  source.stop(time + duration + 0.24);
  keepVoice(source, envelope, role, time);
}

function playSax(note, time, velocity, duration = 1.3) {
  const nearest = saxBuffers.reduce((best, sample) =>
    Math.abs(sample.pitch - note) < Math.abs(best.pitch - note) ? sample : best);
  const source = audio.createBufferSource();
  const envelope = audio.createGain();
  const color = audio.createBiquadFilter();
  const takes = velocity > 0.76 ? nearest.forte : nearest.soft;
  const takeIndex = saxRoundRobin.get(nearest.pitch) || 0;
  saxRoundRobin.set(nearest.pitch, takeIndex + 1);
  source.buffer = takes[takeIndex % takes.length];
  source.playbackRate.value = 2 ** ((note - nearest.pitch) / 12);
  color.type = 'lowpass';
  color.frequency.value = 5200;
  source.connect(color).connect(envelope).connect(instrumentBus);

  const length = Math.min(duration, 1.7);
  const level = velocity * 0.2;
  envelope.gain.setValueAtTime(0.001, time);
  envelope.gain.linearRampToValueAtTime(level, time + (velocity > 0.76 ? 0.009 : 0.018));
  envelope.gain.setValueAtTime(level, time + length);
  envelope.gain.exponentialRampToValueAtTime(0.001, time + length + 0.18);
  source.start(time);
  source.stop(time + length + 0.2);
  keepVoice(source, envelope, 'lead', time);
}

function playDrum(sound, time, velocity) {
  const source = audio.createBufferSource();
  const envelope = audio.createGain();
  source.buffer = drumBuffers[sound];
  envelope.gain.value = velocity;
  source.connect(envelope).connect(drumBus);
  source.onended = () => scheduledDrums.delete(source);
  scheduledDrums.add(source);
  source.start(time);
}

function scheduleSwing() {
  if (!started || !swingOn || audio.state !== 'running') return;
  if (nextSwingAt < audio.currentTime + 0.01) nextSwingAt = audio.currentTime + 0.05;
  while (nextSwingAt < audio.currentTime + 0.15) {
    grooveHits(activeMode, swingBeat).forEach(({ sound, offset, velocity }) => {
      playDrum(sound, nextSwingAt + offset, velocity);
    });
    nextSwingAt += beatSeconds(activeMode);
    swingBeat++;
  }
}

function startSwing() {
  if (!started || !swingOn || swingTimer) return;
  nextSwingAt = audio.currentTime + 0.05;
  swingBeat = 0;
  scheduleSwing();
  swingTimer = setInterval(scheduleSwing, 40);
}

function stopSwing(cutHits = true) {
  clearInterval(swingTimer);
  swingTimer = undefined;
  if (!cutHits) return;
  scheduledDrums.forEach((source) => {
    try { source.stop(); } catch { /* A hit may have finished already. */ }
  });
  scheduledDrums.clear();
}

function showSwing() {
  swingButton.setAttribute('aria-pressed', String(swingOn));
  swingButton.setAttribute('aria-label', swingOn ? 'Выключить ударные' : 'Включить ударные');
}

function showSound() {
  document.querySelector('#sound-label').textContent = muted ? 'выкл' : 'вкл';
  soundButton.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
  soundButton.setAttribute('aria-pressed', String(!muted));
}

function playSound(gesture, instrument = activeInstrument) {
  if (!gesture || !started) return;
  const time = audio.currentTime + 0.005;
  if (!muted) {
    const harmony = `${gesture.mode}:${gesture.name}`;
    const release = RELEASE_SECONDS[gesture.mode];
    const voices = routeGesture(gesture, instrument);
    if (soundingHarmony !== harmony) releaseVoices(() => true, time, release.harmony);
    else if (chordKinds.has(gesture.kind)) releaseVoices((voice) => voice.role === 'harmony', time, release.harmony);
    if (melodicKinds.has(gesture.kind)) {
      const victims = leadVictims(activeVoices, time, voices.length, instrument);
      victims.forEach((victim) => releaseVoices((voice) => voice === victim, time, release.lead));
    }
    soundingHarmony = harmony;
    const scale = gesture.notes.length > 1 ? Math.min(0.74, 1 / Math.sqrt(gesture.notes.length)) : 1;
    const hasSax = voices.some(({ voice }) => voice === 'sax');
    voices.forEach(({ note, voice }, index) => {
      const at = time + index * gesture.strum;
      const duration = gesture.kind === 'approach' && index === 0 ? 0.09 : gesture.duration;
      if (voice === 'sax') playSax(note, at, gesture.velocity * (gesture.kind === 'delete' ? scale : 1), duration);
      else playPiano(note, at, gesture.velocity * scale * (hasSax ? 0.65 : 1), duration, gesture.mode,
        chordKinds.has(gesture.kind) ? 'harmony' : melodicKinds.has(gesture.kind) ? 'lead' : 'bass');
    });
  }
}

function updateText(value) {
  input.value = value;
}

function showMode(mode) {
  document.body.dataset.mode = mode;
  modeButtons.forEach((button) => {
    const selected = button.dataset.mode === mode;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function showInstrument(instrument) {
  instrumentButtons.forEach((button) => {
    const selected = button.dataset.instrument === instrument;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function stopReplay() {
  replayTimers.forEach(clearTimeout);
  replayTimers.length = 0;
  replaying = false;
  input.readOnly = false;
  modeButtons.forEach((button) => { button.disabled = false; });
  instrumentButtons.forEach((button) => { button.disabled = false; });
  showMode(activeMode);
  showInstrument(activeInstrument);
  updateText(finalText);
  document.querySelector('#replay-icon').textContent = '▶';
  document.querySelector('#replay-label').textContent = 'Проиграть';
  replayButton.setAttribute('aria-label', 'Проиграть запись');
  replayButton.setAttribute('aria-pressed', 'false');
}

function startReplay() {
  if (!events.length) return;
  audio.resume();
  releaseVoices(() => true, audio.currentTime + 0.005);
  soundingHarmony = null;
  finalText = input.value;
  replaying = true;
  input.readOnly = true;
  modeButtons.forEach((button) => { button.disabled = true; });
  instrumentButtons.forEach((button) => { button.disabled = true; });
  updateText('');
  document.querySelector('#replay-icon').textContent = '■';
  document.querySelector('#replay-label').textContent = 'Остановить';
  replayButton.setAttribute('aria-label', 'Остановить воспроизведение');
  replayButton.setAttribute('aria-pressed', 'true');

  events.forEach((event) => {
    replayTimers.push(setTimeout(() => {
      updateText(event.value);
      playSound(event.gesture, event.instrument || 'piano');
      if (event.gesture) showMode(event.gesture.mode);
      showInstrument(event.instrument || 'piano');
    }, event.at + 100));
  });
  replayTimers.push(setTimeout(stopReplay, events.at(-1).at + 700));
}

startButton.addEventListener('click', async () => {
  if (started) return;
  startButton.disabled = true;
  startButton.textContent = 'Загружаем звуки…';
  try {
    if (!audio) setupAudio();
    await audio.resume();
    if (!pianoBuffers.length) await loadSamples();
    started = true;
    if (swingOn) startSwing();
    input.disabled = false;
    soundButton.disabled = false;
    showSound();
    document.querySelector('#start-screen').classList.add('hidden');
    requestAnimationFrame(() => input.focus());
  } catch (error) {
    console.error(error);
    startButton.textContent = 'Не загрузилось — повторить';
    startButton.disabled = false;
  }
});

modeButtons.forEach((button) => button.addEventListener('click', () => {
  if (replaying) return;
  if (started && swingOn) stopSwing(false);
  if (audio) releaseVoices(() => true, audio.currentTime + 0.005);
  soundingHarmony = null;
  activeMode = button.dataset.mode;
  engine = createMusicEngine(activeMode);
  showMode(activeMode);
  if (started && swingOn) startSwing();
}));

instrumentButtons.forEach((button) => button.addEventListener('click', () => {
  if (replaying) return;
  activeInstrument = button.dataset.instrument;
  showInstrument(activeInstrument);
}));

swingButton.addEventListener('click', async () => {
  swingOn = !swingOn;
  showSwing();
  if (started) {
    if (swingOn) {
      await audio.resume();
      startSwing();
    } else stopSwing();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && swingOn) {
    swingOn = false;
    stopSwing();
    showSwing();
  }
});

function recordAction(action, value, now = performance.now()) {
  if (firstKeyAt === null) firstKeyAt = now;
  const gap = lastKeyAt === null ? Infinity : now - lastKeyAt;
  lastKeyAt = now;
  const gesture = engine.next(action, gap);
  const recorded = { at: Math.round(now - firstKeyAt), value, gesture, instrument: activeInstrument };
  events.push(recorded);
  playSound(gesture);
  replayButton.disabled = false;
}

function recordInput(event) {
  if (!started || replaying || event.isComposing) return;
  if (input.value === lastRecordedText && event.inputType?.includes('Composition')) return;
  clearTimeout(compositionFallbackTimer);
  const action = classifyInput(event, lastRecordedText, input.value);
  lastRecordedText = input.value;
  recordAction(action, input.value);
}

input.addEventListener('input', recordInput);
input.addEventListener('compositionend', (event) => {
  clearTimeout(compositionFallbackTimer);
  compositionFallbackTimer = setTimeout(() => {
    if (started && !replaying && input.value !== lastRecordedText) {
      recordInput({ inputType: 'insertFromComposition', data: event.data });
    }
  }, 25);
});
input.addEventListener('keydown', (event) => {
  if (!started || replaying || event.repeat) return;
  const emptyBackspace = event.key === 'Backspace' && input.selectionStart === 0 && input.selectionEnd === 0;
  const emptyDelete = event.key === 'Delete' && input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
  if (emptyBackspace || emptyDelete) recordAction({ kind: 'delete', text: '' }, input.value);
  const navigationKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Tab'];
  if (!event.metaKey && !event.ctrlKey && !event.altKey && navigationKeys.includes(event.key)) {
    recordAction({ kind: 'navigation', text: event.key }, input.value);
  }
});

replayButton.addEventListener('click', () => {
  if (replaying) stopReplay();
  else startReplay();
  closeSettings();
});
document.querySelector('#clear').addEventListener('click', () => {
  if (replaying) stopReplay();
  if (audio) releaseVoices(() => true, audio.currentTime + 0.005);
  soundingHarmony = null;
  events.length = 0;
  engine = createMusicEngine(activeMode);
  firstKeyAt = null;
  lastKeyAt = null;
  lastRecordedText = '';
  finalText = '';
  updateText('');
  replayButton.disabled = true;
  closeSettings();
});
soundButton.addEventListener('click', () => {
  if (!started) return;
  muted = !muted;
  master.gain.setTargetAtTime(muted ? 0 : 0.8, audio.currentTime, 0.025);
  showSound();
});

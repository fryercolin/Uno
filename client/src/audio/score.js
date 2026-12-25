// Ambient music that writes itself: a slow chord walk per theme with short phrases that repeat, vary and rest.
import { between, envelope, midi, noise, pick, tone } from './synth.js';

const AHEAD = 1.4; // seconds scheduled in advance, enough to survive a busy frame or a throttled timer
const MAX_NOTES = 26;

/** A phrase remembers itself: played, answered with a changed ending, then left to rest. */
class Phrase {
  constructor({ steps, density, low, high }) {
    Object.assign(this, { steps, density, low, high });
    this.rest = 1;
    this.plays = 0;
    this.notes = [];
  }

  /** Called at the start of every phrase length. */
  turn() {
    if (this.rest > 0) { this.rest--; this.silent = true; return; }
    this.silent = false;
    if (this.plays === 0) this.#compose();
    else this.#vary();
    this.plays++;
    if (this.plays > 2 + Math.floor(Math.random() * 2)) {
      this.plays = 0;
      this.rest = 1 + Math.floor(Math.random() * 2);
    }
  }

  #compose() {
    this.notes = [];
    let degree = Math.round(between(this.low, this.high));
    for (let step = 0; step < this.steps; step++) {
      const onBeat = step % 2 === 0;
      if (Math.random() > this.density * (onBeat ? 1.3 : 0.6)) continue;
      const centre = (this.low + this.high) / 2;
      degree += pick([-2, -1, -1, 1, 1, 2]) + Math.round((centre - degree) * 0.2);
      degree = Math.max(this.low, Math.min(this.high, degree));
      this.notes[step] = { degree, soft: onBeat ? 1 : 0.7 };
    }
  }

  #vary() {
    for (let step = Math.floor(this.steps * 0.6); step < this.steps; step++) {
      if (this.notes[step] && Math.random() < 0.6) this.notes[step].degree += pick([-1, 1, 2]);
    }
  }

  at(step) { return this.silent ? undefined : this.notes[step]; }
}

/** Walks a chord map; each chord lists where it may go next. */
class Harmony {
  constructor(chords) {
    this.chords = chords;
    this.index = 0;
  }

  next() { this.index = pick(this.chords[this.index].to); return this.now; }
  get now() { return this.chords[this.index]; }
}

/** Degree 0.. of a scale as a MIDI note, continuing through the octaves. */
const degreeNote = (scale, root, degree) => root + 12 * Math.floor(degree / scale.length) + scale[((degree % scale.length) + scale.length) % scale.length];

/** A looping filtered-noise bed (wind, rain, air) with a slow swell. @returns {AudioScheduledSourceNode[]} */
function bed(s, { type, f, q, gain, swell, rate }) {
  const { ctx, out } = s;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  src.buffer = s.noise;
  src.loop = true;
  filter.type = type;
  filter.frequency.value = f;
  filter.Q.value = q;
  amp.gain.value = gain;
  lfo.frequency.value = rate;
  depth.gain.value = gain * swell;
  lfo.connect(depth).connect(amp.gain);
  src.connect(filter).connect(amp).connect(out);
  src.start();
  lfo.start();
  return [src, lfo];
}

/** A chord that breathes in and out through a low-pass filter. */
function pad(s, t, notes, { length, gain, cutoff, type = 'triangle', spread = 6 }) {
  const { ctx } = s;
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  filter.type = 'lowpass';
  filter.Q.value = 0.4;
  filter.frequency.setValueAtTime(cutoff * 0.6, t);
  filter.frequency.linearRampToValueAtTime(cutoff, t + length * 0.45);
  filter.frequency.linearRampToValueAtTime(cutoff * 0.55, t + length);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + length * 0.35);
  amp.gain.setValueAtTime(gain, t + length * 0.6);
  amp.gain.linearRampToValueAtTime(0, t + length);
  filter.connect(amp).connect(s.out);
  let last;
  for (const note of notes) {
    for (const detune of [-spread, spread]) {
      last = ctx.createOscillator();
      last.type = type;
      last.frequency.value = midi(note);
      last.detune.value = detune + between(-1.5, 1.5);
      last.connect(filter);
      last.start(t);
      last.stop(t + length + 0.05);
    }
  }
  last.onended = () => amp.disconnect();
}

/** Two-operator FM: electric piano with a low ratio, glassy bell with a high one. */
function fm(s, t, f, { gain, decay, ratio, depth, brightness = 0.25, attack = 0.005, pan = 0 }) {
  if (!s.take(t + decay)) return;
  const { ctx } = s;
  const carrier = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const index = ctx.createGain();
  const amp = ctx.createGain();
  const place = ctx.createStereoPanner();
  carrier.frequency.value = f;
  mod.frequency.value = f * ratio;
  place.pan.value = pan;
  envelope(index.gain, t, f * depth, 0.002, decay * brightness);
  envelope(amp.gain, t, gain, attack, decay);
  mod.connect(index).connect(carrier.frequency);
  carrier.connect(amp).connect(place).connect(s.out);
  for (const osc of [carrier, mod]) { osc.start(t); osc.stop(t + decay + 0.05); }
  carrier.onended = () => place.disconnect();
}

const SCORES = {
  /** Kalimba over warm air. */
  island(s) {
    const scale = [0, 2, 4, 7, 9];
    const harmony = new Harmony([
      { root: 50, pad: [62, 66, 69, 76], to: [1, 2, 3] },
      { root: 47, pad: [62, 66, 71, 73], to: [2, 3] },
      { root: 43, pad: [62, 66, 71, 74], to: [0, 3, 4] },
      { root: 45, pad: [61, 64, 69, 71], to: [0, 1, 4] },
      { root: 40, pad: [62, 67, 71, 78], to: [2, 3] },
    ]);
    const lead = new Phrase({ steps: 16, density: 0.36, low: 5, high: 11 });
    const pluck = (t, note, gain, pan) => {
      if (!s.take(t + 1.6)) return;
      const place = s.ctx.createStereoPanner();
      place.pan.value = pan;
      place.connect(s.out);
      tone(s.ctx, place, { t, f: midi(note) * 5.4, gain: gain * 0.1, decay: 0.06 });
      tone(s.ctx, place, { t, f: midi(note) * 2, gain: gain * 0.16, decay: 0.5 });
      tone(s.ctx, place, { t, f: midi(note), gain, attack: 0.004, decay: 1.5 });
      setTimeout(() => place.disconnect(), (t - s.ctx.currentTime + 2) * 1000);
    };
    let chord = harmony.now;
    let nextBird = 12;
    return {
      stepSeconds: 60 / 74 / 2,
      beds: () => bed(s, { type: 'bandpass', f: 520, q: 0.5, gain: 0.02, swell: 0.7, rate: 0.07 }),
      step(i, t) {
        const beat = i % 16;
        if (i % 32 === 0) {
          chord = i ? harmony.next() : harmony.now;
          pad(s, t, chord.pad, { length: 32 * this.stepSeconds * 1.12, gain: 0.014, cutoff: 950 });
        }
        if (beat === 0) lead.turn();
        if (beat === 0 || (beat === 10 && Math.random() < 0.6)) {
          if (s.take(t + 1.5)) tone(s.ctx, s.out, { t, f: midi(chord.root), gain: 0.085, attack: 0.03, decay: 1.4 });
        }
        // A light broken chord keeps time when the phrase rests.
        if (beat % 4 === 2 && Math.random() < 0.55) pluck(t + between(0, 0.02), pick(chord.pad), 0.045, between(-0.5, 0.5));
        const note = lead.at(beat);
        if (note) pluck(t + between(0, 0.025), degreeNote(scale, 62, note.degree - 5), 0.09 * note.soft, between(-0.25, 0.25));
        if (--nextBird < 0) {
          nextBird = Math.floor(between(40, 110));
          const f = between(2300, 3300);
          for (let n = 0; n < 2 + Math.floor(Math.random() * 3); n++) tone(s.ctx, s.out, { t: t + n * 0.13, f, to: f * pick([1.18, 0.86, 1.3]), glide: 0.07, gain: 0.006, attack: 0.015, decay: 0.07 });
        }
      },
    };
  },

  /** Electric piano, a sleepy bass and rain. */
  lounge(s) {
    const scale = [0, 2, 3, 5, 7, 9, 10];
    const harmony = new Harmony([
      { root: 38, keys: [60, 64, 65, 69], to: [1, 2, 4] },
      { root: 43, keys: [59, 65, 69, 76], to: [2, 3] },
      { root: 36, keys: [59, 62, 64, 71], to: [3, 4, 0] },
      { root: 41, keys: [57, 60, 64, 67], to: [0, 4, 5] },
      { root: 45, keys: [60, 64, 67, 71], to: [0, 1] },
      { root: 40, keys: [59, 62, 67, 74], to: [4, 0] },
    ]);
    const lead = new Phrase({ steps: 16, density: 0.32, low: 4, high: 11 });
    let chord = harmony.now;
    const keys = (t, gain) => chord.keys.forEach((note, n) => fm(s, t + n * between(0.006, 0.02), midi(note), { gain, decay: 2.6, ratio: 1, depth: 0.9, brightness: 0.22, pan: -0.2 + n * 0.12 }));
    return {
      stepSeconds: 60 / 63 / 2,
      swing: 0.14,
      beds: () => [
        ...bed(s, { type: 'highpass', f: 3800, q: 0.2, gain: 0.0042, swell: 0.35, rate: 0.05 }),
        ...bed(s, { type: 'lowpass', f: 190, q: 0.3, gain: 0.016, swell: 0.4, rate: 0.03 }),
      ],
      step(i, t) {
        const beat = i % 16;
        if (i % 16 === 0) { chord = i ? harmony.next() : harmony.now; lead.turn(); keys(t, 0.052); }
        else if (beat === 7 && Math.random() < 0.55) keys(t, 0.032);
        else if (beat === 11 && Math.random() < 0.35) keys(t, 0.026);
        const bass = { 0: chord.root, 6: chord.root + 7, 8: chord.root + pick([0, 12]), 14: chord.root + pick([-1, 2, 5]) }[beat];
        if (bass && (beat === 0 || Math.random() < 0.6) && s.take(t + 0.9)) {
          tone(s.ctx, s.out, { t, f: midi(bass), gain: 0.115, attack: 0.012, decay: 0.85 });
          tone(s.ctx, s.out, { t, type: 'triangle', f: midi(bass) * 2, gain: 0.016, attack: 0.006, decay: 0.25 });
        }
        if (beat % 4 === 2) noise(s.ctx, s.out, s.noise, { t, f: 5200, to: 3600, q: 0.5, gain: 0.011, attack: 0.05, decay: 0.16 });
        const note = lead.at(beat);
        if (note) fm(s, t + between(0, 0.03), midi(degreeNote(scale, 62, note.degree)), { gain: 0.05 * note.soft, decay: 1.7, ratio: 3, depth: 0.35, brightness: 0.12, pan: 0.25 });
        if (Math.random() < 0.3) noise(s.ctx, s.out, s.noise, { t: t + between(0, 0.4), f: between(1400, 3600), q: 5, gain: between(0.006, 0.02), attack: 0.001, decay: between(0.008, 0.02) }); // the fire
      },
    };
  },

  /** Long glassy chords, distant bells and a slow pulse. */
  station(s) {
    const scale = [0, 2, 5, 7, 10];
    const harmony = new Harmony([
      { root: 33, pad: [57, 64, 69, 71], to: [1, 2] },
      { root: 29, pad: [57, 60, 67, 72], to: [2, 3, 0] },
      { root: 36, pad: [55, 62, 67, 71], to: [0, 3] },
      { root: 31, pad: [57, 62, 66, 71], to: [0, 1, 4] },
      { root: 38, pad: [57, 60, 64, 69], to: [1, 2] },
    ]);
    const lead = new Phrase({ steps: 32, density: 0.13, low: 3, high: 10 });
    const pulse = new Phrase({ steps: 16, density: 0.5, low: 0, high: 5 });
    const echo = s.ctx.createDelay(1.5);
    const feedback = s.ctx.createGain();
    const damp = s.ctx.createBiquadFilter();
    const wet = s.ctx.createGain();
    const stepSeconds = 60 / 70 / 2;
    echo.delayTime.value = stepSeconds * 3;
    feedback.gain.value = 0.42;
    damp.type = 'lowpass';
    damp.frequency.value = 1900;
    wet.gain.value = 0.5;
    echo.connect(damp).connect(feedback).connect(echo);
    damp.connect(wet).connect(s.out);
    const far = { ctx: s.ctx, out: s.ctx.createGain(), take: s.take };
    far.out.connect(s.out);
    far.out.connect(echo);
    let chord = harmony.now;
    return {
      stepSeconds,
      beds: () => bed(s, { type: 'lowpass', f: 260, q: 0.6, gain: 0.018, swell: 0.5, rate: 0.045 }),
      step(i, t) {
        if (i % 32 === 0) {
          chord = i ? harmony.next() : harmony.now;
          const length = 32 * stepSeconds * 1.3;
          pad(s, t, chord.pad, { length, gain: 0.015, cutoff: 1150, type: 'sawtooth', spread: 7 });
          pad(s, t, [chord.root + 12, chord.root + 19], { length, gain: 0.014, cutoff: 260, spread: 3 });
          lead.turn();
        }
        if (i % 16 === 0) pulse.turn();
        const bell = lead.at(i % 32);
        if (bell) fm(far, t + between(0, 0.03), midi(degreeNote(scale, 69, bell.degree)), { gain: 0.034 * bell.soft, decay: 3, ratio: 3.51, depth: 0.7, brightness: 0.14, pan: between(-0.6, 0.6) });
        const dot = pulse.at(i % 16);
        if (dot && s.take(t + 0.5)) tone(s.ctx, far.out, { t, type: 'triangle', f: midi(degreeNote(scale, 57, dot.degree)), gain: 0.03 * dot.soft, attack: 0.012, decay: 0.32 });
      },
      dispose: () => { far.out.disconnect(); wet.disconnect(); feedback.disconnect(); },
    };
  },
};

/** One theme's music with its own fader. */
export function createScore(ctx, themeId, destination, noiseBuffer) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(destination);
  let ends = [];
  const session = {
    ctx, out, noise: noiseBuffer,
    /** Claims a voice until `end`, or refuses when the mix is already busy. */
    take(end) {
      ends = ends.filter((t) => t > ctx.currentTime);
      if (ends.length >= MAX_NOTES) return false;
      ends.push(end);
      return true;
    },
  };
  const score = SCORES[themeId](session);
  const beds = score.beds();
  let step = 0;
  let next = ctx.currentTime + 0.15;
  let stopped = false;

  const pump = () => {
    if (stopped || ctx.state !== 'running') return;
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05; // the page was asleep: carry on from here
    while (next < ctx.currentTime + AHEAD) {
      const late = step % 2 ? (score.swing ?? 0) * score.stepSeconds : 0;
      score.step(step++, next + late);
      next += score.stepSeconds;
    }
  };
  const timer = setInterval(pump, 300);
  pump();

  return {
    fade(level, seconds) {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(level, now + seconds);
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      for (const node of beds) node.stop();
      score.dispose?.();
      out.disconnect();
    },
  };
}

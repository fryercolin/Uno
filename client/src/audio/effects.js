// Table sounds. Each recipe schedules its parts from time t and returns when the last one ends.
import { between, mallet, midi, noise, tone } from './synth.js';

const flick = (c, t, gain = 0.2, bright = 1) => noise(c.ctx, c.out, c.noise, { t, f: between(2100, 2800) * bright, to: 1100 * bright, q: 0.9, gain, decay: 0.045 });
const thud = (c, t, gain = 0.3, f = 150) => {
  noise(c.ctx, c.out, c.noise, { t, type: 'lowpass', f: 700, q: 0.5, gain: gain * 0.5, decay: 0.035 });
  return tone(c.ctx, c.out, { t, f, to: f * 0.5, gain, decay: 0.1 });
};

export const EFFECTS = {
  deal: (c, t) => flick(c, t, 0.27, between(0.9, 1.15)),
  draw(c, t) {
    noise(c.ctx, c.out, c.noise, { t, f: between(850, 1050), to: 2700, q: 1.1, gain: 0.27, attack: 0.05, decay: 0.08 });
    return flick(c, t + 0.12, 0.2, 1.15);
  },
  play(c, t) {
    const lean = between(0.94, 1.08);
    noise(c.ctx, c.out, c.noise, { t, type: 'highpass', f: 2400, q: 0.4, gain: 0.2, decay: 0.022 });
    tone(c.ctx, c.out, { t, type: 'triangle', f: 640 * lean, to: 420 * lean, gain: 0.13, decay: 0.035 });
    return thud(c, t + 0.004, 0.36, 168 * lean);
  },
  land: (c, t) => thud(c, t, 0.2, between(112, 130)),
  shuffle(c, t) {
    let at = t;
    for (let i = 0; i < 13; i++) {
      flick(c, at, 0.06 + i * 0.006, 0.75 + i * 0.03);
      at += 0.058 - i * 0.0024;
    }
    return thud(c, at + 0.05, 0.24, 140);
  },
  swap(c, t) {
    for (const [side, delay] of [[-0.6, 0], [0.6, 0.13]]) {
      const pan = c.ctx.createStereoPanner();
      pan.pan.setValueAtTime(side, t + delay);
      pan.pan.linearRampToValueAtTime(-side, t + delay + 0.3);
      pan.connect(c.out);
      noise(c.ctx, pan, c.noise, { t: t + delay, f: 700, to: 1900, q: 1.6, gain: 0.24, attack: 0.13, decay: 0.17 });
    }
    return thud(c, t + 0.42, 0.2, 135);
  },
  click(c, t) {
    noise(c.ctx, c.out, c.noise, { t, f: 3200, q: 0.8, gain: 0.07, decay: 0.01 });
    return tone(c.ctx, c.out, { t, f: 760, to: 480, gain: 0.12, decay: 0.035 });
  },
  tick(c, t) {
    tone(c.ctx, c.out, { t, f: 1480, to: 1250, gain: 0.06, decay: 0.03 });
    return tone(c.ctx, c.out, { t, f: 910, to: 840, gain: 0.16, decay: 0.05 });
  },
  yourTurn(c, t) {
    mallet(c.ctx, c.out, t, midi(67), 0.2, 0.35);
    return mallet(c.ctx, c.out, t + 0.12, midi(74), 0.22, 0.6);
  },
  call(c, t) {
    [69, 73, 80].forEach((note, i) => mallet(c.ctx, c.out, t + i * 0.075, midi(note), 0.22, 0.45));
    noise(c.ctx, c.out, c.noise, { t: t + 0.15, type: 'highpass', f: 5200, q: 0.3, gain: 0.05, attack: 0.01, decay: 0.24 });
    return tone(c.ctx, c.out, { t: t + 0.15, f: midi(92), gain: 0.04, decay: 0.5 });
  },
  catch(c, t) {
    noise(c.ctx, c.out, c.noise, { t, f: 1700, q: 0.7, gain: 0.36, decay: 0.05 });
    thud(c, t, 0.34, 190);
    tone(c.ctx, c.out, { t: t + 0.08, type: 'triangle', f: 620, to: 300, glide: 0.16, gain: 0.17, decay: 0.18 });
    return tone(c.ctx, c.out, { t: t + 0.27, type: 'triangle', f: 430, to: 190, glide: 0.2, gain: 0.16, decay: 0.24 });
  },
  skip(c, t) {
    tone(c.ctx, c.out, { t, f: 360, to: 780, glide: 0.09, gain: 0.17, decay: 0.12 });
    tone(c.ctx, c.out, { t: t + 0.12, f: 700, to: 300, glide: 0.11, gain: 0.15, decay: 0.13 });
    return thud(c, t + 0.25, 0.2, 145);
  },
  flip(c, t) {
    noise(c.ctx, c.out, c.noise, { t, f: 500, to: 2600, q: 1.8, gain: 0.2, attack: 0.12, decay: 0.09 });
    noise(c.ctx, c.out, c.noise, { t: t + 0.19, f: 2600, to: 450, q: 1.8, gain: 0.2, attack: 0.05, decay: 0.2 });
    mallet(c.ctx, c.out, t + 0.03, midi(72), 0.09, 0.2);
    return mallet(c.ctx, c.out, t + 0.25, midi(65), 0.11, 0.35);
  },
  stack(c, t) {
    thud(c, t, 0.36, 128);
    thud(c, t + 0.1, 0.38, 104);
    tone(c.ctx, c.out, { t: t + 0.1, type: 'triangle', f: 98, to: 74, gain: 0.2, decay: 0.42 });
    return noise(c.ctx, c.out, c.noise, { t: t + 0.1, type: 'lowpass', f: 420, q: 1, gain: 0.2, decay: 0.2 });
  },
  win(c, t) {
    [62, 66, 69, 73, 76, 81].forEach((note, i) => mallet(c.ctx, c.out, t + i * 0.095, midi(note), 0.17, 0.75));
    for (const note of [50, 57, 66, 73, 76]) tone(c.ctx, c.out, { t: t + 0.55, type: 'triangle', f: midi(note), gain: 0.055, attack: 0.09, decay: 1.7, detune: between(-5, 5) });
    noise(c.ctx, c.out, c.noise, { t: t + 0.5, type: 'highpass', f: 6000, q: 0.3, gain: 0.04, attack: 0.05, decay: 1 });
    return t + 2.4;
  },
  lose(c, t) {
    [69, 65, 62].forEach((note, i) => tone(c.ctx, c.out, { t: t + i * 0.2, type: 'triangle', f: midi(note), gain: 0.13, attack: 0.02, decay: 0.55 }));
    return tone(c.ctx, c.out, { t: t + 0.6, f: midi(50), gain: 0.15, attack: 0.03, decay: 0.9 });
  },
  emote(c, t) {
    const lean = between(0.9, 1.15);
    tone(c.ctx, c.out, { t, f: 280 * lean, to: 860 * lean, glide: 0.06, gain: 0.2, decay: 0.075 });
    return noise(c.ctx, c.out, c.noise, { t: t + 0.05, f: 3000, q: 0.8, gain: 0.05, decay: 0.014 });
  },
  error(c, t) {
    thud(c, t, 0.22, 165);
    return thud(c, t + 0.13, 0.24, 132);
  },
};

/** Milliseconds during which a repeat of the same sound is dropped. */
export const MIN_GAP = { deal: 26, land: 45, draw: 45, play: 40, click: 30, emote: 90, tick: 400 };

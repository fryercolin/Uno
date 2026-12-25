// Small building blocks: every sound is made of shaped oscillators and filtered noise.

export const midi = (note) => 440 * 2 ** ((note - 69) / 12);
export const between = (a, b) => a + Math.random() * (b - a);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function noiseBuffer(ctx, seconds = 2) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** A soft room, generated rather than recorded. */
export function roomImpulse(ctx, seconds = 2.2, decay = 3.2) {
  const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      // Higher frequencies die first, as they do in a furnished room.
      smooth += (Math.random() * 2 - 1 - smooth) * (0.7 - 0.55 * t);
      data[i] = smooth * (1 - t) ** decay;
    }
  }
  return buffer;
}

/** Fast attack, exponential decay. Leaves the parameter silent, so stopping never clicks. */
export function envelope(param, t, peak, attack, decay) {
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  param.setValueAtTime(0, t + attack + decay + 0.005);
}

/**
 * One oscillator with an envelope. @returns {number} when it ends
 * @param {{ t: number, f: number, to?: number, glide?: number, type?: OscillatorType, gain?: number, attack?: number, decay?: number, detune?: number }} o
 */
export function tone(ctx, out, { t, f, to, glide, type = 'sine', gain = 0.2, attack = 0.003, decay = 0.2, detune = 0 }) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.detune.value = detune;
  osc.frequency.setValueAtTime(f, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + (glide ?? attack + decay));
  envelope(amp.gain, t, gain, attack, decay);
  osc.connect(amp).connect(out);
  const end = t + attack + decay + 0.02;
  osc.start(t);
  osc.stop(end);
  osc.onended = () => amp.disconnect();
  return end;
}

/** Filtered noise with an envelope, for paper, air and wood. */
export function noise(ctx, out, source, { t, type = 'bandpass', f = 1500, to, q = 1, gain = 0.2, attack = 0.002, decay = 0.05 }) {
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  src.buffer = source;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(f, t);
  if (to) filter.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
  envelope(amp.gain, t, gain, attack, decay);
  src.connect(filter).connect(amp).connect(out);
  const end = t + attack + decay + 0.02;
  src.start(t, Math.random() * 1.5);
  src.stop(end);
  src.onended = () => amp.disconnect();
  return end;
}

/** A struck wooden bar: the fundamental rings, the overtone is only the knock. */
export function mallet(ctx, out, t, f, gain = 0.2, decay = 0.5) {
  tone(ctx, out, { t, f: f * 3.93, gain: gain * 0.28, decay: decay * 0.16 });
  tone(ctx, out, { t, f: f * 9.2, gain: gain * 0.07, decay: 0.03 });
  return tone(ctx, out, { t, f, gain, attack: 0.004, decay });
}

// All sound in the game. Nothing is recorded: effects and music are synthesized with WebAudio.
import { EFFECTS, MIN_GAP } from './effects.js';
import { createScore } from './score.js';
import { noiseBuffer, roomImpulse } from './synth.js';

const MAX_VOICES = 12;
const CROSSFADE = 3.5;
const MUSIC_GAIN = 1.9;
const loudness = (v) => Math.min(1, Math.max(0, v || 0)) ** 1.7; // sliders feel even when gain is curved

export function createAudio({ music = 0.4, sfx = 0.7 } = {}) {
  let volumes = { music, sfx };
  let themeId = null;
  let g = null; // the audio graph, built on the first gesture
  let score = null;
  let voices = [];
  const lastPlayed = {};

  function build() {
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Context) return null;
    const ctx = new Context({ latencyHint: 'interactive' });
    const master = ctx.createDynamicsCompressor();
    master.threshold.value = -9;
    master.knee.value = 8;
    master.ratio.value = 10;
    master.attack.value = 0.002;
    master.release.value = 0.16;
    master.connect(ctx.destination);
    const room = ctx.createConvolver();
    room.buffer = roomImpulse(ctx);
    room.connect(master);
    const bus = (level, send) => {
      const gain = ctx.createGain();
      const wet = ctx.createGain();
      gain.gain.value = level;
      wet.gain.value = send;
      gain.connect(master);
      gain.connect(wet).connect(room);
      return gain;
    };
    return { ctx, sfx: bus(loudness(volumes.sfx), 0.1), music: bus(loudness(volumes.music) * MUSIC_GAIN, 0.34), noise: noiseBuffer(ctx) };
  }

  const wake = () => {
    if (g && !document.hidden && g.ctx.state !== 'running') g.ctx.resume().then(syncScore, () => {});
  };

  function syncScore() {
    if (!g || !themeId || g.ctx.state !== 'running') return;
    // Silent music costs battery for nothing.
    const wanted = volumes.music > 0 ? themeId : null;
    if (score?.id === wanted) return;
    if (score) {
      const old = score;
      old.player.fade(0, CROSSFADE);
      setTimeout(() => old.player.stop(), CROSSFADE * 1000 + 200);
    }
    score = wanted && { id: wanted, player: createScore(g.ctx, wanted, g.music, g.noise) };
    score?.player.fade(1, CROSSFADE);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) g?.ctx.suspend().catch(() => {});
    else wake();
  });

  return {
    /** Call from a user gesture; browsers refuse to start sound any other way. Safe to call repeatedly. */
    unlock() {
      if (g && g.ctx.state === 'running') return;
      g ??= build();
      wake();
      syncScore();
    },

    setVolumes(next) {
      volumes = { ...volumes, ...next };
      if (!g) return;
      const now = g.ctx.currentTime;
      g.sfx.gain.setTargetAtTime(loudness(volumes.sfx), now, 0.03);
      g.music.gain.setTargetAtTime(loudness(volumes.music) * MUSIC_GAIN, now, 0.08);
      syncScore();
    },

    setTheme(id) {
      themeId = id;
      syncScore();
    },

    play(name) {
      const recipe = EFFECTS[name];
      if (!recipe || !g || g.ctx.state !== 'running' || volumes.sfx <= 0) return;
      const { ctx } = g;
      const now = ctx.currentTime;
      if (now - (lastPlayed[name] ?? -1) < (MIN_GAP[name] ?? 60) / 1000) return;
      lastPlayed[name] = now;
      voices = voices.filter((v) => v.ends > now);
      if (voices.length >= MAX_VOICES) {
        const [oldest] = voices.splice(0, 1);
        oldest.out.gain.setTargetAtTime(0, now, 0.008);
      }
      const out = ctx.createGain();
      out.connect(g.sfx);
      const ends = recipe({ ctx, out, noise: g.noise }, now + 0.004);
      voices.push({ out, ends });
      setTimeout(() => out.disconnect(), (ends - now) * 1000 + 120);
    },
  };
}

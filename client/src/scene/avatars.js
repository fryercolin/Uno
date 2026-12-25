import * as THREE from 'three';
import { Batch, OUTPUT_CHUNKS, extrude, lathe, matrix, noise3, roundBox, smooth, tube } from './themes/kit.js';

// Each avatar is one skinned mesh: every part is rigidly or softly bound to a small shared skeleton, so a whole
// character animates in a single draw call. Extras (turn ring, sleep bubble) are separate and hidden when idle.

const RIG = { // bone: [parent, x, y, z]
  root: [null, 0, 0, 0], seat: ['root', 0, 0, 0], body: ['root', 0, 0.42, 0], head: ['body', 0, 1.18, 0],
  earL: ['head', -0.4, 1.95, 0], earR: ['head', 0.4, 1.95, 0],
  armL: ['body', -0.44, 1.0, 0.08], foreL: ['armL', -0.44, 0.76, 0.08], armR: ['body', 0.44, 1.0, 0.08], foreR: ['armR', 0.44, 0.76, 0.08],
  tail1: ['body', 0.3, 0.55, -0.34], tail2: ['tail1', 0.56, 0.72, -0.42], tail3: ['tail2', 0.66, 1.02, -0.42],
  eyes: ['head', 0, 1.56, 0.4], happy: ['head', 0, 1.56, 0.4], smile: ['head', 0, 1.36, 0.45], mouth: ['head', 0, 1.34, 0.45], brows: ['head', 0, 1.75, 0.45],
};
const BONES = Object.keys(RIG);
const INK = 0x1d1626;
const CREAM = 0xfff0d8;

class Sculpt extends Batch {
  constructor(overrides = {}) {
    super();
    this.rig = Object.fromEntries(BONES.map((b) => [b, [...(overrides[b] ?? RIG[b].slice(1))]]));
    this.si = []; this.sw = []; this.aux = [];
  }

  /** bone: a name, or fn(v) -> [boneA, boneB, weightOfB]. gloss and glow are 0..1. */
  part(geo, { bone = 'body', gloss = 0, glow = 0, ...opts } = {}) {
    const from = this.pos.length;
    this.add(geo, opts);
    const p = new THREE.Vector3();
    for (let i = from; i < this.pos.length; i += 3) {
      p.fromArray(this.pos, i);
      const [a, b, w] = typeof bone === 'function' ? bone(p) : [bone, bone, 0];
      this.si.push(BONES.indexOf(a), BONES.indexOf(b), 0, 0);
      this.sw.push(1 - w, w, 0, 0);
      this.aux.push(gloss, glow);
    }
    return this;
  }

  ball(at, r, opts = {}) {
    const { seg = 24, ...rest } = opts;
    const size = Math.max(...[r].flat());
    const n = Math.min(seg, Math.max(7, Math.round(9 + size * 30)));
    return this.part(new THREE.SphereGeometry(1, n, Math.max(5, Math.round(n * 0.62))), { at, scale: r, ...rest });
  }

  pair(fn) { fn(-1, 'L'); fn(1, 'R'); return this; }

  geometry() {
    const g = super.geometry();
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 2));
    return g;
  }
}

const blend = (a, b, from, to, axis = 'y') => (p) => [a, b, smooth(from, to, p[axis])];
const fadeTo = (hex, y0, y1, amount = 1) => {
  const target = new THREE.Color(hex);
  return (p, _n, c) => c.lerp(target, smooth(y0, y1, p.y) * amount);
};

// ------------------------------------------------------------ shared pieces

function pouf(s, color, trim, r = 0.6) {
  s.part(lathe([[0, 0.0], [r * 0.82, 0.0], [r * 0.98, 0.06], [r * 1.03, 0.17], [r, 0.29], [r * 0.86, 0.37], [r * 0.5, 0.41], [0, 0.415]], 32), { bone: 'seat', color, paint: fadeTo(INK, 0.16, -0.12, 0.45) });
  s.part(new THREE.TorusGeometry(r * 1.03, 0.035, 8, 32).rotateX(Math.PI / 2), { bone: 'seat', color: trim, at: [0, 0.18, 0] });
}

/** Two-bone arm hanging from the shoulder with a rounded paw. */
function arms(s, { color, paw, r = [0.13, 0.115], len = 0.44, pawR = 0.15, cuff, x = 0.44, y = 1.0, z = 0.08 }) {
  s.rig.armL = [-x, y, z]; s.rig.armR = [x, y, z];
  s.rig.foreL = [-x, y - len * 0.5, z]; s.rig.foreR = [x, y - len * 0.5, z];
  s.pair((k, id) => {
    const bone = blend(`fore${id}`, `arm${id}`, y - len * 0.72, y - len * 0.3);
    s.part(tube([[k * x, y + 0.02, z], [k * x, y - len * 0.5, z], [k * x, y - len, z]], r, { seg: 10, radial: 14 }), { bone, color });
    s.ball([k * x, y + 0.01, z], r[0] * 1.06, { bone: `arm${id}`, color, seg: 14 });
    s.ball([k * x, y - len - 0.02, z], [pawR, pawR * 0.95, pawR * 1.05], { bone: `fore${id}`, color: paw ?? color, seg: 16 });
    if (cuff) s.part(new THREE.TorusGeometry(r[1] * 1.12, 0.032, 8, 18).rotateX(Math.PI / 2), { bone: `fore${id}`, color: cuff, at: [k * x, y - len + 0.09, z] });
  });
}

function feet(s, { color, pad, x = 0.25, y = 0.52, z = 0.46, r = [0.17, 0.16, 0.2] }) {
  s.pair((k) => {
    s.ball([k * x, y, z], r, { color, seg: 18 });
    if (pad) s.ball([k * x, y + 0.01, z + r[2] * 0.72], [r[0] * 0.55, r[1] * 0.55, r[2] * 0.35], { color: pad, seg: 12 });
  });
}

/** Glossy bead eyes with a highlight. */
function eyes(s, { x = 0.25, y = 1.56, z = 0.52, r = [0.105, 0.14, 0.07], color = INK, turn = 0.35, glint = 0xffffff }) {
  s.rig.eyes = [0, y, z * 0.8]; s.rig.happy = [0, y, z * 0.8];
  s.pair((k) => {
    s.ball([k * x, y, z], r, { bone: 'eyes', color, gloss: 1, rot: [-0.08, k * turn, 0], seg: 18 });
    s.ball([k * x - 0.035, y + r[1] * 0.42, z + r[2] * 0.86], [0.036, 0.042, 0.02], { bone: 'eyes', color: glint, glow: 0.3, seg: 10 });
    s.ball([k * x + 0.04, y - r[1] * 0.42, z + r[2] * 0.84], 0.018, { bone: 'eyes', color: glint, glow: 0.4, seg: 8 });
  });
  happyEyes(s, { x, y, z: z + r[2] * 0.7, w: r[0] * 1.15, color, turn });
}

/** Upward arcs shown instead of the open eyes when the avatar is delighted. */
function happyEyes(s, { x, y, z, w = 0.12, color = INK, glow = 0, turn = 0.35, t = 0.028 }) {
  s.pair((k) => {
    s.part(tube([[-w, -w * 0.45, -0.02], [-w * 0.55, w * 0.35, 0.008], [0, w * 0.62, 0.015], [w * 0.55, w * 0.35, 0.008], [w, -w * 0.45, -0.02]], t, { seg: 12, radial: 7 }), { bone: 'happy', color, glow, at: [k * x, y, z], rot: [0, k * turn, 0] });
  });
}

function smile(s, { y, z, w = 0.1, drop = 0.05, t = 0.018, color = INK, glow = 0, bend = 0.03 }) {
  s.rig.smile = [0, y, z];
  s.part(tube([[-w, 0, -bend], [-w * 0.5, -drop * 0.8, 0], [0, -drop, bend * 0.4], [w * 0.5, -drop * 0.8, 0], [w, 0, -bend]], t, { seg: 14, radial: 7 }), { bone: 'smile', color, glow, at: [0, y, z] });
}

/** Open mouth, scaled up from nothing for laughs and gasps. */
function openMouth(s, { y, z, r = [0.13, 0.12, 0.05], tilt = -0.1, color = 0x5a1a2e, tongue = 0xff7f86, glow = 0 }) {
  s.rig.mouth = [0, y, z];
  s.ball([0, y, z], r, { bone: 'mouth', color, glow, rot: [tilt, 0, 0], seg: 18 });
  if (tongue) s.ball([0, y - r[1] * 0.42, z + r[2] * 0.45], [r[0] * 0.62, r[1] * 0.4, r[2] * 0.75], { bone: 'mouth', color: tongue, seg: 12 });
}

/** Slanted brows, only visible while angry. */
function brows(s, { x = 0.25, y = 1.76, z = 0.55, w = 0.13, color = INK, glow = 0, t = 0.04, turn = 0.35 }) {
  s.rig.brows = [0, y, z];
  s.pair((k) => s.part(tube([[-w * k, 0.055, -0.01], [0, 0, 0.012], [w * k * -1 * -1, 0, 0]].map(([a, b, c], i) => [i === 0 ? k * w : i === 2 ? -k * w : 0, i === 0 ? 0.07 : i === 2 ? -0.06 : 0.01, c]), t, { seg: 6, radial: 8 }), { bone: 'brows', color, glow, at: [k * x, y, z], rot: [0, k * turn, 0] }));
}

const blush = (s, x, y, z, color = 0xff8f8a, r = 0.085) => s.pair((k) => s.ball([k * x, y, z], [r, r * 0.62, 0.03], { bone: 'head', color, rot: [0, k * 0.65, 0], seg: 14 }));

// --------------------------------------------------------------- characters

const BUILD = {
  fox(s) {
    const fur = 0xf4701c; const dark = 0x4a2030;
    pouf(s, 0x2c7f8c, 0xffc86b);
    s.part(lathe([[0, 0.38], [0.36, 0.4], [0.47, 0.55], [0.46, 0.78], [0.36, 1.02], [0.27, 1.2], [0, 1.24]], 28), { color: fur });
    s.ball([0, 0.76, 0.2], [0.29, 0.34, 0.27], { color: CREAM });
    feet(s, { color: dark });
    arms(s, { color: fur, paw: dark, x: 0.42 });
    // scarf
    s.part(new THREE.TorusGeometry(0.3, 0.105, 12, 28).rotateX(Math.PI / 2 - 0.12), { color: 0x18a5a0, at: [0, 1.14, 0.03], scale: [1.08, 0.86, 1] });
    s.part(roundBox(0.17, 0.36, 0.08, 0.035), { color: 0x18a5a0, at: [0.17, 0.95, 0.35], rot: [-0.22, 0.25, 0.2], paint: (p, n, c) => { if (p.y < 0.86) c.set(0xffc86b); } });
    // head
    s.ball([0, 1.58, 0], [0.6, 0.5, 0.52], { bone: 'head', color: fur, seg: 32 });
    s.pair((k) => {
      s.part(new THREE.ConeGeometry(0.235, 0.42, 18), { bone: 'head', color: CREAM, at: [k * 0.5, 1.4, 0.14], rot: [0.1, k * -0.25, k * -2.0], scale: [1, 1, 0.8] });
      s.ball([k * 0.24, 1.42, 0.3], [0.26, 0.2, 0.24], { bone: 'head', color: CREAM });
    });
    s.part(new THREE.ConeGeometry(0.215, 0.44, 20).rotateX(Math.PI / 2), { bone: 'head', color: CREAM, at: [0, 1.42, 0.6], scale: [1, 0.8, 1], paint: (p, n, c) => { if (p.y > 1.46) c.set(fur); } });
    s.ball([0, 1.45, 0.765], [0.09, 0.075, 0.08], { bone: 'head', color: INK, gloss: 1, seg: 16 });
    s.rig.earL = [-0.33, 1.92, 0]; s.rig.earR = [0.33, 1.92, 0];
    s.pair((k, id) => {
      const g = { bone: `ear${id}`, rot: [0, k * 0.25, k * -0.26] };
      s.part(new THREE.ConeGeometry(0.235, 0.62, 18), { ...g, color: fur, at: [k * 0.38, 2.14, -0.02], scale: [1, 1, 0.55], paint: (p, n, c) => { if (p.y > 2.27) c.set(dark); } });
      s.part(new THREE.ConeGeometry(0.135, 0.4, 14), { ...g, color: CREAM, at: [k * 0.37, 2.075, 0.085], scale: [0.95, 1, 0.34] });
    });
    eyes(s, { x: 0.245, y: 1.62, z: 0.47, r: [0.095, 0.13, 0.065], turn: 0.42 });
    smile(s, { y: 1.33, z: 0.63, w: 0.09, drop: 0.045 });
    openMouth(s, { y: 1.3, z: 0.6, r: [0.11, 0.1, 0.06] });
    brows(s, { y: 1.81, z: 0.5 });
    // tail
    s.rig.tail1 = [0.3, 0.5, -0.3]; s.rig.tail2 = [0.66, 0.62, -0.36]; s.rig.tail3 = [0.82, 0.98, -0.36];
    const curl = (p) => (p.y > 0.8 ? ['tail2', 'tail3', smooth(0.8, 1.15, p.y)] : ['tail1', 'tail2', smooth(0.35, 0.65, p.x)]);
    s.part(tube([[0.2, 0.5, -0.26], [0.55, 0.5, -0.36], [0.8, 0.78, -0.38], [0.84, 1.16, -0.36], [0.72, 1.5, -0.34]], (u) => 0.075 + 0.185 * Math.sin(Math.min(1, u * 1.12) ** 0.85 * Math.PI) ** 0.8, { seg: 22, radial: 16 }), {
      bone: curl, color: fur, paint: (p, n, c) => { if (p.y > 1.2 + noise3(p.x * 9 + 9, p.z * 9 + 9, 1) * 0.12) c.set(CREAM); },
    });
    return 2.42;
  },

  owl(s) {
    const plum = 0x6a45b8; const deep = 0x3f2580; const lilac = 0xc9b2f5; const gold = 0xffb02e;
    pouf(s, 0xe0a13a, 0x7a4b1e);
    s.part(lathe([[0, 0.38], [0.4, 0.42], [0.56, 0.62], [0.6, 0.9], [0.54, 1.18], [0.4, 1.34], [0, 1.4]], 30), { bone: blend('body', 'head', 1.12, 1.42), color: plum });
    s.ball([0, 0.82, 0.26], [0.43, 0.42, 0.4], { color: lilac });
    for (const [y, n] of [[1.0, 2], [0.86, 3], [0.7, 2]]) {
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.18; const z = 0.26 + 0.4 * Math.sqrt(1 - (x / 0.43) ** 2 - ((y - 0.82) / 0.42) ** 2);
        s.part(extrude([[-0.055, 0.03], [0, -0.05], [0.055, 0.03], [0, 0.005]], 0.03, { bevel: 0.008, bevelSeg: 1 }), { color: plum, at: [x, y, z], rot: [(0.82 - y) * 1.6, x * 1.9, 0], scale: 1.15 });
      }
    }
    s.pair((k) => { for (const d of [-0.075, 0, 0.075]) s.ball([k * 0.2 + d, 0.45, 0.5], [0.045, 0.045, 0.11], { color: gold, seg: 10 }); });
    // wings
    s.rig.armL = [-0.54, 1.1, 0.0]; s.rig.armR = [0.54, 1.1, 0.0]; s.rig.foreL = [-0.6, 0.86, 0.04]; s.rig.foreR = [0.6, 0.86, 0.04];
    s.pair((k, id) => {
      const bone = blend(`fore${id}`, `arm${id}`, 0.72, 0.95);
      s.ball([k * 0.58, 0.9, 0.02], [0.12, 0.33, 0.25], { bone, color: deep, rot: [0.1, 0, k * 0.12], seg: 20 });
      [[0.64, 0.62, 0.13, 0.15], [0.655, 0.57, 0.0, 0.16], [0.64, 0.6, -0.13, 0.15]].forEach(([x, y, z, r]) => s.ball([k * x, y, z], [0.055, r, 0.085], { bone, color: deep, seg: 12, paint: fadeTo(plum, 0.62, 0.45, 0.8) }));
    });
    // head: wide with pointed tufts
    s.ball([0, 1.62, 0], [0.64, 0.5, 0.52], { bone: 'head', color: plum, seg: 32 });
    s.rig.earL = [-0.4, 1.95, 0]; s.rig.earR = [0.4, 1.95, 0];
    s.pair((k, id) => {
      s.part(new THREE.ConeGeometry(0.17, 0.52, 12), { bone: `ear${id}`, color: deep, at: [k * 0.47, 2.08, 0.06], rot: [0.1, 0, k * -0.62], scale: [1, 1, 0.6] });
      s.part(new THREE.CylinderGeometry(0.29, 0.31, 0.09, 30).rotateX(Math.PI / 2), { bone: 'head', color: CREAM, at: [k * 0.255, 1.6, 0.44], rot: [-0.06, k * 0.36, 0] });
      s.part(new THREE.TorusGeometry(0.292, 0.035, 8, 30), { bone: 'head', color: deep, at: [k * 0.258, 1.6, 0.48], rot: [-0.06, k * 0.36, 0] });
    });
    s.rig.eyes = [0, 1.6, 0.42]; s.rig.happy = [0, 1.6, 0.42];
    s.pair((k) => {
      s.ball([k * 0.262, 1.6, 0.475], [0.205, 0.205, 0.07], { bone: 'eyes', color: gold, glow: 0.25, rot: [-0.06, k * 0.36, 0], seg: 24 });
      s.ball([k * 0.25, 1.6, 0.525], [0.12, 0.13, 0.045], { bone: 'eyes', color: INK, gloss: 1, rot: [-0.06, k * 0.36, 0], seg: 18 });
      s.ball([k * 0.25 - 0.045, 1.66, 0.565], [0.04, 0.045, 0.018], { bone: 'eyes', color: 0xffffff, glow: 0.35, seg: 10 });
    });
    happyEyes(s, { x: 0.262, y: 1.58, z: 0.53, w: 0.15, t: 0.032, turn: 0.36 });
    s.part(new THREE.ConeGeometry(0.095, 0.24, 12), { bone: 'head', color: 0xff8a1f, at: [0, 1.46, 0.58], rot: [Math.PI - 0.35, 0, 0], scale: [1, 1, 0.8] });
    s.rig.smile = [0, 1.4, 0.5];
    openMouth(s, { y: 1.37, z: 0.52, r: [0.085, 0.09, 0.06], color: 0xd9601a, tongue: 0x6b1f30 });
    brows(s, { x: 0.27, y: 1.84, z: 0.54, w: 0.17, color: deep, t: 0.05 });
    // bow tie
    s.pair((k) => s.part(new THREE.ConeGeometry(0.1, 0.19, 12), { color: 0xff6a4d, at: [k * 0.1, 1.17, 0.57], rot: [0, 0, k * Math.PI / 2], scale: [1, 1, 0.55] }));
    s.ball([0, 1.17, 0.59], 0.05, { color: 0xffd166, seg: 10 });
    return 2.36;
  },

  cat(s) {
    const fur = 0x4a5478; const white = 0xf7f1f4; const pink = 0xff9db0;
    pouf(s, 0xe86a5c, 0xfff0d8);
    s.part(lathe([[0, 0.38], [0.36, 0.4], [0.45, 0.55], [0.42, 0.8], [0.33, 1.02], [0.25, 1.2], [0, 1.24]], 28), { color: fur });
    s.ball([0, 0.88, 0.19], [0.24, 0.32, 0.23], { color: white });
    feet(s, { color: white, r: [0.15, 0.14, 0.2] });
    arms(s, { color: fur, paw: white, r: [0.115, 0.1], pawR: 0.135, x: 0.4 });
    s.part(new THREE.TorusGeometry(0.29, 0.05, 10, 28).rotateX(Math.PI / 2 - 0.1), { color: 0xff5f4c, at: [0, 1.17, 0.02] });
    s.ball([0, 1.1, 0.32], 0.085, { color: 0xffc83d, gloss: 0.6, seg: 14 });
    s.ball([0, 1.6, 0], [0.62, 0.49, 0.5], { bone: 'head', color: fur, seg: 32 });
    s.pair((k) => {
      s.ball([k * 0.1, 1.43, 0.45], [0.145, 0.115, 0.11], { bone: 'head', color: white });
      for (const [dy, tilt] of [[0.03, 0.12], [-0.04, -0.08]]) {
        s.part(tube([[0, 0, 0], [k * 0.24, tilt * 0.6, -0.03], [k * 0.46, tilt * 0.8, -0.12]], [0.014, 0.004], { seg: 6, radial: 5 }), { bone: 'head', color: white, at: [k * 0.2, 1.43 + dy, 0.47] });
      }
    });
    s.ball([0, 1.35, 0.44], [0.13, 0.08, 0.09], { bone: 'head', color: white });
    s.ball([0, 1.495, 0.555], [0.055, 0.04, 0.035], { bone: 'head', color: pink, gloss: 0.5, seg: 12 });
    // forehead stripes
    for (const x of [-0.13, 0, 0.13]) s.ball([x, 1.97 - Math.abs(x) * 0.35, 0.28], [0.032, 0.13 - Math.abs(x) * 0.25, 0.04], { bone: 'head', color: 0x2c3252, rot: [-0.95, 0, -x * 1.2], seg: 12 });
    s.rig.earL = [-0.36, 1.92, 0]; s.rig.earR = [0.36, 1.92, 0];
    s.pair((k, id) => {
      const g = { bone: `ear${id}`, rot: [0, k * 0.3, k * -0.34] };
      s.part(new THREE.ConeGeometry(0.24, 0.5, 4, 1).rotateY(Math.PI / 4), { ...g, flat: true, color: fur, at: [k * 0.42, 2.08, 0], scale: [1, 1, 0.6] });
      s.part(new THREE.ConeGeometry(0.15, 0.34, 4, 1).rotateY(Math.PI / 4), { ...g, flat: true, color: pink, at: [k * 0.415, 2.04, 0.075], scale: [1, 1, 0.5] });
    });
    s.rig.eyes = [0, 1.62, 0.42]; s.rig.happy = [0, 1.62, 0.42];
    s.pair((k) => {
      s.ball([k * 0.255, 1.62, 0.41], [0.135, 0.13, 0.07], { bone: 'eyes', color: 0x9df06a, glow: 0.35, rot: [0, k * 0.42, k * 0.18], seg: 20 });
      s.ball([k * 0.258, 1.62, 0.468], [0.055, 0.115, 0.03], { bone: 'eyes', color: INK, gloss: 1, rot: [0, k * 0.42, 0], seg: 14 });
      s.ball([k * 0.258 - 0.03, 1.675, 0.495], [0.028, 0.032, 0.015], { bone: 'eyes', color: 0xffffff, glow: 0.35, seg: 8 });
    });
    happyEyes(s, { x: 0.255, y: 1.6, z: 0.475, w: 0.12, color: 0xf7f1f4, turn: 0.42 });
    s.pair((k) => s.part(tube([[0, 0, 0.01], [k * 0.04, -0.045, 0.01], [k * 0.095, -0.03, -0.01]], 0.015, { seg: 8, radial: 6 }), { bone: 'smile', color: INK, at: [0, 1.445, 0.562] }));
    s.rig.smile = [0, 1.43, 0.55];
    openMouth(s, { y: 1.35, z: 0.52, r: [0.085, 0.085, 0.05] });
    brows(s, { x: 0.255, y: 1.8, z: 0.47, color: 0x20253f });
    s.rig.tail1 = [0.24, 0.48, -0.3]; s.rig.tail2 = [0.68, 0.62, -0.38]; s.rig.tail3 = [0.78, 1.05, -0.38];
    const curl = (p) => (p.y > 0.8 ? ['tail2', 'tail3', smooth(0.85, 1.15, p.y)] : ['tail1', 'tail2', smooth(0.3, 0.68, p.x)]);
    s.part(tube([[0.2, 0.46, -0.26], [0.55, 0.45, -0.38], [0.76, 0.72, -0.4], [0.76, 1.1, -0.4], [0.9, 1.4, -0.38], [1.08, 1.32, -0.36], [1.04, 1.16, -0.35]].map(([x, y, z]) => [x * 0.86, y, z]), 0.085, { seg: 30, radial: 12 }), {
      bone: curl, color: fur, paint: (p, n, c) => { if (p.x > 0.83 && p.y > 1.05) c.set(white); },
    });
    return 2.36;
  },

  frog(s) {
    const skin = 0x7ccf2f; const deep = 0x3f9a2a; const belly = 0xf3f4b0; const coat = 0xffc21f;
    pouf(s, 0x3d63b8, 0xffffff);
    s.part(lathe([[0, 0.38], [0.44, 0.4], [0.56, 0.5], [0.52, 0.74], [0.42, 1.0], [0.3, 1.2], [0, 1.24]], 30), { color: coat, paint: fadeTo(0xf08a1c, 0.7, 0.4, 0.55) });
    s.part(new THREE.TorusGeometry(0.31, 0.09, 12, 28).rotateX(Math.PI / 2 - 0.12), { color: 0xffd95a, at: [0, 1.15, 0.02], scale: [1.1, 0.8, 1.05] });
    for (const y of [0.98, 0.78]) s.ball([0, y, 0.44 + (0.98 - y) * 0.35], [0.05, 0.05, 0.03], { color: 0xf2f7ff, gloss: 0.5, seg: 12 });
    s.pair((k) => { // wide flippers
      s.ball([k * 0.36, 0.47, 0.44], [0.16, 0.12, 0.2], { color: skin, rot: [0, k * 0.5, 0], seg: 16 });
      for (const d of [-0.32, 0, 0.32]) s.ball([k * 0.36 + Math.sin(k * 0.5 + d) * 0.24, 0.45, 0.44 + Math.cos(k * 0.5 + d) * 0.22], 0.065, { color: skin, seg: 10 });
    });
    arms(s, { color: coat, paw: skin, r: [0.135, 0.13], pawR: 0.12, x: 0.42, cuff: 0xffd95a });
    s.pair((k, id) => { for (const d of [-0.085, 0, 0.085]) s.ball([k * 0.42 + d, 0.43, 0.13], 0.052, { bone: `fore${id}`, color: skin, seg: 10 }); });
    // very wide, low head with eyes riding on top
    s.ball([0, 1.52, 0.02], [0.72, 0.4, 0.55], { bone: 'head', color: skin, seg: 34 });
    s.ball([0, 1.4, 0.08], [0.66, 0.29, 0.53], { bone: 'head', color: belly, seg: 30 });
    s.rig.earL = [-0.36, 1.8, 0.05]; s.rig.earR = [0.36, 1.8, 0.05];
    s.rig.eyes = [0, 1.96, 0.18]; s.rig.happy = [0, 1.96, 0.18];
    s.pair((k) => {
      s.ball([k * 0.36, 1.9, 0.06], [0.235, 0.25, 0.225], { bone: 'head', color: skin, seg: 22 });
      s.ball([k * 0.365, 1.915, 0.155], [0.178, 0.168, 0.165], { bone: 'eyes', color: 0xfffdf2, gloss: 0.5, seg: 22 });
      s.ball([k * 0.36, 1.95, 0.27], [0.105, 0.085, 0.045], { bone: 'eyes', color: INK, gloss: 1, seg: 16 });
      s.ball([k * 0.36 - 0.035, 1.985, 0.308], [0.028, 0.026, 0.014], { bone: 'eyes', color: 0xffffff, glow: 0.35, seg: 8 });
      s.ball([k * 0.09, 1.6, 0.555], [0.018, 0.024, 0.014], { bone: 'head', color: deep, seg: 8 });
      s.ball([k * 0.24, 1.78, -0.3], [0.09, 0.06, 0.08], { bone: 'head', color: deep, seg: 12 });
    });
    s.ball([0, 1.88, -0.24], [0.08, 0.05, 0.08], { bone: 'head', color: deep, seg: 12 });
    happyEyes(s, { x: 0.36, y: 1.95, z: 0.29, w: 0.13, t: 0.03, turn: 0.15 });
    s.rig.smile = [0, 1.46, 0.55];
    s.part(tube([[-0.44, 0.09, -0.17], [-0.36, 0.0, -0.075], [-0.18, -0.055, 0.005], [0, -0.07, 0.025], [0.18, -0.055, 0.005], [0.36, 0.0, -0.075], [0.44, 0.09, -0.17]], 0.02, { seg: 26, radial: 7 }), { bone: 'smile', color: 0x2f6b1c, at: [0, 1.47, 0.57] });
    openMouth(s, { y: 1.4, z: 0.55, r: [0.24, 0.13, 0.07] });
    blush(s, 0.53, 1.5, 0.415, 0xff9a7a);
    brows(s, { x: 0.36, y: 2.14, z: 0.24, w: 0.16, color: deep, t: 0.05, turn: 0.1 });
    return 2.3;
  },

  bear(s) {
    const fur = 0x7d4a2a; const tan = 0xe2b078; const knit = 0xf5e6cd; const red = 0xe0413c;
    pouf(s, 0x4c8f5a, 0xf5e6cd, 0.64);
    s.part(lathe([[0, 0.38], [0.44, 0.4], [0.58, 0.58], [0.58, 0.82], [0.48, 1.06], [0.34, 1.24], [0, 1.3]], 30), {
      color: knit, paint: (p, n, c) => { if (p.y < 0.5) c.set(fur); },
    });
    for (const y of [0.62, 0.8]) s.part(new THREE.TorusGeometry(0.585, 0.042, 8, 34).rotateX(Math.PI / 2), { color: red, at: [0, y, 0] });
    s.part(new THREE.TorusGeometry(0.33, 0.085, 12, 28).rotateX(Math.PI / 2 - 0.1), { color: knit, at: [0, 1.2, 0.02] });
    feet(s, { color: fur, pad: tan, x: 0.3, r: [0.19, 0.18, 0.2] });
    arms(s, { color: knit, paw: fur, r: [0.155, 0.15], pawR: 0.165, x: 0.52, cuff: red });
    s.ball([0, 1.62, 0], [0.62, 0.52, 0.53], { bone: 'head', color: fur, seg: 32 });
    s.ball([0, 1.46, 0.42], [0.27, 0.2, 0.2], { bone: 'head', color: tan });
    s.ball([0, 1.55, 0.6], [0.1, 0.07, 0.06], { bone: 'head', color: INK, gloss: 1, seg: 16 });
    s.rig.earL = [-0.48, 1.9, 0]; s.rig.earR = [0.48, 1.9, 0];
    s.pair((k, id) => {
      s.ball([k * 0.52, 1.93, -0.02], [0.2, 0.2, 0.11], { bone: `ear${id}`, color: fur, seg: 20 });
      s.ball([k * 0.52, 1.93, 0.06], [0.12, 0.12, 0.06], { bone: `ear${id}`, color: tan, seg: 16 });
    });
    // knitted hat
    s.part(lathe([[0.42, 0], [0.43, 0.1], [0.38, 0.22], [0.26, 0.33], [0, 0.4]], 28), { bone: 'head', color: red, at: [0.04, 1.96, -0.03], rot: [-0.08, 0, -0.1] });
    s.part(new THREE.TorusGeometry(0.42, 0.075, 10, 30).rotateX(Math.PI / 2), { bone: 'head', color: 0xb82a34, at: [0.04, 1.97, -0.03], rot: [-0.08, 0, -0.1] });
    s.ball([0.085, 2.4, -0.06], 0.125, { bone: 'head', color: knit, seg: 14 });
    eyes(s, { x: 0.25, y: 1.65, z: 0.46, r: [0.08, 0.105, 0.06] });
    s.part(tube([[0, 0.05, 0.02], [0, 0, 0.02]], 0.014, { seg: 2, radial: 6 }), { bone: 'smile', color: INK, at: [0, 1.45, 0.6] });
    smile(s, { y: 1.445, z: 0.61, w: 0.09, drop: 0.035 });
    openMouth(s, { y: 1.385, z: 0.565, r: [0.11, 0.09, 0.055] });
    blush(s, 0.42, 1.5, 0.37, 0xd9714f);
    brows(s, { x: 0.25, y: 1.82, z: 0.48, color: 0x3a1f16 });
    return 2.56;
  },

  robot(s) {
    const shell = 0xd4e8ee; const steel = 0x5b7f96; const orange = 0xff8a2b; const screen = 0x0d1c33; const cyan = 0x55f0ff;
    pouf(s, 0x39476e, 0x55d8e8);
    s.part(roundBox(0.88, 0.66, 0.7, 0.2, 5), { color: shell, at: [0, 0.78, 0], paint: fadeTo(0x9dbfcd, 0.75, 0.45, 0.8) });
    s.part(roundBox(0.94, 0.12, 0.76, 0.06, 3), { color: steel, at: [0, 0.52, 0] });
    s.part(new THREE.CylinderGeometry(0.17, 0.2, 0.18, 20), { color: steel, at: [0, 1.17, 0] });
    s.part(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 24).rotateX(Math.PI / 2), { color: steel, at: [0, 0.83, 0.35] });
    s.part(new THREE.CylinderGeometry(0.125, 0.125, 0.05, 24).rotateX(Math.PI / 2), { color: orange, glow: 0.9, at: [0, 0.83, 0.37] });
    s.pair((k) => {
      s.part(roundBox(0.24, 0.2, 0.34, 0.08), { color: steel, at: [k * 0.25, 0.47, 0.46] });
      s.part(roundBox(0.28, 0.1, 0.38, 0.05), { color: orange, at: [k * 0.25, 0.4, 0.48] });
    });
    s.rig.armL = [-0.54, 1.0, 0.04]; s.rig.armR = [0.54, 1.0, 0.04]; s.rig.foreL = [-0.54, 0.77, 0.04]; s.rig.foreR = [0.54, 0.77, 0.04];
    s.pair((k, id) => {
      s.ball([k * 0.52, 1.0, 0.04], 0.15, { bone: `arm${id}`, color: orange, seg: 18 });
      const bone = blend(`fore${id}`, `arm${id}`, 0.68, 0.88);
      s.part(tube([[k * 0.54, 1.0, 0.04], [k * 0.54, 0.77, 0.04], [k * 0.54, 0.62, 0.04]], (u) => 0.075 + 0.018 * Math.sin(u * 40), { seg: 26, radial: 12 }), { bone, color: steel });
      s.part(lathe([[0.09, 0], [0.15, 0.03], [0.16, 0.12], [0.1, 0.2], [0, 0.2]], 18), { bone: `fore${id}`, color: shell, at: [k * 0.54, 0.5, 0.04] });
      for (const d of [-1, 1]) s.part(roundBox(0.07, 0.17, 0.11, 0.035), { bone: `fore${id}`, color: orange, at: [k * 0.54 + d * 0.085, 0.44, 0.04], rot: [0, 0, d * 0.22] });
    });
    s.part(roundBox(1.2, 0.84, 0.86, 0.25, 6), { bone: 'head', color: shell, at: [0, 1.66, 0], paint: fadeTo(0x9dbfcd, 1.55, 1.25, 0.6) });
    s.part(roundBox(0.98, 0.6, 0.14, 0.07, 4), { bone: 'head', color: screen, gloss: 0.9, at: [0, 1.65, 0.39] });
    s.pair((k) => {
      s.part(new THREE.CylinderGeometry(0.17, 0.2, 0.12, 22).rotateZ(Math.PI / 2 * -k), { bone: 'head', color: steel, at: [k * 0.63, 1.64, 0] });
      s.part(new THREE.CylinderGeometry(0.1, 0.12, 0.08, 18).rotateZ(Math.PI / 2 * -k), { bone: 'head', color: orange, at: [k * 0.71, 1.64, 0] });
    });
    s.rig.earL = [0, 2.05, 0]; s.rig.earR = [0, 2.05, 0];
    s.part(new THREE.CylinderGeometry(0.1, 0.13, 0.06, 18), { bone: 'head', color: steel, at: [0, 2.09, 0] });
    s.part(tube([[0, 2.05, 0], [0.02, 2.2, 0], [0.06, 2.34, 0]], 0.025, { seg: 6, radial: 8 }), { bone: 'earR', color: steel });
    s.ball([0.07, 2.4, 0], 0.09, { bone: 'earR', color: orange, glow: 1.0, seg: 16 });
    s.rig.eyes = [0, 1.7, 0.47]; s.rig.happy = [0, 1.7, 0.47];
    s.pair((k) => s.ball([k * 0.25, 1.7, 0.465], [0.095, 0.135, 0.025], { bone: 'eyes', color: cyan, glow: 1, seg: 18 }));
    happyEyes(s, { x: 0.25, y: 1.68, z: 0.475, w: 0.125, color: cyan, glow: 1, turn: 0, t: 0.03 });
    smile(s, { y: 1.53, z: 0.475, w: 0.1, drop: 0.05, t: 0.02, color: cyan, glow: 1, bend: 0 });
    openMouth(s, { y: 1.51, z: 0.47, r: [0.12, 0.085, 0.022], tilt: 0, color: cyan, tongue: null, glow: 1 });
    s.pair((k) => s.ball([k * 0.39, 1.55, 0.463], [0.055, 0.03, 0.012], { bone: 'head', color: 0xff7aa8, glow: 0.7, seg: 12 }));
    brows(s, { x: 0.25, y: 1.87, z: 0.475, w: 0.13, color: cyan, glow: 1, t: 0.028, turn: 0 });
    return 2.56;
  },

  ghost(s) {
    const cloth = 0xf1ecff; const shade = 0x9d8fe0; const plum = 0x4c2f7d; const coral = 0xff6f61;
    pouf(s, 0x8b6fd8, 0xffd9a0);
    // draped body: one bell with a wavy hem, bending softly between body and head
    const seg = 56; const rows = [[0.0, 2.08], [0.22, 2.06], [0.42, 1.97], [0.56, 1.8], [0.61, 1.58], [0.6, 1.34], [0.56, 1.12], [0.57, 0.92], [0.63, 0.74], [0.72, 0.58], [0.7, 0.54], [0.5, 0.66], [0, 0.74]];
    const pos = []; const idx = [];
    rows.forEach(([r, y], i) => {
      const wave = smooth(1.2, 0.55, y);
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2; const w = Math.cos(a * 8);
        const rr = Math.max(0.0001, r * (1 + 0.1 * w * wave * (i < 11 ? 1 : 0)));
        pos.push(Math.sin(a) * rr, y + (i > 6 && i < 11 ? -w * 0.075 * wave : 0), Math.cos(a) * rr * 0.92);
      }
    });
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j; const b = i * seg + ((j + 1) % seg); idx.push(a, a + seg, b, b, a + seg, b + seg); }
    const drape = new THREE.BufferGeometry();
    drape.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    drape.setIndex(idx);
    s.part(drape, { bone: blend('body', 'head', 0.95, 1.4), color: cloth, glow: 0.1, paint: fadeTo(shade, 1.15, 0.55, 0.85) });
    s.rig.armL = [-0.5, 1.12, 0.12]; s.rig.armR = [0.5, 1.12, 0.12]; s.rig.foreL = [-0.6, 0.98, 0.2]; s.rig.foreR = [0.6, 0.98, 0.2];
    s.pair((k, id) => s.part(tube([[k * 0.46, 1.14, 0.1], [k * 0.58, 1.0, 0.16], [k * 0.62, 0.8, 0.2]], (u) => 0.15 * (1 - u * 0.25) * Math.sqrt(Math.max(0, 1 - Math.max(0, u - 0.8) ** 2 * 24)), { seg: 16, radial: 14 }), { bone: blend(`fore${id}`, `arm${id}`, 0.86, 1.06), color: cloth, glow: 0.1 }));
    eyes(s, { x: 0.215, y: 1.62, z: 0.5, r: [0.095, 0.15, 0.06], color: 0x2b1c4a, turn: 0.32 });
    smile(s, { y: 1.42, z: 0.565, w: 0.075, drop: 0.04, color: 0x2b1c4a });
    openMouth(s, { y: 1.38, z: 0.54, r: [0.12, 0.13, 0.05], color: 0x4a2466 });
    blush(s, 0.375, 1.47, 0.425, 0xffa3c4, 0.09);
    brows(s, { x: 0.22, y: 1.84, z: 0.5, color: 0x2b1c4a });
    // tilted topper
    const hat = matrix({ at: [0.2, 2.03, 0.02], rot: [-0.08, 0, -0.3] });
    s.part(lathe([[0, -0.03], [0.36, -0.03], [0.4, 0.0], [0.36, 0.035], [0.2, 0.04], [0.19, 0.32], [0.215, 0.38], [0.19, 0.42], [0, 0.42]], 28), { bone: 'head', color: plum, parent: hat });
    s.part(new THREE.CylinderGeometry(0.202, 0.206, 0.09, 28), { bone: 'head', color: coral, parent: hat, at: [0, 0.1, 0] });
    return 2.5;
  },

  cactus(s) {
    const green = 0x1f9468; const deep = 0x0c5f52; const light = 0x7fdc93; const clay = 0xd9693f; const pink = 0xff5f9a;
    // sits in its own pot instead of on a pouf
    s.part(lathe([[0, 0], [0.42, 0], [0.45, 0.03], [0.58, 0.42], [0.62, 0.44], [0.65, 0.48], [0.65, 0.62], [0.6, 0.66], [0.52, 0.64], [0.5, 0.58], [0, 0.58]], 32), { bone: 'seat', color: clay, paint: fadeTo(0x8f3a2c, 0.3, 0, 0.7) });
    s.part(new THREE.TorusGeometry(0.525, 0.03, 6, 32).rotateX(Math.PI / 2), { bone: 'seat', color: 0xffd9a0, at: [0, 0.27, 0] });
    s.ball([0, 0.6, 0], [0.5, 0.06, 0.5], { bone: 'seat', color: 0x5b3a34 });
    const ribbed = (rows, ribs, depth, seg = 72) => {
      const pos = []; const idx = [];
      rows.forEach(([r, y]) => { for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; const k = r * (1 - depth + depth * Math.abs(Math.cos(a * ribs / 2)) ** 0.7); pos.push(Math.sin(a) * k, y, Math.cos(a) * k); } });
      for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j; const b = i * seg + ((j + 1) % seg); idx.push(a, b, a + seg, b, b + seg, a + seg); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      return g;
    };
    const profile = []; for (let i = 0; i <= 16; i++) { const f = i / 16; profile.push([0.0001 + 0.53 * Math.sin(Math.min(1, 0.4 + f * 0.62) * Math.PI) ** 0.42 * (f > 0.98 ? 0.02 : 1), 0.55 + f * 1.55]); }
    const rib = (p, n, c) => { // grooves dark, crests light
      const a = Math.atan2(p.x, p.z); const k = Math.abs(Math.cos(a * 6)) ** 0.7;
      c.set(deep).lerp(new THREE.Color(green), smooth(0.05, 0.55, k)).lerp(new THREE.Color(light), smooth(0.86, 1, k) * 0.4);
    };
    s.part(ribbed(profile, 12, 0.11, 96), { bone: blend('body', 'head', 0.95, 1.5), paint: rib });
    for (let i = 0; i < 12; i++) { // paired spines along the ribs, skipping the face
      const a = (i / 12) * Math.PI * 2;
      for (const y of [0.8, 1.05, 1.3, 1.55, 1.8]) {
        const front = Math.cos(a) > 0.6 && y > 1.2 && y < 1.8;
        if (front) continue;
        const f = (y - 0.55) / 1.55; const r = 0.53 * Math.sin(Math.min(1, 0.4 + f * 0.62) * Math.PI) ** 0.42;
        s.part(new THREE.ConeGeometry(0.018, 0.12, 4).translate(0, 0.06, 0), { bone: blend('body', 'head', 0.95, 1.5), color: 0xfff3cf, at: [Math.sin(a) * r, y, Math.cos(a) * r], rot: [Math.PI / 2 * Math.cos(a), 0, -Math.PI / 2 * Math.sin(a)] });
      }
    }
    s.rig.armL = [-0.46, 1.12, 0.05]; s.rig.armR = [0.46, 1.12, 0.05]; s.rig.foreL = [-0.74, 1.12, 0.05]; s.rig.foreR = [0.74, 1.12, 0.05];
    s.pair((k, id) => {
      const h = k > 0 ? 1.62 : 1.5;
      s.part(tube([[k * 0.4, 1.1, 0.05], [k * 0.62, 1.09, 0.05], [k * 0.76, 1.2, 0.05], [k * 0.77, h - 0.1, 0.05], [k * 0.77, h, 0.05]], (u) => 0.125 * Math.sqrt(Math.max(0, 1 - Math.max(0, u - 0.86) ** 2 * 48)), { seg: 24, radial: 14 }), {
        bone: (p) => [`arm${id}`, `fore${id}`, smooth(0.6, 0.78, Math.abs(p.x))], color: green, paint: fadeTo(light, 1.35, 1.65, 0.5),
      });
      for (const [x, y, z] of [[0.86, 1.3, 0.1], [0.87, 1.45, 0.02], [0.68, 1.38, 0.13]]) s.part(new THREE.ConeGeometry(0.016, 0.1, 4), { bone: `fore${id}`, color: 0xfff3cf, at: [k * (x + 0.03), y, z], rot: [0.6, 0, k * -1.4] });
    });
    // flower crown
    s.rig.earL = [0, 2.05, 0]; s.rig.earR = [0, 2.05, 0];
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; s.ball([Math.sin(a) * 0.17, 2.16, Math.cos(a) * 0.17], [0.1, 0.04, 0.16], { bone: 'earR', color: pink, rot: [-0.55 * Math.cos(a), a, 0], seg: 12, paint: fadeTo(0xffc2d4, 2.12, 2.24, 0.7) }); }
    s.ball([0, 2.17, 0], [0.09, 0.07, 0.09], { bone: 'earR', color: 0xffd23d, seg: 12 });
    s.ball([-0.77, 1.52, 0.05], [0.09, 0.05, 0.09], { bone: 'foreL', color: pink, seg: 12 });
    eyes(s, { x: 0.2, y: 1.55, z: 0.475, r: [0.085, 0.115, 0.055], turn: 0.3 });
    smile(s, { y: 1.37, z: 0.525, w: 0.085, drop: 0.045 });
    openMouth(s, { y: 1.34, z: 0.505, r: [0.1, 0.095, 0.045] });
    blush(s, 0.335, 1.42, 0.41, 0xff8f7a, 0.075);
    brows(s, { x: 0.2, y: 1.73, z: 0.49, color: 0x083c36, w: 0.11 });
    return 2.38;
  },
};

// ------------------------------------------------------------------ surface

const GLOW = new THREE.Color(0xffb938);

function avatarMaterial() {
  const uniforms = { uActive: { value: 0 }, uAnger: { value: 0 }, uGlow: { value: GLOW } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aux; varying vec2 vAux;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAux = aux;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vAux; uniform float uActive, uAnger; uniform vec3 uGlow;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3, vAux.x);')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.09, 0.05), uAnger * 0.42 * (1.0 - vAux.x));')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6);
        totalEmissiveRadiance += vColor.rgb * vAux.y * 1.5 + (vColor.rgb * 0.3 + 0.07) * edge * 0.55 + uGlow * (edge * 1.7 + 0.03) * uActive;`);
  };
  mat.customProgramCacheKey = () => 'tumbledeck-avatar';
  return { mat, uniforms };
}

/** Floor halo plus a low curtain of light around the seat of whoever's turn it is. */
function turnRing() {
  const b = new Batch({ uv: true });
  b.add(new THREE.PlaneGeometry(2.7, 2.7).rotateX(-Math.PI / 2), { at: [0, 0.05, 0], color: 0x000000 });
  b.add(new THREE.CylinderGeometry(1.0, 0.9, 1.7, 40, 1, true), { at: [0, 0.9, 0], color: 0xffffff });
  const mat = new THREE.ShaderMaterial({
    uniforms: { k: { value: 0 }, t: { value: 0 }, c: { value: GLOW } },
    vertexShader: 'attribute vec3 color; varying vec2 vUv; varying float vWall; varying float vFace; void main(){ vUv = uv; vWall = color.r; vFace = abs(dot(normalize(normalMatrix * normal), normalize((modelViewMatrix * vec4(position, 1.0)).xyz))); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float k, t; uniform vec3 c; varying vec2 vUv; varying float vWall; varying float vFace;
      void main(){ float a;
        if (vWall > 0.5) a = pow(1.0 - vUv.y, 1.7) * 0.42 * smoothstep(0.0, 0.75, vFace) * (0.72 + 0.28 * sin(vUv.x * 44.0 + t * 1.6) * sin(vUv.x * 18.0 - t));
        else { float d = length(vUv - 0.5) * 2.7; float ang = atan(vUv.y - 0.5, vUv.x - 0.5);
          a = smoothstep(0.075, 0.02, abs(d - 0.93)) * (0.8 + 0.2 * sin(ang * 3.0 - t * 2.4)) + smoothstep(1.35, 0.7, d) * 0.55 * smoothstep(0.4, 0.8, d); }
        gl_FragColor = vec4(c * 1.3, min(1.0, a) * k); ${OUTPUT_CHUNKS} }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = b.mesh(mat);
  mesh.renderOrder = 2;
  mesh.visible = false;
  mesh.raycast = () => {};
  return mesh;
}

function sleepBubble() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = 1.0 - max(0.0, dot(vN, vV)); float g = smoothstep(0.93, 0.97, dot(vN, normalize(vec3(-0.4, 0.55, 0.75))));
      gl_FragColor = vec4(mix(vec3(0.62, 0.86, 1.0), vec3(1.0), f * 0.5 + g), 0.22 + pow(f, 2.0) * 0.65 + g); ${OUTPUT_CHUNKS} }`,
    transparent: true, depthWrite: false,
  }));
  mesh.visible = false;
  mesh.raycast = () => {};
  return mesh;
}

// ---------------------------------------------------------------- animation

const EMOTE_TIME = { wave: 2.0, laugh: 2.1, gasp: 1.7, angry: 2.1, clap: 2.0, sleepy: 3.4 };
const hop = (x) => Math.abs(Math.sin(x));

/** Each emote edits the pose `p`; `k` is seconds since it began and `w` eases it in and out. */
const EMOTES = {
  wave(p, k, w) {
    p.armR.out += w * (2.6 + Math.sin(k * 12) * 0.14); p.armR.fwd += w * -0.15; p.foreR.out += w * (0.25 + Math.sin(k * 12) * 0.5); p.foreR.fwd *= 1 - w;
    p.head.z += w * 0.2; p.head.y += w * -0.12; p.body.z += w * 0.08; p.y += w * hop(k * 6) * 0.03; p.mouth += w * 0.55; p.ears += w * 0.15;
  },
  laugh(p, k, w) {
    const h = hop(k * 9);
    p.head.x += w * (-0.34 + h * 0.13); p.body.x += w * -0.1; p.y += w * h * 0.07; p.squash += w * (0.5 - h) * 0.09;
    p.mouth += w * (0.95 + h * 0.35); p.happy = Math.max(p.happy, w);
    for (const a of [p.armL, p.armR]) { a.fwd += w * (0.35 + h * 0.12); a.out += w * -0.1; }
    p.foreL.in += w * 0.6; p.foreR.in += w * 0.6; p.ears += w * h * 0.2;
  },
  gasp(p, k, w) {
    const pop = Math.exp(-k * 4.5) * Math.sin(Math.min(k * 9, Math.PI)) * 2.2;
    p.y += w * Math.max(0, pop) * 0.2; p.squash += w * (pop * 0.08 + 0.03); p.body.x += w * -0.2; p.head.x += w * -0.12;
    p.eyes += w * 0.32; p.mouth += w * 0.95; p.mouthRound = w;
    for (const a of [p.armL, p.armR]) { a.out += w * 1.75; a.fwd += w * 0.3; }
    p.foreL.fwd += w * 0.5; p.foreR.fwd += w * 0.5; p.ears += w * 0.3; p.shake += w * 0.008 * smooth(0.3, 0.6, k);
  },
  angry(p, k, w) {
    const beat = Math.sin(k * 11);
    p.anger = w; p.brows = w; p.body.x += w * 0.2; p.head.x += w * 0.1; p.shake += w * 0.018; p.eyes += w * -0.18; p.ears += w * -0.5; p.squash += w * -0.03;
    p.armL.fwd += w * (0.35 + Math.max(0, beat) * 0.75); p.armR.fwd += w * (0.35 + Math.max(0, -beat) * 0.75);
    p.foreL.fwd += w * 0.35; p.foreR.fwd += w * 0.35; p.smileFlip = w; p.tail += w * 1.5;
  },
  clap(p, k, w) {
    const c = 0.5 + 0.5 * Math.cos(k * 13);
    for (const a of [p.armL, p.armR]) { a.fwd += w * 0.75; a.out += w * (-0.3 + c * 0.55); }
    p.foreL.in += w * (0.75 - c * 0.5); p.foreR.in += w * (0.75 - c * 0.5); p.foreL.fwd += w * 0.35; p.foreR.fwd += w * 0.35;
    p.y += w * (1 - c) * 0.035; p.head.z += w * Math.sin(k * 6.5) * 0.1; p.happy = Math.max(p.happy, w); p.mouth += w * 0.6; p.ears += w * 0.12;
  },
  sleepy(p, k, w) {
    const nod = smooth(0.1, 0.9, k) * w; const br = Math.sin(k * 2.6);
    p.head.x += nod * (0.36 + br * 0.05); p.head.z += nod * 0.26; p.body.z += nod * 0.09; p.squash += nod * (-0.035 + br * 0.025);
    p.lids = Math.max(p.lids, smooth(0, 0.45, k) * w); p.ears += nod * -0.55; p.active *= 1 - w;
    p.armL.fwd *= 1 - w * 0.6; p.armR.fwd *= 1 - w * 0.6; p.bubble = smooth(0.6, 1.1, k) * w * (0.72 + 0.28 * Math.sin(k * 2.6 - 0.8)); p.mouth += nod * 0.3; p.mouthRound = Math.max(p.mouthRound, w);
  },
};

const newPose = () => ({
  y: 0, squash: 0, shake: 0, body: { x: 0, y: 0, z: 0 }, head: { x: 0, y: 0, z: 0 },
  armL: { fwd: 0, out: 0 }, armR: { fwd: 0, out: 0 }, foreL: { fwd: 0, out: 0, in: 0 }, foreR: { fwd: 0, out: 0, in: 0 },
  ears: 0, tail: 1, eyes: 0, lids: 0, look: 0, happy: 0, mouth: 0, mouthRound: 0, brows: 0, anger: 0, smileFlip: 0, bubble: 0, active: 0,
});

/**
 * @param {string} avatarId one of AVATARS
 * @returns {{ group: THREE.Group, headY: number, update(dt: number, t: number): void, setActive(on: boolean): void, react(emoteId: string): void, dispose(): void }}
 */
export function buildAvatar(avatarId) {
  const id = BUILD[avatarId] ? avatarId : 'fox';
  const group = new THREE.Group();
  group.name = `avatar-${id}`;
  const sculpt = new Sculpt();
  const headY = BUILD[id](sculpt);

  const bones = {};
  for (const name of BONES) {
    const bone = new THREE.Bone();
    const [parent] = RIG[name];
    const at = sculpt.rig[name]; const from = parent ? sculpt.rig[parent] : [0, 0, 0];
    bone.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    bones[name] = bone;
    if (parent) bones[parent].add(bone);
  }
  const { mat, uniforms } = avatarMaterial();
  const mesh = new THREE.SkinnedMesh(sculpt.geometry(), mat);
  mesh.add(bones.root);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(BONES.map((b) => bones[b])));
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.3, 0), 1.9);
  mesh.castShadow = mesh.receiveShadow = true;
  const ring = turnRing();
  const bubble = sleepBubble();
  bones.head.add(bubble);
  group.add(mesh, ring);

  const nose = sculpt.rig.mouth; const headAt = sculpt.rig.head;
  const phase = (AVATARS_PHASE[id] ?? 0) * 1.37;
  const floats = id === 'ghost'; const upArms = id === 'cactus';
  let turn = 0; let isTurn = false; let emote = null; let since = 0;
  let nextBlink = 1 + phase % 3; let blink = 0; let nextLook = 2; let look = 0; let lookTo = 0;

  function apply(p, t) {
    const bob = floats ? 0.06 + Math.sin(t * 1.7 + phase) * 0.045 : 0;
    const shake = p.shake ? Math.sin(t * 61) * p.shake : 0;
    bones.body.position.set(sculpt.rig.body[0] + shake, sculpt.rig.body[1] + p.y + bob, sculpt.rig.body[2]);
    bones.body.scale.set(1 - p.squash * 0.6, 1 + p.squash, 1 - p.squash * 0.6);
    bones.body.rotation.set(p.body.x, p.body.y, p.body.z);
    bones.head.rotation.set(p.head.x, p.head.y, p.head.z);
    for (const [side, k] of [['L', -1], ['R', 1]]) {
      const a = p[`arm${side}`]; const f = p[`fore${side}`];
      if (upArms) { // saguaro arms already point up, so gestures swing them from there
        bones[`arm${side}`].rotation.set(-a.fwd * 0.45, 0, k * (a.out * 0.28 - 0.05));
        bones[`fore${side}`].rotation.set(f.fwd * 0.5, 0, k * (f.in * 0.8 - f.out * 0.7));
      } else {
        bones[`arm${side}`].rotation.set(-a.fwd, 0, k * a.out);
        bones[`fore${side}`].rotation.set(-f.fwd, 0, k * (f.out - f.in));
      }
      bones[`ear${side}`].rotation.set(-p.ears * 0.3, 0, k * (p.ears < 0 ? p.ears * 0.9 : p.ears * -0.12) * (id === 'robot' || id === 'cactus' ? 0.4 : 1));
    }
    if (id === 'robot') bones.earR.rotation.z = Math.sin(t * 2.3) * 0.08 + p.shake * 14 * Math.sin(t * 30);
    const sway = Math.sin(t * (1.5 + p.tail * 0.4) + phase);
    bones.tail1.rotation.set(0, sway * 0.12 * p.tail, sway * 0.05 * p.tail);
    bones.tail2.rotation.set(0, sway * 0.1 * p.tail, Math.sin(t * 1.5 + phase - 0.7) * 0.1 * p.tail);
    bones.tail3.rotation.set(0, 0, Math.sin(t * 1.5 + phase - 1.4) * 0.2 * p.tail);

    const show = (bone, x, y = x) => bone.scale.set(Math.max(1e-4, x), Math.max(1e-4, y), Math.max(1e-4, x));
    const joy = p.happy > 0.5;
    const open = Math.max(0.09, 1 - p.lids);
    show(bones.eyes, joy ? 0 : 1 + p.eyes * 0.55, joy ? 0 : (1 + p.eyes) * open);
    show(bones.happy, joy ? 1 : 0);
    bones.eyes.position.x = p.look * 0.035;
    const m = p.mouth > 0.12 ? p.mouth : 0;
    show(bones.mouth, m * (1 - p.mouthRound * 0.28), m * (1 + p.mouthRound * 0.18));
    show(bones.smile, m ? 0 : 1, m ? 0 : 1 - 2 * p.smileFlip);
    if (!m && p.smileFlip) bones.smile.scale.y = 1 - 2 * p.smileFlip || 1e-3;
    show(bones.brows, p.brows);
    bones.brows.position.y = sculpt.rig.brows[1] - headAt[1] - 0.05 * p.brows;

    uniforms.uActive.value = p.active * (0.8 + 0.2 * Math.sin(t * 3.2));
    uniforms.uAnger.value = p.anger;
    ring.visible = p.active > 0.01;
    ring.material.uniforms.k.value = p.active;
    ring.material.uniforms.t.value = t;
    ring.scale.setScalar(0.9 + 0.1 * p.active + Math.sin(t * 3.2) * 0.012);
    bubble.visible = p.bubble > 0.03;
    if (bubble.visible) {
      const r = 0.2 * p.bubble;
      bubble.scale.setScalar(r);
      bubble.position.set(0.1 + r * 0.5, nose[1] - headAt[1] + 0.12 + r * 0.2, nose[2] - headAt[2] + 0.12 + r * 0.8);
    }
  }

  function update(dt, t) {
    turn += ((isTurn ? 1 : 0) - turn) * (1 - Math.exp(-dt * 7));
    if (Math.abs(turn) < 1e-3 && !isTurn) turn = 0;
    const p = newPose();
    const breath = Math.sin(t * 1.9 + phase);
    p.squash = breath * 0.014;
    p.head.x = -0.1 + Math.sin(t * 1.9 + phase - 0.6) * 0.018;
    p.head.z = Math.sin(t * 0.7 + phase) * 0.03;
    p.armL.fwd = p.armR.fwd = 0.62 + breath * 0.02;
    p.armL.out = p.armR.out = 0.16;
    p.foreL.fwd = p.foreR.fwd = 0.55; p.foreL.in = p.foreR.in = 0.28;

    nextLook -= dt;
    if (nextLook < 0) { nextLook = 1.6 + Math.random() * 3.5; lookTo = isTurn ? 0 : (Math.random() * 2 - 1) * (Math.random() < 0.4 ? 0 : 1); }
    look += (lookTo - look) * (1 - Math.exp(-dt * 7));
    p.look = look; p.head.y = look * 0.26;

    nextBlink -= dt;
    if (nextBlink < 0) { nextBlink = 1.8 + Math.random() * 3.6; blink = 0.17; }
    blink = Math.max(0, blink - dt);
    p.lids = blink ? Math.sin((1 - blink / 0.17) * Math.PI) : 0;

    if (turn) { // sits up, perks its ears and bounces with its hands ready
      const beat = hop(t * 3.2);
      p.active = turn; p.y += turn * beat * 0.075; p.squash += turn * (0.035 - (1 - beat) * 0.05); p.body.x += turn * 0.07; p.head.x += turn * -0.03;
      p.head.z += turn * Math.sin(t * 3.2) * 0.06; p.ears += turn * 0.25; p.tail += turn * 0.9; p.eyes += turn * 0.08;
      p.armL.fwd += turn * (0.45 + Math.sin(t * 6.4) * 0.12); p.armR.fwd += turn * (0.45 - Math.sin(t * 6.4) * 0.12);
    }
    if (emote) {
      since += dt;
      const length = EMOTE_TIME[emote];
      if (since >= length) emote = null;
      else EMOTES[emote](p, since, smooth(0, 0.16, since) * (1 - smooth(length - 0.3, length, since)));
    }
    apply(p, t);
  }
  update(0, 0);

  return {
    group,
    headY,
    update,
    setActive(on) { isTurn = !!on; },
    react(emoteId) { if (EMOTES[emoteId]) { emote = emoteId; since = 0; } },
    dispose() {
      group.removeFromParent();
      for (const m of [mesh, ring, bubble]) { m.geometry.dispose(); m.material.dispose(); }
      mesh.skeleton.dispose();
      group.clear();
    },
  };
}

const AVATARS_PHASE = Object.fromEntries(Object.keys(BUILD).map((k, i) => [k, i]));

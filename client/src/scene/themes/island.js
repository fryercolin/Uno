import * as THREE from 'three';
import {
  Batch, GLSL_NOISE, OUTPUT_CHUNKS, SoftPatches, addWind, blob, byQuality, canvasTexture, clamp01, disposeTree, extrude, fbm3,
  instances, keyLight, lathe, makeRng, matrix, mottle, noise3, paintMaterial, paints, particles, reflectionMap, roundBox,
  skyDome, smooth, tintTo, tube,
} from './kit.js';
import { suitMarks } from './suitmarks.js';

const GROUND = -1.1;
const SUN = new THREE.Vector3(-0.82, 0.3, 0.42).normalize();
const POND = [7.35, -4.3];

const GRASS = { deep: 0x3f9a4a, mid: 0x74c043, light: 0xb4dd55, lip: 0xc9ea6a };
const ROCK = { soil: 0x9a6240, warm: 0xb98d78, cool: 0x7d7196, deep: 0x584f82 };

/** Outline of the main island: at least 6.9 everywhere, with lobes for the grove and the pond. */
function mainRadius(a) {
  const lobe = (at, width, size) => size * Math.exp(-(((Math.atan2(Math.sin(a - at), Math.cos(a - at))) / width) ** 2));
  return 7.6 + lobe(-2.35, 0.5, 2.5) + lobe(-0.53, 0.46, 2.75) + lobe(1.0, 0.6, 1.1) + lobe(2.7, 0.5, 1.2)
    + (noise3(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9, 4) - 0.5) * 0.9;
}

/** Adds one floating island: grassy top, ragged grass lip and faceted rocky underside. */
function addIsland(batch, { at = [0, 0, 0], radius, depth, seed = 0, seg = 64, rings = 9, flat = 6.6, bumps = 0.35, soil = 0 }) {
  const [ox, oy, oz] = at;
  const topY = (r, a, R) => {
    const e = r / R;
    const x = Math.cos(a) * r; const z = Math.sin(a) * r;
    const rough = (fbm3(x * 0.55 + seed + 20, z * 0.55 + 20, seed, 3) - 0.5) * 2 * bumps * smooth(flat - 0.4, flat + 1.4, r);
    return rough + (noise3(x * 1.2 + 30, z * 1.2 + 30, seed) - 0.5) * 0.05 - 0.22 * smooth(0.88, 1, e);
  };
  const strip = (rows, colorAt, facet = true) => {
    const pos = []; const idx = [];
    for (const row of rows) for (const p of row) pos.push(...p);
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j; const b = i * seg + ((j + 1) % seg); const c = a + seg; const d = b + seg;
        if ((i + j) % 2) idx.push(a, b, c, b, d, c); else idx.push(a, b, d, a, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    batch.add(geo, { at: [ox, oy, oz], flat: true, facet, paint: colorAt });
  };
  const angles = Array.from({ length: seg }, (_, j) => (j / seg) * Math.PI * 2);

  const top = [];
  for (let i = 0; i <= rings; i++) {
    const f = (i / rings) ** 0.8;
    top.push(angles.map((a0) => {
      const a = a0 + (i % 2 ? Math.PI / seg : 0);
      const R = radius(a);
      const r = Math.max(0.001, f * R);
      return [Math.cos(a) * r, topY(r, a, R), Math.sin(a) * r];
    }));
  }
  strip(top, (p, _n, c) => {
    const x = p.x - ox; const z = p.z - oz; const r = Math.hypot(x, z);
    const patch = fbm3(p.x * 0.45 + 11, p.z * 0.45 + 11, seed + 3, 3);
    c.set(GRASS.mid);
    tintTo(c, GRASS.deep, smooth(0.52, 0.36, patch) * 0.75);
    tintTo(c, GRASS.light, smooth(0.5, 0.68, patch) * 0.9);
    tintTo(c, GRASS.lip, smooth(0.86, 1, r / radius(Math.atan2(z, x))) * 0.7);
    if (soil) tintTo(c, 0xc9a873, smooth(soil + 0.5, soil - 0.4, r + (noise3(p.x * 1.3 + 9, p.z * 1.3 + 9, 1) - 0.5) * 1.6) * 0.85);
  }, false);

  // Grass lip: hangs over the edge in uneven tongues.
  const lip = [0, 1, 2].map((k) => angles.map((a) => {
    const R = radius(a);
    const hang = 0.28 + 0.75 * noise3(Math.cos(a) * 9 + 5, Math.sin(a) * 9 + 5, seed) ** 1.6;
    const r = R + [0, 0.16, -0.02][k];
    return [Math.cos(a) * r, topY(R, a, R) - [0, 0.16, hang][k], Math.sin(a) * r];
  }));
  strip(lip, (p, nn, c) => { c.set(GRASS.lip); tintTo(c, GRASS.deep, smooth(0, -0.85, p.y - oy)); });

  // Underside: ledges near the top, then a ragged taper to a few points.
  const rows = 9;
  const under = [];
  for (let i = 0; i <= rows; i++) {
    const f = i / rows;
    under.push(angles.map((a, j) => {
      const R = radius(a);
      const ridge = noise3(Math.cos(a) * 3.2 + 7, Math.sin(a) * 3.2 + 7, seed + f * 2.2);
      const taper = i === rows ? 0 : (1 - f) ** 0.55 * (0.8 + 0.34 * ridge) + 0.05;
      const ledge = 1 + (noise3(Math.cos(a) * 2.4 + 5, Math.sin(a) * 2.4 + 5, seed + i * 3.7) - 0.5) * 0.36;
      const r = R * Math.min(0.97, taper * (i === 0 ? 1.4 : ledge));
      const lobes = 0.72 + 0.62 * noise3(Math.cos(a) * 1.8 + 3, Math.sin(a) * 1.8 + 3, seed + 9);
      const drop = depth * (f ** 1.15) * (i === rows ? 0.95 : lobes);
      return [Math.cos(a) * r, -0.32 - drop - (j % 2) * 0.036 * depth * f * (i === rows ? 0 : 1), Math.sin(a) * r];
    }));
  }
  strip(under, (p, nn, c) => {
    const d = (oy - p.y) / depth;
    c.set(ROCK.soil);
    tintTo(c, ROCK.warm, smooth(0.06, 0.16, d));
    tintTo(c, ROCK.cool, smooth(0.25, 0.6, d));
    tintTo(c, ROCK.deep, smooth(0.6, 1.1, d));
    const band = Math.sin(p.y * (13 / depth) + noise3(p.x * 0.5 + 9, p.y * 0.5 + 50, p.z * 0.5 + 9) * 7);
    c.multiplyScalar(1 + band * 0.06);
  });
  const chips = makeRng(seed * 31 + 5);
  for (let i = 0; i < 5; i++) { // broken teeth of rock hanging below
    const a = (i / 5) * Math.PI * 2 + chips(); const far = radius(a) * chips.range(0.3, 0.55); const k = depth * chips.range(0.12, 0.2);
    batch.add(blob([k * 0.62, k * 1.7, k * 0.62], { detail: 1, amp: 0.4, seed: seed + i }), {
      at: [ox + Math.cos(a) * far, oy - depth * chips.range(0.5, 0.66), oz + Math.sin(a) * far], rot: [chips.range(-0.2, 0.2), a, chips.range(-0.2, 0.2)], flat: true, facet: true, color: ROCK.cool,
      paint: (p, nn, c) => { tintTo(c, ROCK.deep, smooth(0.4, 0.9, (oy - p.y) / depth)); tintTo(c, ROCK.warm, clamp01(nn.y) * 0.5); },
    });
  }
  return (x, z) => topY(Math.hypot(x, z), Math.atan2(z, x), radius(Math.atan2(z, x))) + oy;
}

const LEAF = {
  green: { low: 0x1f7a52, mid: 0x4db34a, top: 0xb9e35a },
  lime: { low: 0x3a8f45, mid: 0x86c93f, top: 0xe2ee6d },
  blossom: { low: 0xd2477f, mid: 0xff7fa2, top: 0xffc0bd },
};

/** Wind-bent tree: the trunk curves downwind and flattened leaf masses trail off the same way. */
function addTree(batch, { at, h = 2.5, lean = 1, turn = 0, leaves = 'green', seed = 1, detail = 2 }) {
  const rnd = makeRng(seed * 977);
  const parent = matrix({ at, rot: [0, turn, 0], scale: h / 2.5 });
  const bend = (y) => lean * 0.95 * (y / 2.2) ** 1.7;
  batch.add(tube([[0, -0.25, 0], [0.03, 0.3, 0], [bend(0.9), 0.9, 0.04], [bend(1.6), 1.6, 0]], (u) => 0.27 * (1 - u) ** 0.7 + 0.1 + 0.2 * (1 - u) ** 8, { seg: 9, radial: 7 }), {
    parent, color: 0x7a4b36, flat: true, paint: (p, nn, c) => { tintTo(c, 0xb07a52, clamp01(-nn.x * 0.6 + 0.3)); },
  });
  batch.add(tube([[bend(1.0), 1.0, 0], [bend(1.0) - 0.28, 1.28, 0.24], [bend(1.0) - 0.3, 1.6, 0.36]], [0.1, 0.05], { seg: 4, radial: 5 }), { parent, color: 0x7a4b36, flat: true });
  const pal = LEAF[leaves];
  const lo = new THREE.Color(pal.low); const mid = new THREE.Color(pal.mid); const hi = new THREE.Color(pal.top);
  const masses = [
    [bend(1.6) - 0.1, 1.72, 0, 0.86, 0.6, 0.84],
    [bend(1.6) + 0.72, 1.86, -0.12, 0.72, 0.46, 0.66],
    [bend(1.6) - 0.5, 1.6, 0.42, 0.52, 0.4, 0.5],
    [bend(1.6) + 0.16, 2.22, 0.06, 0.62, 0.42, 0.6],
    [bend(1.6) + 1.28, 1.84, 0.1, 0.4, 0.26, 0.38],
    [bend(1.6) + 0.3, 1.62, -0.6, 0.5, 0.36, 0.46],
  ];
  for (const [x, y, z, sx, sy, sz] of masses) {
    batch.add(blob([sx, sy, sz], { detail, amp: 0.3, freq: 2.1, seed: seed + x * 3 }), {
      parent, at: [x, y, z], rot: [0, rnd() * 6, -0.12], flat: true, facet: true, sway: (p) => clamp01((p.y - at[1]) / h),
      paint: (p, nn, c) => {
        const k = clamp01(nn.y * 0.5 + 0.5) * 0.7 + clamp01((p.y - at[1]) / h - 0.5) * 0.6;
        c.copy(lo).lerp(mid, smooth(0.1, 0.55, k)).lerp(hi, smooth(0.6, 1.05, k));
      },
    });
  }
}

const rockPaint = paints((p, nn, c) => { c.set(0xb9aab4); tintTo(c, 0xefe3d6, clamp01(nn.y) * 0.8); tintTo(c, 0x7d7196, clamp01(-nn.y * 0.6 + 0.25)); }, mottle(0.12, 2));

function addRock(batch, at, s, seed) {
  batch.add(blob([s, s * 0.72, s * 0.9], { detail: 1, amp: 0.36, freq: 1.3, seed }), { at, rot: [0, seed, 0.1], flat: true, facet: true, paint: rockPaint });
}

function addFlora(batch, rnd, spots, groundAt, near) {
  const blade = (x, z, y, h, w, turn, tilt, base, tip) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, w * 0.55, h * 0.55, tilt * 0.35, -w * 0.55, h * 0.55, tilt * 0.35, 0, h, tilt], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(5).fill([0, 1, 0.25]).flat(), 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]);
    const a = new THREE.Color(base); const b = new THREE.Color(tip);
    batch.add(g, { at: [x, y, z], rot: [0, turn, 0], paint: (p, _n, c) => c.copy(a).lerp(b, clamp01((p.y - y) / h)), sway: (p) => clamp01((p.y - y) / h) * 0.7 });
  };
  const petals = [0xffffff, 0xffd166, 0xff7a8a, 0xb79bff, 0xff9d5c];
  spots.forEach(([x, z], i) => {
    const y = groundAt(x, z) - 0.02;
    const kind = i % 5;
    if (kind < 3) {
      const count = near ? 5 : 3;
      for (let k = 0; k < count; k++) blade(x + rnd.range(-0.12, 0.12), z + rnd.range(-0.12, 0.12), y, rnd.range(0.2, 0.42), 0.045, rnd() * 6.3, rnd.range(0.05, 0.2), GRASS.deep, rnd() < 0.5 ? GRASS.lip : 0xdff08a);
      return;
    }
    const hue = petals[Math.floor(noise3(x * 0.4 + 60, z * 0.4 + 60, 2) * 9.99) % petals.length];
    const blooms = near ? 3 : 2;
    for (let k = 0; k < blooms; k++) {
      const fx = x + rnd.range(-0.26, 0.26); const fz = z + rnd.range(-0.26, 0.26);
      const h = rnd.range(0.2, 0.4); const s = rnd.range(0.085, 0.13);
      blade(fx, fz, y, h, 0.018, rnd() * 6, 0.01, 0x3f9a4a, 0x6fc04a);
      const parent = matrix({ at: [fx, y + h, fz], rot: [rnd.range(-0.1, 0.55), rnd() * 6, rnd.range(-0.3, 0.3)], scale: s });
      const petal = new THREE.CircleGeometry(0.62, 5).rotateX(-Math.PI / 2);
      for (let j = 0; j < 5; j++) {
        const a = (j / 5) * Math.PI * 2;
        batch.add(petal, { keep: true, parent, at: [Math.cos(a) * 0.72, 0.08, Math.sin(a) * 0.72], rot: [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3], color: hue, intensity: 1.1, sway: 0.5 });
      }
      petal.dispose();
      batch.add(new THREE.IcosahedronGeometry(0.42, 0), { parent, at: [0, 0.16, 0], scale: [1, 0.6, 1], color: hue === 0xffd166 ? 0xc9672b : 0xffc23d, flat: true, sway: 0.5 });
    }
  });
}

/** Big stump: flared roots, ridged bark, a sawn top with growth rings and carved suit marks. */
function buildStump(quality, env) {
  const seg = byQuality(quality, 72, 112, 144);
  const ridge = (a) => (noise3(Math.cos(a) * 11 + 20, Math.sin(a) * 11 + 20, 1) - 0.5) * 0.16 + (noise3(Math.cos(a) * 26 + 40, Math.sin(a) * 26 + 40, 2) - 0.5) * 0.09;
  const root = (a) => Math.max(0, Math.cos(a * 7 + Math.sin(a * 2) * 1.1)) ** 1.7;
  const rows = [[4.0, 0.0], [4.045, -0.05], [4.02, -0.14], [3.86, -0.3], [3.76, -0.55], [3.82, -0.8], [4.0, -1.0], [4.2, -1.2]];
  const pos = []; const idx = [];
  rows.forEach(([r, y], i) => {
    const flare = smooth(-0.45, -1.15, y);
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const k = r + (i > 1 ? ridge(a) * smooth(0, -0.3, y) : 0) + root(a) * flare * 0.55;
      pos.push(Math.cos(a) * k, y, Math.sin(a) * k);
    }
  });
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j; const b = i * seg + ((j + 1) % seg);
      idx.push(a, b, a + seg, b, b + seg, a + seg);
    }
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  side.setIndex(idx);
  const bark = new Batch();
  bark.add(side, {
    flat: true, facet: true,
    paint: (p, nn, c) => {
      const a = Math.atan2(p.z, p.x);
      c.set(0x7b4a33);
      tintTo(c, 0xb77f55, smooth(-0.02, 0.09, ridge(a)) * 0.75);
      tintTo(c, 0x4a2c2a, smooth(0, -0.1, ridge(a)) * 0.8);
      tintTo(c, 0xd9a468, smooth(-0.2, -0.03, p.y) * 0.85);
      tintTo(c, 0x6da048, smooth(0.5, 0.62, fbm3(p.x * 0.9 + 8, p.y + 8, p.z * 0.9 + 8, 3)) * smooth(-0.35, -0.9, p.y) * 0.85);
    },
  });
  // A few shelf mushrooms and moss cushions on the bark.
  const rnd = makeRng(5);
  for (const a of [0.45, 0.62, 2.3, 2.44, 3.9, 5.2]) {
    const y = rnd.range(-0.75, -0.4); const s = rnd.range(0.2, 0.32);
    bark.add(lathe([[0, -0.3], [0.7, -0.12], [1, 0.02], [0.82, 0.26], [0, 0.4]], 10), {
      at: [Math.cos(a) * 3.92, y, Math.sin(a) * 3.92], scale: [s, s * 0.8, s], flat: true,
      paint: (p, nn, c) => c.set(nn.y > 0 ? 0xff8a5c : 0xffe9cf),
    });
  }
  const barkMesh = bark.mesh(paintMaterial({ rough: 0.95 }), { cast: true, receive: true });

  const size = byQuality(quality, 1024, 1536, 2048);
  const map = canvasTexture(size, size, (g) => {
    const mid = size / 2; const R = size / 2;
    const base = g.createRadialGradient(mid, mid, 0, mid, mid, R);
    base.addColorStop(0, '#b9743f'); base.addColorStop(0.3, '#c98a4c'); base.addColorStop(0.77, '#bd7a42'); base.addColorStop(0.8, '#a9652f'); base.addColorStop(0.93, '#9a5a30'); base.addColorStop(1, '#7a4528');
    g.fillStyle = base; g.fillRect(0, 0, size, size);
    const cx = 0.045; const cy = -0.03; // growth centre sits slightly off the middle
    const loop = (r, seed) => {
      g.beginPath();
      for (let i = 0; i <= 160; i++) {
        const a = (i / 160) * Math.PI * 2;
        const w = 1 + (noise3(Math.cos(a) * 1.6 + 10, Math.sin(a) * 1.6 + 10, r * 3 + seed) - 0.5) * 0.09;
        const off = 1 - r;
        const x = mid + (Math.cos(a) * r * w + cx * off) * R; const y = mid + (Math.sin(a) * r * w + cy * off) * R;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
    };
    const rnd2 = makeRng(3);
    let r = 0.02;
    while (r < 0.985) {
      loop(r, 0);
      const strong = rnd2() < 0.3;
      g.strokeStyle = strong ? `rgba(128,70,34,${rnd2.range(0.3, 0.5)})` : `rgba(150,88,44,${rnd2.range(0.12, 0.28)})`;
      g.lineWidth = (strong ? rnd2.range(3, 7) : rnd2.range(1.5, 4)) * size / 2048;
      g.stroke();
      if (rnd2() < 0.25) { g.strokeStyle = 'rgba(255,224,160,0.22)'; g.lineWidth = rnd2.range(6, 18) * size / 2048; g.stroke(); }
      r += rnd2.range(0.011, 0.028);
    }
    for (let i = 0; i < 26; i++) { // drying cracks
      const a = rnd2() * Math.PI * 2; const from = i < 8 ? rnd2.range(0.05, 0.2) : rnd2.range(0.72, 0.9); const to = i < 8 ? from + rnd2.range(0.12, 0.3) : 1;
      g.beginPath(); g.moveTo(mid + Math.cos(a) * from * R, mid + Math.sin(a) * from * R);
      for (let k = 1; k <= 5; k++) {
        const q = from + (to - from) * (k / 5); const b = a + rnd2.range(-0.012, 0.012);
        g.lineTo(mid + Math.cos(b) * q * R, mid + Math.sin(b) * q * R);
      }
      g.strokeStyle = 'rgba(94,48,26,0.42)'; g.lineWidth = rnd2.range(1.5, 4) * size / 2048; g.stroke();
    }
    const carve = (width, draw) => { // dark cut with a light lower edge reads as an engraving
      g.lineWidth = width * size / 2048;
      g.save(); g.translate(0, 3 * size / 2048); g.strokeStyle = 'rgba(255,214,150,0.5)'; draw(); g.restore();
      g.strokeStyle = 'rgba(74,36,22,0.75)'; draw();
    };
    const ring = (q) => () => { g.beginPath(); g.arc(mid, mid, q * R, 0, Math.PI * 2); g.stroke(); };
    carve(9, ring(0.8)); carve(5, ring(0.905)); carve(6, ring(0.42));
    for (let i = 0; i < 44; i++) { // leaf border between the rings, broken by the suit marks
      const a = (i / 44) * Math.PI * 2;
      const toMark = Math.abs((((a - Math.PI / 4) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
      if (Math.min(toMark, Math.PI / 2 - toMark) < 0.12) continue;
      g.save();
      g.translate(mid + Math.cos(a) * R * 0.853, mid + Math.sin(a) * R * 0.853);
      g.rotate(a + 0.55);
      g.beginPath(); g.ellipse(0, 0, R * 0.012, R * 0.032, 0, 0, Math.PI * 2);
      g.fillStyle = i % 2 ? 'rgba(150,190,84,0.85)' : 'rgba(246,190,110,0.7)'; g.fill();
      g.restore();
    }
    suitMarks(g, size, R * 0.853, R * 0.044, () => { g.fillStyle = 'rgba(255,220,150,0.95)'; g.fill(); });
  });
  const top = new THREE.Mesh(
    new THREE.CircleGeometry(4.002, 96).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.62, envMap: env, envMapIntensity: 0.35 }),
  );
  top.receiveShadow = true;
  return [barkMesh, top];
}

const WATER_FRAG = `
  uniform float t; uniform vec3 deep, shallow, foam; varying vec2 vUv; varying vec4 vCol; ${GLSL_NOISE}
  void main(){
    float fall = vCol.r; float edge = vCol.g; float a = vCol.b;
    float flow = vUv.y * mix(1.2, 0.42, fall) - t * mix(0.5, 2.6, fall);
    float n = vnoise(vec3(vUv.x * mix(3.0, 9.0, fall), flow, 1.0));
    float m = vnoise(vec3(vUv.x * mix(5.0, 17.0, fall) + 9.0, flow * 1.7, 4.0));
    vec3 c = mix(deep, shallow, smoothstep(0.2, 0.8, n) * 0.7 + fall * 0.35);
    c = mix(c, foam, smoothstep(mix(0.76, 0.5, fall), mix(0.82, 0.62, fall), m * 0.55 + n * 0.45) * mix(0.55, 0.9, fall));
    c = mix(c, foam, smoothstep(0.7, 0.95, edge + (n - 0.5) * 0.5) * 0.95);
    gl_FragColor = vec4(c, a * mix(1.0, 0.75 + 0.25 * m, fall));
    ${OUTPUT_CHUNKS}
  }`;

/** Appends a stream that slides to a lip and drops away. path: [[x, y, z], ...]; the first `flat` points are the calm part. */
function addFalls(out, path, widths, flat, cross) {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const steps = 40; const across = 6;
  const base = out.pos.length / 3;
  const total = curve.getLength();
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const p = curve.getPoint(u);
    const at = u * (path.length - 1);
    const w = THREE.MathUtils.lerp(widths[Math.floor(at)], widths[Math.min(widths.length - 1, Math.floor(at) + 1)], at % 1);
    const fall = smooth(flat - 0.6, flat + 0.5, at);
    const alpha = smooth(0, 0.35, at) * (1 - smooth(path.length - 2.2, path.length - 1, at));
    for (let j = 0; j <= across; j++) {
      const s = (j / across) * 2 - 1;
      out.pos.push(p.x + cross[0] * s * w, p.y + (1 - s * s) * 0.05 * (1 - fall), p.z + cross[1] * s * w);
      out.uv.push(j / across, u * total);
      out.col.push(fall, Math.abs(s) ** 2, alpha, 1);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < across; j++) {
      const a = base + i * (across + 1) + j;
      out.idx.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
    }
  }
}

function addPond(out, [x, y, z], radius, seed) {
  const base = out.pos.length / 3;
  const seg = 36;
  out.pos.push(x, y, z); out.uv.push(0, 0); out.col.push(0, 0, 1, 1);
  for (const [k, edge] of [[0.72, 0.25], [1, 1]]) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const r = radius * k * (0.86 + 0.32 * noise3(Math.cos(a) * 1.7 + 6, Math.sin(a) * 1.7 + 6, seed));
      out.pos.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
      out.uv.push(Math.cos(a) * r * 0.4, Math.sin(a) * r);
      out.col.push(0, edge, 1, 1);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = base + 1 + i; const b = base + 1 + ((i + 1) % seg);
    out.idx.push(base, b, a, a, b, a + seg, b, b + seg, a + seg);
  }
}

function waterMesh(data, time) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(data.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
  g.setAttribute('wcol', new THREE.Float32BufferAttribute(data.col, 4));
  g.setIndex(data.idx);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { t: time, deep: { value: new THREE.Color(0x1c9cc4) }, shallow: { value: new THREE.Color(0x7be0e6) }, foam: { value: new THREE.Color(0xffffff) } },
    defines: { OCTAVES: 3 },
    vertexShader: 'attribute vec4 wcol; varying vec2 vUv; varying vec4 vCol; void main(){ vUv = uv; vCol = wcol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: WATER_FRAG, transparent: true, side: THREE.DoubleSide, depthWrite: false,
  }));
}

const SKY_COLORS = {
  zenith: { value: new THREE.Color(0x1a78dc) }, upper: { value: new THREE.Color(0x45a9ee) }, horizon: { value: new THREE.Color(0xffb27e) },
  below: { value: new THREE.Color(0x4fb2ee) }, abyss: { value: new THREE.Color(0x1f6fc4) },
};
const skyUniforms = () => Object.fromEntries(Object.entries(SKY_COLORS).map(([k, u]) => [k, { value: u.value.clone() }]));

const SKY_FRAG = `
  uniform vec3 zenith, upper, horizon, below, abyss, sun; uniform float t;
  void main(){
    vec3 d = normalize(vDir);
    float s = max(dot(d, sun), 0.0);
    vec3 up = mix(horizon, upper, smoothstep(-0.02, 0.13, d.y)); up = mix(up, zenith, smoothstep(0.2, 0.85, d.y));
    vec3 dn = mix(horizon, below, smoothstep(0.03, -0.12, d.y)); dn = mix(dn, abyss, smoothstep(-0.2, -0.8, d.y));
    vec3 c = d.y > 0.0 ? up : dn;
    c = mix(c, vec3(1.0, 0.86, 0.62), pow(s, 5.0) * 0.45 * smoothstep(-0.35, 0.1, d.y));
    if (d.y > 0.02) { // thin wind-combed streaks
      vec2 p = d.xz / (d.y + 0.12);
      float n = fbm(vec3(p.x * 0.55 + t * 0.006, p.y * 1.9, 2.0));
      c = mix(c, vec3(1.0, 0.97, 0.93), smoothstep(0.5, 0.78, n) * 0.6 * smoothstep(0.02, 0.2, d.y));
    } else if (d.y < -0.02) { // a floor of cloud far below
      vec2 p = d.xz / -d.y;
      float n = fbm(vec3(p * 1.15 + vec2(t * 0.008, 0.0), 7.0));
      float lit = fbm(vec3(p * 1.15 + vec2(t * 0.008 + sun.x * -0.22, sun.z * -0.22), 7.0));
      vec3 cloud = mix(vec3(0.3, 0.5, 0.86), vec3(0.92, 0.88, 0.84), clamp(0.5 + (n - lit) * 5.0, 0.0, 1.0));
      c = mix(c, cloud, smoothstep(0.42, 0.62, n) * 0.85 * smoothstep(-0.03, -0.2, d.y));
    }
    c += vec3(1.0, 0.8, 0.5) * pow(s, 60.0) * 0.5 + vec3(1.0, 0.95, 0.8) * smoothstep(0.9988, 0.9993, s) * 6.0;
    gl_FragColor = vec4(c, 1.0);
    ${OUTPUT_CHUNKS}
  }`;

/** Puffy instanced clouds that drift along +x and shrink away at the ends of their run. */
function buildClouds(quality, time) {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: time, sun: { value: SUN }, haze: { value: new THREE.Color(0x8fcbf0) } },
    vertexShader: `attribute vec2 drift; uniform float t; varying vec3 vN; varying vec3 vP; varying float vD;
      void main(){
        vec4 o = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float run = mod(o.x + 95.0 + t * drift.x, 190.0) - 95.0;
        float k = smoothstep(95.0, 72.0, abs(run));
        vec4 p = instanceMatrix * vec4(position * k, 1.0); p.x += run - o.x; p.y += sin(t * 0.3 + drift.y) * 0.25;
        vN = normalize(mat3(instanceMatrix) * normal); vP = p.xyz;
        vec4 mv = viewMatrix * modelMatrix * p; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 sun, haze; varying vec3 vN; varying vec3 vP; varying float vD;
      void main(){ vec3 n = normalize(mix(normalize(vN), normalize(cross(dFdx(vP), dFdy(vP))), 0.55)); float l = dot(n, sun) * 0.5 + 0.5; float up = n.y * 0.5 + 0.5;
        float k = up * 0.55 + l * 0.45;
        vec3 c = mix(vec3(0.13, 0.27, 0.66), vec3(0.27, 0.45, 0.82), smoothstep(0.15, 0.45, k));
        c = mix(c, vec3(0.6, 0.67, 0.84), smoothstep(0.42, 0.68, k));
        c = mix(c, vec3(1.05, 0.9, 0.74), smoothstep(0.66, 0.9, k));
        c = mix(c, haze, smoothstep(30.0, 120.0, vD) * 0.55);
        gl_FragColor = vec4(c * 0.9, 1.0); ${OUTPUT_CHUNKS} }`,
  });
  const rnd = makeRng(21);
  const shape = (seed, puffs) => {
    const r = makeRng(seed); const b = new Batch();
    for (let i = 0; i < puffs; i++) {
      const u = i / (puffs - 1) * 2 - 1;
      const s = (1 - Math.abs(u) ** 1.6 * 0.62) * r.range(0.75, 1.1);
      b.add(new THREE.IcosahedronGeometry(1, quality === 'low' ? 1 : 2), { at: [u * 2.2, s * 0.32, r.range(-0.55, 0.55)], scale: [s, s * 0.74, s * 0.9], rot: [0, r() * 6, 0] });
      const k = s * r.range(0.4, 0.58); const side = i % 2 ? 1 : -1; // small puffs break up the big ones
      b.add(new THREE.IcosahedronGeometry(1, 1), { at: [u * 2.4 + r.range(-0.3, 0.3), s * r.range(0.5, 0.85), side * r.range(0.45, 0.85)], scale: k, rot: [r() * 6, 0, 0] });
    }
    const g = b.geometry();
    g.deleteAttribute('color');
    const p = g.attributes.position; const nn = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { // icosphere facets smoothed, bellies flattened
      if (p.getY(i) < -0.18) { p.setY(i, -0.18 + (p.getY(i) + 0.18) * 0.3); nn.setXYZ(i, nn.getX(i) * 0.4, -1, nn.getZ(i) * 0.4); }
    }
    return g;
  };
  // [distance range, height range, size range, share]
  const bands = [[26, 48, -15, -9, 2.2, 3.6, 0.4], [50, 85, -24, -14, 5, 8.5, 0.35], [48, 85, 2, 20, 3, 6, 0.25]];
  const total = byQuality(quality, 16, 26, 34);
  [[1, 5], [2, 4], [3, 6]].forEach(([seed, puffs], s) => {
    const count = Math.round(total / 3);
    const geo = shape(seed, puffs);
    const drift = new Float32Array(count * 2);
    const list = [];
    for (let i = 0; i < count; i++) {
      const band = bands[i / count < 0.4 ? 0 : i / count < 0.75 ? 1 : 2];
      const a = ((i * 3 + s) / (count * 3)) * Math.PI * 2 * 5.3 + rnd.range(-0.3, 0.3);
      const d = rnd.range(band[0], band[1]); const k = rnd.range(band[4], band[5]);
      list.push({ at: [Math.cos(a) * d, rnd.range(band[2], band[3]), Math.sin(a) * d], rot: [0, rnd.range(-0.4, 0.4), 0], scale: k });
      drift.set([rnd.range(0.25, 0.6), rnd() * 6], i * 2);
    }
    const mesh = instances(geo, mat, list);
    geo.setAttribute('drift', new THREE.InstancedBufferAttribute(drift, 2));
    mesh.frustumCulled = false;
    group.add(mesh);
  });
  return group;
}

function buildBirds(count, time) {
  const g = new THREE.BufferGeometry();
  // body diamond plus two swept wings; `flap` weights the wing tips
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.5, -0.09, 0.02, 0, 0.09, 0.02, 0, 0, 0, -0.42,
    -0.62, 0.06, 0.1, -1.15, 0.02, -0.2, -0.08, 0.02, -0.16, 0.62, 0.06, 0.1, 1.15, 0.02, -0.2, 0.08, 0.02, -0.16], 3));
  g.setAttribute('flap', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0.5, 1, 0, 0.5, 1, 0], 1));
  g.setIndex([0, 1, 2, 1, 3, 2, 1, 4, 6, 4, 5, 6, 2, 9, 7, 7, 9, 8]);
  const rnd = makeRng(8);
  const orbit = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) orbit.set(i < 4 ? [22 + i * 1.1, -4.2 - (i % 2) * 0.7, i * 0.055, 0.05] : [rnd.range(18, 32), rnd.range(3, 9), rnd() * 6.3, rnd.range(0.05, 0.09)], i * 4);
  g.setAttribute('orbit', new THREE.InstancedBufferAttribute(orbit, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: time }, side: THREE.DoubleSide,
    vertexShader: `attribute float flap; attribute vec4 orbit; uniform float t; varying float vF;
      void main(){ float a = orbit.z + 3.75 + t * orbit.w; float beat = sin(t * 7.0 + orbit.z * 30.0) * smoothstep(-0.3, 0.5, sin(t * 0.7 + orbit.z * 9.0));
        vec3 p = position * 0.62; p.y += flap * beat * 0.42; vF = flap;
        vec2 f = vec2(-sin(a), cos(a)); vec2 s = vec2(f.y, -f.x);
        vec3 w = vec3(cos(a) * orbit.x, orbit.y + sin(t * 0.5 + orbit.z * 5.0) * 0.5, sin(a) * orbit.x);
        w.xz += f * p.z + s * p.x; w.y += p.y; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: `varying float vF; void main(){ gl_FragColor = vec4(mix(vec3(1.0, 0.98, 0.94), vec3(0.32, 0.38, 0.55), smoothstep(0.62, 0.9, vF)), 1.0); ${OUTPUT_CHUNKS} }`,
  });
  const mesh = new THREE.InstancedMesh(g, mat, count);
  mesh.frustumCulled = false;
  return mesh;
}

/** A little post mill for one of the islets. Returns the spinning sails as their own batch. */
function addMill(batch, at, turn) {
  const parent = matrix({ at, rot: [0, turn, 0] });
  batch.add(new THREE.CylinderGeometry(0.62, 0.92, 2.1, 8), { parent, at: [0, 1, 0], flat: true, paint: (p, nn, c) => { c.set(0xfff3dc); tintTo(c, 0xd8a98f, smooth(0.6, 0, p.y - at[1])); } });
  batch.add(new THREE.ConeGeometry(0.95, 0.85, 8), { parent, at: [0, 2.45, 0], color: 0xe8604c, flat: true });
  batch.add(roundBox(0.42, 0.75, 0.2, 0.08, 1), { parent, at: [0, 0.4, 0.83], rot: [-0.14, 0, 0], color: 0x7a4b36, flat: true });
  batch.add(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 8), { parent, at: [0, 1.45, 0.72], rot: [1.45, 0, 0], color: 0x4a7fb0, flat: true });
  batch.add(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 6), { parent, at: [0, 2.05, 0.75], rot: [Math.PI / 2, 0, 0], color: 0x7a4b36, flat: true });
  const sails = new Batch({ sway: true });
  for (let i = 0; i < 4; i++) {
    const arm = matrix({ rot: [0, 0, (i * Math.PI) / 2] });
    sails.add(new THREE.BoxGeometry(0.08, 1.5, 0.06), { parent: arm, at: [0, 0.78, 0], color: 0x7a4b36 });
    sails.add(new THREE.BoxGeometry(0.38, 1.05, 0.03), { parent: arm, at: [0.22, 0.98, 0], color: 0xfffaf0 });
  }
  const hub = new THREE.Object3D();
  hub.applyMatrix4(parent.clone().multiply(matrix({ at: [0, 2.05, 1.02] })));
  return { sails, hub };
}

function build({ quality = 'high' } = {}) {
  const group = new THREE.Group();
  const time = { value: 0 };
  const rnd = makeRng(12);
  const high = quality === 'high'; const low = quality === 'low';
  const env = reflectionMap([[0, '#5fb0ee'], [0.45, '#ffeccd'], [0.55, '#bfe0a0'], [1, '#5f9a4a']], [[0.2, 0.25, 0.16, '#ffffff']]);

  const uniforms = { ...skyUniforms(), sun: { value: SUN }, t: time };
  group.add(skyDome(SKY_FRAG, uniforms, low ? 3 : 5));
  group.add(buildClouds(quality, time));

  const paint = addWind(paintMaterial({ rough: 0.9 }), time, { lean: [0.13, 0.015, 0.05] });
  const flora = addWind(paintMaterial({ rough: 0.8, side: THREE.DoubleSide }), time, { lean: [0.16, 0, 0.07], speed: 2.1, scale: 0.6 });

  // --- main island
  const land = new Batch({ sway: true });
  const groundAt = addIsland(land, { at: [0, GROUND, 0], radius: mainRadius, depth: 8.5, seed: 2, seg: byQuality(quality, 64, 96, 128), rings: byQuality(quality, 12, 16, 20), soil: 5.6 });
  const slabs = makeRng(31);
  for (const [ring, count, size] of [[4.95, 17, 0.62], [5.95, 18, 0.72], [6.75, 19, 0.5]]) { // worn paving around the stump
    for (let i = 0; i < count; i++) {
      if (slabs() < (ring > 6.5 ? 0.45 : 0.08)) continue;
      const a = ((i + (ring > 5.5 && ring < 6.5 ? 0.5 : 0)) / count) * Math.PI * 2 + slabs.range(-0.06, 0.06);
      const s = size * slabs.range(0.8, 1.15); const r = ring + slabs.range(-0.12, 0.12);
      const sides = 6 + Math.floor(slabs() * 3); const tone = slabs();
      const outline = Array.from({ length: sides }, (_, k) => { const b = ((k + slabs.range(-0.22, 0.22)) / sides) * Math.PI * 2; const q = slabs.range(0.86, 1.08); return [Math.cos(b) * q, Math.sin(b) * q * 0.82]; });
      land.add(extrude(outline, 0.1, { bevel: 0.07, bevelSeg: 1 }).rotateX(-Math.PI / 2), {
        at: [Math.cos(a) * r, GROUND + slabs.range(-0.05, 0.0), Math.sin(a) * r], rot: [slabs.range(-0.03, 0.03), -a + Math.PI / 2 + slabs.range(-0.4, 0.4), slabs.range(-0.03, 0.03)], scale: [s, 1, s], flat: true,
        paint: (p, nn, c) => { c.set(0xd2bb9e); tintTo(c, 0xb09a9c, tone * 0.7); tintTo(c, 0xf0dcc0, smooth(0.95, 1, nn.y) * 0.25); if (nn.y < 0.5) tintTo(c, 0x7d6a86, 0.7); },
      });
    }
  }
  const treeDetail = low ? 1 : 2;
  addTree(land, { at: [-6.7, groundAt(-6.7, -5.6), -5.6], h: 2.75, lean: 1.05, turn: -0.15, leaves: 'blossom', seed: 3, detail: treeDetail });
  addTree(land, { at: [-8.2, groundAt(-8.2, -4.2), -4.2], h: 2.0, lean: 0.9, turn: 0.2, leaves: 'green', seed: 8, detail: treeDetail });
  addTree(land, { at: [5.4, groundAt(5.4, -6.5), -6.5], h: 2.2, lean: 0.95, turn: -0.05, leaves: 'lime', seed: 5, detail: treeDetail });
  addTree(land, { at: [6.1, groundAt(6.1, 5.9), 5.9], h: 1.9, lean: 1.1, turn: 0.1, leaves: 'green', seed: 11, detail: treeDetail });
  addTree(land, { at: [-8.1, groundAt(-8.1, 2.6), 2.6], h: 2.3, lean: 1, turn: 0.1, leaves: 'lime', seed: 14, detail: treeDetail });
  [[-5.1, -7.4, 0.62], [-4.3, -7.9, 0.34], [8.5, -3.2, 0.42], [6.3, -5.5, 0.4], [8.2, -5.6, 0.5], [6.0, -3.6, 0.26], [7.4, 0.4, 0.45], [-7.4, 0.2, 0.36], [-6.2, 4.9, 0.6], [2.2, 7.5, 0.4], [-1.6, -7.5, 0.3]]
    .forEach(([x, z, s], i) => addRock(land, [x, groundAt(x, z) + s * 0.2, z], s, i + 1));
  group.add(land.mesh(paint, { cast: true, receive: true }));

  const spots = [];
  const want = byQuality(quality, 110, 230, 380);
  for (let tries = 0; spots.length < want && tries < 6000; tries++) {
    const a = rnd() * Math.PI * 2; const r = Math.sqrt(rnd()) * 10.4;
    const x = Math.cos(a) * r; const z = Math.sin(a) * r;
    if (r < 6.75 || r > mainRadius(a) - 0.3 || Math.hypot(x - POND[0], z - POND[1]) < 1.55) continue;
    if (noise3(x * 0.6 + 70, z * 0.6 + 70, 5) < 0.36) continue;
    spots.push([x, z]);
  }
  const plants = new Batch({ sway: true });
  addFlora(plants, rnd, spots, groundAt, high);
  group.add(plants.mesh(flora, { receive: true }));

  group.add(...buildStump(quality, env));

  const shade = new SoftPatches();
  shade.add(0, GROUND + 0.1, 0, 5.7, 5.7, 0.62);
  group.add(shade.mesh(0x2a3a4a));

  // --- islets: each is one mesh that bobs on its own
  const floaters = [];
  const islet = (at, r, depth, seed, decorate) => {
    const b = new Batch({ sway: true });
    const radius = (a) => r * (0.82 + 0.4 * noise3(Math.cos(a) * 1.5 + 5, Math.sin(a) * 1.5 + 5, seed));
    const top = addIsland(b, { radius, depth, seed, seg: low ? 24 : 40, rings: low ? 4 : 6, flat: 0, bumps: 0.18 });
    const extra = decorate?.(b, top);
    const holder = new THREE.Group();
    holder.position.set(...at);
    holder.userData = { y: at[1], phase: seed * 1.7 };
    holder.add(b.mesh(paint));
    if (extra) holder.add(...extra);
    group.add(holder);
    floaters.push(holder);
  };
  let sails;
  const fall1 = { pos: [], uv: [], col: [], idx: [] };
  islet([10.8, -5.4, -21.5], 4.4, 6.5, 4, (b, top) => {
    addTree(b, { at: [-1.7, top(-1.7, -1), -1], h: 2.7, seed: 21, leaves: 'green', detail: 1 });
    addTree(b, { at: [2.0, top(2, -1.2), -1.2], h: 3.1, seed: 22, leaves: 'blossom', detail: 1 });
    addRock(b, [1.7, 0.1, 1.8], 0.6, 5); addRock(b, [-1.2, 0.1, 2.3], 0.45, 6);
    const wet = (x, z, lift) => [x, top(x, z) + lift, z];
    addPond(fall1, [0.1, 0.16, 0.5], 1.15, 8);
    addFalls(fall1, [wet(0.1, 1.2, 0.12), wet(0.15, 2.2, 0.12), wet(0.2, 3.3, 0.12), [0.25, -0.9, 4.75], [0.3, -4, 5.0], [0.3, -8, 5.1], [0.3, -12, 5.1]], [0.5, 0.75, 0.8, 0.85, 1.0, 1.3, 1.6], 2, [1, 0]);
    return [waterMesh(fall1, time)];
  });
  islet([-6.6, -5.9, -21], 3.2, 5, 9, (b, top) => {
    const mill = addMill(b, [0.2, top(0.2, -0.2) - 0.05, -0.2], 0.55);
    addTree(b, { at: [-1.7, top(-1.7, 0.6), 0.6], h: 1.9, seed: 31, leaves: 'lime', detail: 1 });
    sails = mill.sails.mesh(paint);
    mill.hub.add(sails);
    return [mill.hub];
  });
  islet([3.6, -10.5, -36], 4.4, 7, 14, (b, top) => { addTree(b, { at: [0, top(0, 0), 0], h: 3.6, seed: 41, leaves: 'blossom', detail: 1 }); });
  islet([-27, -4.5, 5], 5, 8, 17, (b, top) => { addTree(b, { at: [0.5, top(0.5, 0), 0], h: 4.2, seed: 51, leaves: 'green', detail: 1 }); addTree(b, { at: [-2, top(-2, 1), 1], h: 2.8, seed: 52, leaves: 'lime', detail: 1 }); });
  islet([20, -3.2, 22], 4.4, 7, 19, (b, top) => { addTree(b, { at: [-0.5, top(-0.5, 0), 0], h: 3.6, seed: 61, leaves: 'lime', detail: 1 }); });
  if (!low) {
    islet([33, -7, -12], 5.5, 9, 23, (b, top) => { addTree(b, { at: [0, top(0, 0), 0], h: 4.4, seed: 71, leaves: 'blossom', detail: 1 }); });
    islet([-10, -2.6, 31], 4.5, 7.5, 27, (b, top) => { addTree(b, { at: [1, top(1, 0), 0], h: 3.8, seed: 81, leaves: 'green', detail: 1 }); });
    islet([-35, -7, -22], 5, 8, 29, (b, top) => { addTree(b, { at: [0, top(0, 0), 0], h: 3.4, seed: 91, leaves: 'lime', detail: 1 }); });
  }

  // --- pond and the main waterfall
  const lilies = new Batch({ sway: true });
  [[-0.5, 0.35, 0.24, 0.3], [-0.15, 0.72, 0.17, 2.2], [0.45, -0.55, 0.2, 4]].forEach(([x, z, s, turn], i) => {
    const at = [POND[0] + x, GROUND + 0.115, POND[1] + z];
    lilies.add(new THREE.CylinderGeometry(s, s * 0.9, 0.03, 12, 1, false, turn, 5.6), { at, color: i % 2 ? 0x3f9a4a : 0x5fb548, flat: true });
    if (i !== 1) for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; lilies.add(new THREE.ConeGeometry(0.05, 0.13, 4), { at: [at[0] + Math.cos(a) * 0.05, at[1] + 0.07, at[2] + Math.sin(a) * 0.05], rot: [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], color: 0xffc4d6, flat: true }); }
  });
  group.add(lilies.mesh(paint, { receive: true }));
  const water = { pos: [], uv: [], col: [], idx: [] };
  const py = GROUND + 0.09;
  addPond(water, [POND[0], py, POND[1]], 1.35, 3);
  const dir = new THREE.Vector2(...POND).normalize();
  const along = (r, y) => [dir.x * r, y, dir.y * r];
  const edge = mainRadius(Math.atan2(POND[1], POND[0]));
  addFalls(water, [along(9.35, py + 0.01), along(edge - 0.7, py + 0.01), along(edge - 0.05, py - 0.12), along(edge + 0.42, py - 1), along(edge + 0.6, py - 5), along(edge + 0.65, py - 9), along(edge + 0.65, py - 13)], [0.3, 0.5, 0.52, 0.56, 0.75, 1, 1.25], 2, [-dir.y, dir.x]);
  group.add(waterMesh(water, time));

  group.add(buildBirds(byQuality(quality, 5, 8, 11), time));
  if (!low) {
    group.add(particles({ // petals carried downwind
      count: high ? 90 : 45, seed: 4, time, additive: false, size: [0.07, 0.13], color: [0xffa9bb, 0xffd3cf, 0xffffff, 0xffe9a8], opacity: 0.95, maxPx: 22,
      place: (r) => [r.range(-13, 13), r.range(-1.5, 3.4), r.range(-10, 6)],
      motion: `p.x = mod(p.x + 13.0 + t * (0.5 + seed * 0.6), 26.0) - 13.0; p.y += sin(t * (0.8 + seed) + seed * 30.0) * 0.4; p.z += sin(t * 0.6 + seed * 17.0) * 0.6;
        vA = smoothstep(13.0, 11.0, abs(p.x)) * smoothstep(5.2, 7.0, length(p.xz));`,
    }));
    group.add(particles({ // mist where the falls thin out
      count: 26, seed: 6, time, additive: false, size: [1.2, 2.4], color: 0xffffff, opacity: 0.2, maxPx: 200,
      place: (r) => [dir.x * (edge + 0.7) + r.range(-1, 1), py - r.range(6, 12), dir.y * (edge + 0.7) + r.range(-1, 1)],
      motion: 'p.y -= mod(t * 0.7 + seed * 5.0, 3.0); p.x += sin(t * 0.4 + seed * 20.0) * 0.4;',
    }));
  }

  // --- light
  const key = keyLight(0xffdfae, 2.95, [-8.5, 11.5, 5], quality, { size: 9.4 });
  const rim = new THREE.DirectionalLight(0xffa88c, 0.6);
  rim.position.set(7, 5, -9);
  group.add(key, key.target, rim, rim.target, new THREE.HemisphereLight(0xa9d4ff, 0x8fae62, 1.05));

  return {
    group,
    background: new THREE.Color(0x9fd6f0),
    fog: null,
    environment: env,
    exposure: 1.0,
    bloom: { strength: 0.14, radius: 0.55, threshold: 0.96 },
    palette: { accent: 0xffb347, glow: 0xfff2c2, felt: 0xdca667 },
    update(dt, t) {
      time.value = t;
      for (const f of floaters) {
        f.position.y = f.userData.y + Math.sin(t * 0.35 + f.userData.phase) * 0.22;
        f.rotation.z = Math.sin(t * 0.27 + f.userData.phase) * 0.012;
      }
      sails.rotation.z = -t * 0.7;
    },
    dispose() { disposeTree(group, [env]); },
  };
}

export const island = { id: 'island', name: 'Floating sky island', blurb: 'A breezy morning on a stump table above the clouds.', build };

import * as THREE from 'three';
import {
  Batch, GLSL_NOISE, OUTPUT_CHUNKS, SoftPatches, byHeight, byQuality, canvasTexture, clamp01, disposeTree, extrude,
  glowMaterial, lathe, makeRng, matrix, mottle, noise3, paintMaterial, particles, reflectionMap, roundBox as kitBox, smooth, tintTo, tube,
} from './kit.js';
import { suitMarks } from './suitmarks.js';

const FLOOR = -1.1;
const ROOM = { left: -9.8, right: 9.8, back: -8.9, front: 9.8, top: 8.4 };
const DARK = 0x0f0a10;

const C = {
  walnut: 0x7a4527, walnutDark: 0x4a2618, oak: 0xb4743c, brass: 0xe0a850, panel: 0x24566a, panelLight: 0x35748a,
  caramel: 0xb8622c, mustard: 0xdc9a2a, cream: 0xf2e2c4, rust: 0xc4502e, pine: 0x2f6b52, plum: 0x6b3558, rose: 0xd98a86,
};

/** Matrix for something standing on the floor against one of the four walls, facing into the room. */
const wallPlace = {
  back: (x, y = FLOOR) => matrix({ at: [x, y, ROOM.back] }),
  left: (z, y = FLOOR) => matrix({ at: [ROOM.left, y, z], rot: [0, Math.PI / 2, 0] }),
  right: (z, y = FLOOR) => matrix({ at: [ROOM.right, y, z], rot: [0, -Math.PI / 2, 0] }),
  front: (x, y = FLOOR) => matrix({ at: [x, y, ROOM.front], rot: [0, Math.PI, 0] }),
};

// Rounded boxes carry most of the triangles here, so each build caps how finely they are rounded.
let boxDetail = 4;
const roundBox = (w, h, d, r, seg = 3) => kitBox(w, h, d, r, Math.min(seg, boxDetail));

const shadeDown = (y0, y1, amount = 0.45) => (p, _n, c) => c.multiplyScalar(1 - amount * smooth(y1, y0, p.y));

// ------------------------------------------------------------------- props

function wainscot(b, parent, length, gaps = []) {
  const step = 1.5; const n = Math.round(length / step); const w = length / n;
  b.add(new THREE.BoxGeometry(length, 0.3, 0.1), { parent, at: [0, 0.15, 0.05], color: C.walnutDark });
  b.add(roundBox(length, 0.12, 0.17, 0.04, 2), { parent, at: [0, 2.02, 0.08], color: C.walnut });
  b.add(roundBox(length, 0.34, 0.3, 0.08, 2), { parent, at: [0, ROOM.top - FLOOR - 0.16, 0.14], color: C.walnutDark });
  b.add(new THREE.BoxGeometry(length, 1.75, 0.05), { parent, at: [0, 1.15, 0.025], color: C.panel, paint: shadeDown(FLOOR, 0.6, 0.35) });
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + w * (i + 0.5);
    if (gaps.some(([a, z]) => x > a && x < z)) continue;
    b.add(roundBox(w - 0.3, 1.32, 0.09, 0.04, 2), { parent, at: [x, 1.14, 0.06], color: C.panelLight, paint: shadeDown(FLOOR, 0.6, 0.35) });
    b.add(roundBox(w - 0.56, 1.06, 0.09, 0.03, 1), { parent, at: [x, 1.14, 0.085], color: C.panel });
  }
}

function books(b, parent, rnd, x0, x1, y, z, hMax) {
  const colors = [0xc4502e, 0x2f6b52, 0xdc9a2a, 0x3b5f8f, 0xf2e2c4, 0x7d3a52, 0x1f8f8a, 0x8a5a34, 0xd98a86, 0x4a3b78];
  let x = x0;
  while (x < x1 - 0.12) {
    if (rnd() < 0.09) { x += rnd.range(0.12, 0.4); continue; }
    const w = rnd.range(0.07, 0.15); const h = hMax * rnd.range(0.62, 0.92); const d = rnd.range(0.26, 0.34);
    const tilt = rnd() < 0.08 ? 0.18 : 0; const color = rnd.pick(colors);
    b.add(new THREE.BoxGeometry(w * 0.94, h, d), { parent, at: [x + w / 2 + tilt * 0.3, y + h / 2, z + d / 2 - 0.02], rot: [0, 0, -tilt], color, paint: (p, n, c) => { if (n.y > 0.7) c.set(0xf7ead0); } });
    if (h > hMax * 0.7) b.add(new THREE.BoxGeometry(w * 0.96, 0.035, 0.01), { parent, at: [x + w / 2 + tilt * 0.3, y + h * 0.78, z + d - 0.012], rot: [0, 0, -tilt], color: 0xffdf9a });
    x += w + tilt * 0.8;
  }
}

function bookcase(b, parent, rnd, w = 3, h = 4.8, d = 0.5) {
  b.add(roundBox(w, h, 0.08, 0.02, 1), { parent, at: [0, h / 2, 0.05], color: C.walnutDark });
  for (const s of [-1, 1]) b.add(roundBox(0.14, h, d, 0.04, 2), { parent, at: [s * (w / 2 - 0.07), h / 2, d / 2], color: C.walnut });
  b.add(roundBox(w + 0.2, 0.2, d + 0.14, 0.06, 2), { parent, at: [0, h, d / 2], color: C.walnut });
  b.add(roundBox(w + 0.1, 0.3, d + 0.08, 0.05, 2), { parent, at: [0, 0.15, d / 2], color: C.walnut });
  const rows = Math.round((h - 0.4) / 0.88); const gap = (h - 0.42) / rows;
  for (let i = 0; i < rows; i++) {
    const y = 0.32 + i * gap;
    b.add(roundBox(w - 0.2, 0.08, d - 0.04, 0.02, 1), { parent, at: [0, y, d / 2], color: C.oak });
    const left = -w / 2 + 0.18; const right = w / 2 - 0.18;
    books(b, parent, rnd, left, i % 2 ? right - 0.75 : right, y + 0.04, 0.08, gap - 0.14);
    if (i % 2) { // an ornament at the end of alternate shelves
      const kind = i % 3; const at = [right - 0.34, y + 0.04, 0.27];
      if (kind === 0) b.add(lathe([[0, 0], [0.12, 0.01], [0.17, 0.14], [0.09, 0.34], [0.12, 0.42], [0, 0.42]], 16), { parent, at, color: 0x2aa39a });
      else if (kind === 1) { b.add(new THREE.SphereGeometry(0.17, 18, 12), { parent, at: [at[0], at[1] + 0.24, at[2]], color: 0x4f8fb5 }); b.add(lathe([[0, 0], [0.12, 0], [0.04, 0.08], [0.03, 0.1]], 12), { parent, at, color: C.brass }); }
      else b.add(roundBox(0.3, 0.26, 0.24, 0.05, 2), { parent, at: [at[0], at[1] + 0.13, at[2]], color: C.rust });
    }
    }
}

function seat(b, parent, { w, color, cushion = color, cushions = 1, back = 1.15, pillows = [], legs = C.walnutDark }) {
  const soft = shadeDown(FLOOR, FLOOR + 0.75, 0.5);
  const inner = w - 0.62;
  b.add(roundBox(w, 0.46, 1.45, 0.14, 3), { parent, at: [0, 0.42, 0], color, paint: soft });
  b.add(roundBox(w - 0.08, back + 0.1, 0.42, 0.19, 4), { parent, at: [0, 0.35 + back / 2 + 0.05, -0.55], rot: [-0.12, 0, 0], color, paint: soft });
  for (const s of [-1, 1]) b.add(roundBox(0.38, 0.82, 1.42, 0.18, 4), { parent, at: [s * (w / 2 - 0.17), 0.62, 0.03], color, paint: soft });
  for (let i = 0; i < cushions; i++) {
    const cw = inner / cushions; const x = -inner / 2 + cw * (i + 0.5);
    b.add(roundBox(cw - 0.03, 0.3, 1.12, 0.12, 4), { parent, at: [x, 0.75, 0.14], color: cushion });
    b.add(roundBox(cw - 0.05, 0.78, 0.3, 0.14, 4), { parent, at: [x, 1.18, -0.33], rot: [-0.2, 0, 0], color: cushion });
  }
  for (const [x, hue, turn] of pillows) b.add(roundBox(0.55, 0.55, 0.2, 0.1, 4), { parent, at: [x, 1.12, -0.02], rot: [-0.35, turn, 0.12 * Math.sign(turn)], color: hue });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(new THREE.CylinderGeometry(0.07, 0.045, 0.24, 8), { parent, at: [sx * (w / 2 - 0.2), 0.12, sz * 0.55], color: legs });
}

/** One curved leaf, folded along its midrib and visible from both sides. */
function leafGeometry(length, width, droop) {
  const pos = []; const idx = []; const n = 7;
  for (let i = 0; i <= n; i++) {
    const u = i / n; const w = width * Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.06)) ** 0.75;
    const y = Math.sin(u * 1.4) * length * 0.62 - droop * u * u * length; const z = u * length * 0.85;
    pos.push(-w, y + w * 0.3, z, 0, y, z, w, y + w * 0.3, z);
  }
  for (let i = 0; i < n; i++) for (const k of [0, 1]) { const a = i * 3 + k; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  const back = idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]] + pos.length / 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...pos], 3));
  g.setIndex([...idx, ...back]);
  g.computeVertexNormals();
  return g;
}

function plant(b, at, { leaves = 14, size = 1.2, pot = C.rust, dark = 0x1d6a4a, light = 0x6fbf62, seed = 1, potSize = 0.42 }) {
  const rnd = makeRng(seed);
  b.add(lathe([[0, 0], [0.7, 0], [0.76, 0.06], [1, 1.12], [1.08, 1.16], [1.08, 1.32], [0.96, 1.34], [0.92, 1.2], [0, 1.2]], 24), { at, scale: potSize, color: pot, paint: shadeDown(at[1], at[1] + 0.4, 0.4) });
  for (let i = 0; i < leaves; i++) {
    const a = i * 2.4 + rnd.range(-0.3, 0.3); const lift = 0.25 + 0.75 * (i / leaves);
    const s = size * rnd.range(0.7, 1.05) * (1.1 - lift * 0.25); const base = at[1] + potSize * 1.2;
    b.add(leafGeometry(s, s * 0.26, 0.95 - lift * 0.55), {
      at: [at[0] + Math.sin(a) * 0.05, base + lift * size * 0.42, at[2] + Math.cos(a) * 0.05], rot: [-0.25 - lift * 0.55, a, 0, 'YXZ'], color: dark,
      paint: (p, n, c) => { tintTo(c, light, clamp01((p.y - base) / (size * 1.3)) * 0.75 + (n.y > 0.3 ? 0.12 : 0)); },
    });
    b.add(tube([[0, 0, 0], [Math.sin(a) * 0.05, lift * size * 0.42, Math.cos(a) * 0.05]], 0.018, { seg: 2, radial: 5 }), { at: [at[0], base, at[2]], color: dark });
  }
}

function tableLamp(b, glow, parent, { h = 0.75, base = C.brass, s = 1 } = {}) {
  b.add(lathe([[0, 0], [0.17, 0], [0.17, 0.04], [0.05, 0.08], [0.11, 0.2], [0.12, 0.3], [0.04, 0.42], [0.025, h], [0, h]].map(([r, y]) => [r * s, y * s]), 20), { parent, color: base });
  glow.add(lathe([[0.3, h - 0.18], [0.19, h + 0.24]].map(([r, y]) => [r * s, y * s]), 24), { parent, color: 0xffbb66, intensity: 1.05, paint: (p, n, c) => c.multiplyScalar(0.8 + 0.5 * noise3(p.y * 3, 1, 1)) });
}

const pictureHues = [[0xe07a4a, 0x2f6b52, 0xf6d9a0], [0x4f8fb5, 0xf2e2c4, 0x2a3c66], [0xd98a86, 0x6b3558, 0xf6d9a0], [0x8bb174, 0xf2e2c4, 0xc4502e]];
function picture(b, parent, x, y, w, h, k) {
  const [sky, hill, sun] = pictureHues[k % pictureHues.length];
  b.add(roundBox(w + 0.16, h + 0.16, 0.09, 0.03, 2), { parent, at: [x, y, 0.06], color: k % 2 ? C.brass : C.walnut });
  b.add(new THREE.PlaneGeometry(w, h), { parent, at: [x, y, 0.111], color: sky });
  b.add(new THREE.CircleGeometry(w * 0.16, 24), { parent, at: [x + w * 0.16, y + h * 0.16, 0.114], color: sun });
  const hillShape = new THREE.Shape(); hillShape.moveTo(-w / 2, -h / 2); hillShape.lineTo(-w / 2, -h * 0.1); hillShape.quadraticCurveTo(-w * 0.2, h * 0.16, 0, -h * 0.12); hillShape.quadraticCurveTo(w * 0.25, -h * 0.34, w / 2, -h * 0.06); hillShape.lineTo(w / 2, -h / 2);
  b.add(new THREE.ShapeGeometry(hillShape, 8), { parent, at: [x, y, 0.117], color: hill });
}

function sconce(b, glow, parent) {
  b.add(roundBox(0.18, 0.4, 0.08, 0.04, 2), { parent, at: [0, 0, 0.05], color: C.brass });
  b.add(tube([[0, -0.05, 0.08], [0, -0.12, 0.26], [0, 0.05, 0.32]], 0.03, { seg: 8, radial: 8 }), { parent, color: C.brass });
  glow.add(lathe([[0.17, 0.05], [0.11, 0.36]], 20), { parent, at: [0, 0, 0.32], color: 0xffb765, intensity: 1.1 });
}

function curtain(b, parent, x, y0, y1, w, color) {
  const n = 40; const rows = 8; const pos = []; const idx = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows; const pinch = 1 - 0.35 * Math.exp(-(((v - 0.42) / 0.16) ** 2));
    for (let j = 0; j <= n; j++) {
      const u = j / n - 0.5;
      pos.push(u * w * pinch, y0 + (y1 - y0) * v, 0.17 + Math.sin(u * w * 15 + Math.sin(v * 3) * 0.5) * 0.085 * (0.7 + 0.3 * pinch));
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  b.add(g, { parent, at: [x, 0, 0], color, paint: (p, nn, c) => c.multiplyScalar(0.62 + 0.5 * clamp01(nn.dot(new THREE.Vector3(0, 0, 1).transformDirection(parent)))) });
  b.add(new THREE.TorusGeometry(w * 0.27, 0.045, 8, 20).rotateX(Math.PI / 2), { parent, at: [x, y0 + (y1 - y0) * 0.42, 0.17], scale: [1.15, 1, 0.5], color: C.brass });
}

// ----------------------------------------------------------------- shaders

function skylineTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    const rnd = makeRng(77);
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0b1440'); sky.addColorStop(0.45, '#28307a'); sky.addColorStop(0.75, '#6a4a9a'); sky.addColorStop(1, '#b0688f');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const halo = g.createRadialGradient(w * 0.68, h * 0.24, 10, w * 0.68, h * 0.24, 190);
    halo.addColorStop(0, 'rgba(210,225,255,0.75)'); halo.addColorStop(0.25, 'rgba(170,190,255,0.28)'); halo.addColorStop(1, 'rgba(120,140,255,0)');
    g.fillStyle = halo; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fbf6e4'; g.beginPath(); g.arc(w * 0.68, h * 0.24, 38, 0, 7); g.fill();
    g.fillStyle = 'rgba(190,190,215,0.5)'; for (const [x, y, r] of [[-10, -8, 9], [12, 6, 6], [-4, 16, 5]]) { g.beginPath(); g.arc(w * 0.68 + x, h * 0.24 + y, r, 0, 7); g.fill(); }
    for (const [base, tint, lit, density] of [[0.52, '#3f3a86', 0.3, 0.2], [0.66, '#26235c', 0.6, 0.24], [0.84, '#141136', 0.85, 0.26]]) {
      for (let x = -10; x < w;) {
        const bw = rnd.range(26, 64); const top = h * (base + rnd.range(-0.13, 0.08));
        g.fillStyle = tint; g.fillRect(x, top, bw, h - top);
        if (rnd() < 0.35) { g.beginPath(); g.moveTo(x, top); g.lineTo(x + bw / 2, top - rnd.range(14, 34)); g.lineTo(x + bw, top); g.fill(); }
        for (let yy = top + 8; yy < h - 6; yy += 13) for (let xx = x + 6; xx < x + bw - 8; xx += 11) {
          if (rnd() > density) continue;
          g.fillStyle = rnd() < 0.8 ? `rgba(255,${190 + Math.floor(rnd() * 45)},110,${lit})` : `rgba(130,225,255,${lit})`;
          g.fillRect(xx, yy, 5, 6.5);
        }
        x += bw + rnd.range(-6, 8);
      }
    }
  });
}

const WINDOW_FRAG = `
  uniform sampler2D city; uniform float t; varying vec2 vUv; ${GLSL_NOISE}
  vec3 drops(vec2 uv, vec2 cells, float speed){ // xy = refraction, z = wetness
    vec2 g = uv * cells; float col = floor(g.x); float r0 = h31(vec3(col, 3.0, cells.x));
    g.y += t * speed * (0.5 + r0) + r0 * 9.0; vec2 id = floor(g); vec2 f = fract(g) - 0.5; float r = h31(vec3(id, cells.y));
    vec2 p = vec2((r - 0.5) * 0.55 + sin((f.y + r) * 7.0) * 0.05, -0.18 + r * 0.2); vec2 d = f - p; d.y *= cells.x / cells.y * 1.1;
    float size = 0.1 + 0.1 * r; float m = smoothstep(size, size * 0.4, length(d)) * step(0.55, r);
    float trail = smoothstep(size * 0.5, 0.0, abs(d.x)) * smoothstep(0.0, 0.1, d.y) * smoothstep(0.7, 0.1, d.y) * step(0.55, r) * 0.2;
    return vec3(d * m * 1.5 + vec2(d.x, 0.0) * trail, m + trail); }
  void main(){
    vec3 a = drops(vUv, vec2(13.0, 7.0), 0.32) + drops(vUv + 3.7, vec2(21.0, 12.0), 0.16) * 0.6;
    vec3 c = texture2D(city, clamp(vUv - a.xy * 0.42, 0.0, 1.0)).rgb;
    float streak = pow(vnoise(vec3(vUv.x * 90.0 + vUv.y * 8.0, vUv.y * 3.0 + t * 7.0, 1.0)), 9.0);
    c = c * 1.25 + vec3(0.35, 0.45, 0.8) * streak * 0.6 + a.z * vec3(0.05, 0.07, 0.14);
    c *= 0.82 + 0.18 * smoothstep(0.0, 0.12, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
    gl_FragColor = vec4(c, 1.0); ${OUTPUT_CHUNKS} }`;

const FIRE_FRAG = `
  uniform float t; varying vec2 vUv; varying float vSeed; ${GLSL_NOISE}
  void main(){
    float x = (vUv.x - 0.5) * 2.0; float y = vUv.y;
    float n = fbm(vec3(x * 2.1 + vSeed * 9.0, y * 2.3 - t * 1.9, t * 0.35 + vSeed * 5.0));
    float lick = fbm(vec3(x * 5.0 + vSeed, y * 3.0 - t * 3.1, 8.0));
    float width = 0.86 * pow(max(0.0, 1.0 - y), 0.55) * (0.62 + 0.55 * sin(x * 4.0 + vSeed * 6.0 + t * 0.7) * 0.4 + 0.2);
    float d = 1.0 - abs(x + (n - 0.47) * 1.5 * y) / max(width, 0.01);
    float heat = d * 0.9 + (n - 0.5) * 1.3 + (lick - 0.5) * 0.7 - y * 0.55 + 0.12;
    vec3 c = mix(vec3(0.75, 0.07, 0.01), vec3(1.0, 0.33, 0.04), smoothstep(0.05, 0.35, heat));
    c = mix(c, vec3(1.0, 0.74, 0.24), smoothstep(0.35, 0.72, heat)); c = mix(c, vec3(1.0, 0.95, 0.75), smoothstep(0.75, 1.1, heat));
    float a = smoothstep(0.0, 0.22, heat) * smoothstep(0.0, 0.05, y);
    gl_FragColor = vec4(c * (1.1 + heat * 1.3), a); ${OUTPUT_CHUNKS} }`;

// ---------------------------------------------------------------- big parts

function buildFireplace(b, glow, x) {
  const parent = wallPlace.back(x);
  const rnd = makeRng(15);
  const stone = (px, py, pz, w, h, d) => b.add(roundBox(w - 0.045, h - 0.045, d, 0.09, 1), {
    parent, at: [px, py, pz], rot: [0, rnd.range(-0.05, 0.05), rnd.range(-0.02, 0.02)], color: rnd.pick([0xa89a92, 0x8d8390, 0xc0ae9c, 0x7c7484, 0xb09684]), paint: mottle(0.1, 2.2),
  });
  // breast of rounded field stones around the opening (1.9 wide, 1.55 tall)
  const W = 3.7; const open = 0.98; const openTop = 1.62;
  const rise = ROOM.top - FLOOR - openTop;
  b.add(new THREE.BoxGeometry(W - 0.1, rise, 0.72), { parent, at: [0, openTop + rise / 2, 0.36], color: 0x4a4450 });
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(W / 2 - open, openTop + 0.1, 0.72), { parent, at: [s * (open + (W / 2 - open) / 2), openTop / 2, 0.36], color: 0x5e5560 });
  for (let y = 0; y < ROOM.top - FLOOR - 0.3;) {
    const h = rnd.range(0.34, 0.46); const mid = y + h / 2;
    for (let px = -W / 2; px < W / 2 - 0.12;) {
      let w = Math.min(rnd.range(0.42, 0.85), W / 2 - px); if (W / 2 - px - w < 0.25) w = W / 2 - px;
      if (mid < openTop && px + w > -open && px < open) {
        if (px < -open) w = -open - px; else { px = open; continue; }
      }
      if (w > 0.12) stone(px + w / 2, mid, 0.74, w, h, 0.26);
      px += w;
    }
    y += h;
  }
  // arch stones, mantel, hearth
  for (let i = -3; i <= 3; i++) b.add(roundBox(0.31, 0.44, 0.3, 0.07, 2), { parent, at: [i * 0.315, openTop + 0.17 - Math.abs(i) * 0.02, 0.8], rot: [0, 0, -i * 0.06], color: i % 2 ? 0xcbb6a0 : 0xb79f8e });
  b.add(roundBox(W + 0.5, 0.2, 0.72, 0.07, 3), { parent, at: [0, 2.32, 0.76], color: C.walnut });
  for (const s of [-1, 1]) b.add(roundBox(0.24, 0.32, 0.4, 0.07, 2), { parent, at: [s * 1.6, 2.08, 0.86], color: C.walnutDark });
  b.add(roundBox(W + 0.3, 0.2, 1.5, 0.07, 3), { parent, at: [0, 0.1, 1.2], color: 0x8a7c84, paint: mottle(0.16, 2) });
  // firebox
  b.add(new THREE.PlaneGeometry(open * 2 + 0.2, openTop + 0.2), { parent, at: [0, openTop / 2, 0.06], color: 0x2a120c });
  glow.add(new THREE.PlaneGeometry(open * 2, 0.95, 8, 6), { parent, at: [0, 0.66, 0.07], color: 0xff6a1f, paint: (p, n, c, l) => c.multiplyScalar(0.55 * Math.max(0, 1 - Math.hypot(l.x / 1.05, (l.y + 0.4) / 0.95))) });
  // grate, logs, embers
  for (const [lx, ly, lz, ry, r] of [[-0.12, 0.36, 0.42, 0.18, 0.15], [0.16, 0.36, 0.66, -0.12, 0.14], [0.02, 0.58, 0.54, 0.5, 0.12]]) {
    b.add(new THREE.CylinderGeometry(r, r, 1.15, 9).rotateZ(Math.PI / 2), { parent, at: [lx, ly, lz], rot: [0, ry, 0], color: 0x5a3220, paint: (p, n, c) => { if (Math.abs(n.y) < 0.2 && Math.abs(n.x) > 0.6) c.set(0xe2a765); } });
  }
  glow.add(roundBox(1.35, 0.12, 0.5, 0.05, 2), { parent, at: [0, 0.27, 0.52], color: 0xff5a14, intensity: 1.5, paint: (p, n, c) => c.multiplyScalar(0.25 + 1.3 * noise3(p.x * 9 + 40, p.y * 9 + 40, p.z * 9 + 40) ** 2) });
  for (const s of [-1, 1]) b.add(lathe([[0, 0], [0.09, 0], [0.05, 0.06], [0.04, 0.42], [0.08, 0.5], [0, 0.6]], 12), { parent, at: [s * 0.78, 0.2, 0.95], color: C.brass });
  // mantel dressing
  for (const [cx, h] of [[-1.55, 0.42], [-1.3, 0.28], [1.45, 0.36]]) {
    b.add(new THREE.CylinderGeometry(0.075, 0.08, h, 14), { parent, at: [cx, 2.42 + h / 2, 0.82], color: C.cream });
    glow.add(new THREE.SphereGeometry(0.05, 10, 8), { parent, at: [cx, 2.42 + h + 0.08, 0.82], scale: [0.8, 1.7, 0.8], color: 0xffc060, intensity: 1.8 });
  }
  b.add(lathe([[0, 0], [0.34, 0], [0.34, 0.1], [0, 0.1]], 20), { parent, at: [0.1, 2.42, 0.72], color: C.walnut });
  b.add(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 28).rotateX(Math.PI / 2), { parent, at: [0.1, 2.84, 0.72], color: C.brass });
  b.add(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 28).rotateX(Math.PI / 2), { parent, at: [0.1, 2.84, 0.83], color: C.cream });
  for (const [a, l] of [[0.6, 0.2], [2.4, 0.13]]) b.add(new THREE.BoxGeometry(0.025, l, 0.01).translate(0, l / 2, 0), { parent, at: [0.1, 2.84, 0.85], rot: [0, 0, -a], color: 0x33202a });
  // firewood basket
  b.add(lathe([[0, 0], [0.36, 0], [0.42, 0.2], [0.42, 0.42], [0.38, 0.42], [0.36, 0.1], [0, 0.1]], 18), { parent, at: [2.5, 0, 0.95], color: 0xa9743f, paint: (p, n, c) => c.multiplyScalar(0.8 + 0.3 * (Math.sin(p.y * 60) > 0)) });
  for (const [lx, lz, r, a] of [[2.4, 0.9, 0.1, 0.2], [2.62, 0.86, 0.09, -0.25], [2.5, 1.1, 0.11, 0.05]]) b.add(new THREE.CylinderGeometry(r, r, 0.75, 8), { parent, at: [lx, 0.48, lz], rot: [0.1, 0, a], color: 0x6b3f28, paint: (p, n, c) => { if (n.y > 0.7) c.set(0xe2a765); } });
}

function fireMesh(x, time, low) {
  const list = low ? [[0, 0.5, 1.5, 1.25, 0]] : [[-0.2, 0.42, 1.2, 1.05, 0.2], [0.22, 0.56, 1.15, 1.2, 0.6], [0, 0.7, 1.35, 0.85, 0.9]];
  const b = new Batch({ uv: true });
  const parent = wallPlace.back(x);
  for (const [px, pz, w, h, seed] of list) b.add(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), { parent, at: [px, 0.3, pz], color: new THREE.Color(seed, 0, 0) });
  const mesh = b.mesh(new THREE.ShaderMaterial({
    uniforms: { t: time }, defines: { OCTAVES: 3 }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 color; varying vec2 vUv; varying float vSeed; void main(){ vUv = uv; vSeed = color.r; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: FIRE_FRAG,
  }));
  mesh.renderOrder = 3;
  return mesh;
}

function buildWindow(b, group, x, time) {
  const W = 4.7; const y0 = 0.72; const y1 = 5.6; const mid = (y0 + y1) / 2; const H = y1 - y0;
  const parent = wallPlace.back(x);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.ShaderMaterial({
    uniforms: { city: { value: skylineTexture() }, t: time }, defines: { OCTAVES: 2 },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: WINDOW_FRAG,
  }));
  glass.applyMatrix4(parent.clone().multiply(matrix({ at: [0, mid, 0.06] })));
  group.add(glass);
  for (const s of [-1, 1]) b.add(roundBox(0.2, H + 0.3, 0.26, 0.05, 2), { parent, at: [s * (W / 2 + 0.06), mid, 0.13], color: C.walnut });
  b.add(roundBox(W + 0.4, 0.2, 0.3, 0.05, 2), { parent, at: [0, y1 + 0.08, 0.14], color: C.walnut });
  for (const s of [-1 / 6, 1 / 6]) b.add(roundBox(0.09, H, 0.14, 0.03, 1), { parent, at: [s * W, mid, 0.11], color: C.walnut });
  for (const f of [0.32, 0.66]) b.add(roundBox(W, 0.09, 0.14, 0.03, 1), { parent, at: [0, y0 + H * f, 0.11], color: C.walnut });
  // window seat
  b.add(roundBox(W + 0.6, 0.56, 1.0, 0.05, 2), { parent, at: [0, 0.28, 0.5], color: C.panelLight, paint: shadeDown(FLOOR, FLOOR + 0.6, 0.4) });
  b.add(roundBox(W + 0.7, 0.1, 1.1, 0.04, 2), { parent, at: [0, 0.58, 0.52], color: C.walnut });
  b.add(roundBox(W + 0.4, 0.2, 0.92, 0.09, 3), { parent, at: [0, 0.71, 0.54], color: C.rust });
  for (const [px, hue, turn, s] of [[-1.9, C.cream, 0.35, 0.62], [-1.42, 0x2aa39a, 0.1, 0.52], [1.85, C.mustard, -0.4, 0.62], [1.4, C.rose, -0.15, 0.5]]) b.add(roundBox(s, s, 0.22, 0.11, 4), { parent, at: [px, 0.78 + s / 2, 0.36], rot: [-0.3, turn, 0], color: hue });
  curtain(b, parent, -W / 2 - 0.42, 0.05, y1 + 0.25, 0.95, C.plum); curtain(b, parent, W / 2 + 0.42, 0.05, y1 + 0.25, 0.95, C.plum);
  b.add(new THREE.CylinderGeometry(0.05, 0.05, W + 2.4, 10).rotateZ(Math.PI / 2), { parent, at: [0, y1 + 0.3, 0.2], color: C.brass });
}

function buildTable(quality, env) {
  const wood = new Batch();
  const seg = byQuality(quality, 64, 96, 112);
  const grain = (p, _n, c) => { const a = Math.atan2(p.z, p.x); c.multiplyScalar(0.86 + 0.3 * noise3(a * 26 + 80, p.y * 5 + 9, Math.hypot(p.x, p.z) * 3)); };
  wood.add(lathe([[0, -0.36], [3.3, -0.36], [3.55, -0.33], [3.72, -0.25], [3.9, -0.2], [4.0, -0.12], [4.0, -0.05], [3.95, 0.015], [3.86, 0.038], [3.7, 0.038], [3.62, 0.022], [3.6, -0.01]], seg), { color: C.walnut, paint: (p, n, c) => { grain(p, n, c); if (p.y > 0.03) tintTo(c, 0xb0703c, 0.35); if (p.y < -0.3) c.multiplyScalar(0.5); } });
  wood.add(lathe([[0.0, -1.1], [1.55, -1.1], [1.6, -1.02], [1.35, -0.95], [0.9, -0.92], [0.62, -0.8], [0.75, -0.66], [0.95, -0.55], [0.8, -0.44], [1.5, -0.36]], 40), { color: C.walnut, paint: grain });
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * Math.PI / 2;
    wood.add(tube([[Math.cos(a) * 0.7, -0.72, Math.sin(a) * 0.7], [Math.cos(a) * 1.6, -0.8, Math.sin(a) * 1.6], [Math.cos(a) * 2.5, -1.0, Math.sin(a) * 2.5]], [0.2, 0.13], { seg: 10, radial: 10 }), { color: C.walnutDark });
    wood.add(new THREE.SphereGeometry(0.17, 16, 10), { at: [Math.cos(a) * 2.55, -0.97, Math.sin(a) * 2.55], color: C.brass });
  }
  wood.add(new THREE.TorusGeometry(3.63, 0.022, 6, seg).rotateX(Math.PI / 2), { at: [0, 0.018, 0], color: C.brass });
  const body = wood.mesh(paintMaterial({ rough: 0.42, env, envIntensity: 0.75 }), { cast: true, receive: true });

  const size = byQuality(quality, 1024, 1536, 2048);
  const map = canvasTexture(size, size, (g) => {
    const mid = size / 2; const R = mid; const u = size / 2048;
    const base = g.createRadialGradient(mid, mid, 0, mid, mid, R);
    base.addColorStop(0, '#5a2d52'); base.addColorStop(0.6, '#4f2749'); base.addColorStop(1, '#381a38');
    g.fillStyle = base; g.fillRect(0, 0, size, size);
    const rnd = makeRng(9);
    for (let i = 0; i < 26000 * u; i++) { // nap
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,190,220,0.045)' : 'rgba(10,0,14,0.09)';
      const l = rnd.range(3, 9) * u; g.fillRect(rnd() * size, rnd() * size, l, 1.6 * u);
    }
    const gold = 'rgba(232,178,96,0.92)';
    const ring = (q, w, dash) => { g.setLineDash(dash ? [18 * u, 11 * u] : []); g.lineWidth = w * u; g.strokeStyle = gold; g.beginPath(); g.arc(mid, mid, q * R, 0, 7); g.stroke(); g.setLineDash([]); };
    ring(0.955, 7, true); ring(0.905, 5); ring(0.79, 5); ring(0.4, 4, true);
    for (let i = 0; i < 48; i++) { // embroidered diamonds and stitches in the border
      const a = (i / 48) * Math.PI * 2; const nearMark = Math.abs((((a + 0.0001) % (Math.PI / 2)) - Math.PI / 4)) < 0.14;
      if (nearMark) continue;
      g.save(); g.translate(mid + Math.cos(a) * R * 0.8475, mid + Math.sin(a) * R * 0.8475); g.rotate(a);
      if (i % 2) { g.beginPath(); g.moveTo(0, -20 * u); g.lineTo(26 * u, 0); g.lineTo(0, 20 * u); g.lineTo(-26 * u, 0); g.closePath(); g.lineWidth = 5 * u; g.strokeStyle = gold; g.stroke(); } else { g.fillStyle = '#d98a86'; g.beginPath(); g.arc(0, 0, 8 * u, 0, 7); g.fill(); }
      g.restore();
    }
    suitMarks(g, size, R * 0.8475, R * 0.05, () => { g.fillStyle = '#f0c078'; g.fill(); });
  });
  const cloth = new THREE.Mesh(new THREE.CircleGeometry(3.62, 72).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.95 }));
  cloth.receiveShadow = true;
  return [body, cloth];
}

function rugTexture(size) {
  return canvasTexture(size, size, (g) => {
    const mid = size / 2; const u = size / 2048; const R = mid;
    const disc = (q, css) => { g.fillStyle = css; g.beginPath(); g.arc(mid, mid, q * R, 0, 7); g.fill(); };
    disc(1, '#cdb184'); disc(0.978, '#8e3528'); disc(0.925, '#cdb184'); disc(0.914, '#1d4650'); disc(0.752, '#cdb184'); disc(0.741, '#8e3528'); disc(0.665, '#cdb184'); disc(0.655, '#74303f');
    const around = (n, q, fn) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.save(); g.translate(mid + Math.cos(a) * q * R, mid + Math.sin(a) * q * R); g.rotate(a + Math.PI / 2); fn(i); g.restore(); } };
    around(96, 0.951, () => { g.fillStyle = '#c99a50'; g.beginPath(); g.moveTo(-17 * u, 15 * u); g.lineTo(0, -15 * u); g.lineTo(17 * u, 15 * u); g.fill(); });
    around(36, 0.833, (i) => { // alternating sprigs and medallions
      if (i % 2) {
        g.fillStyle = '#c99a50'; g.beginPath(); g.moveTo(0, -66 * u); g.quadraticCurveTo(48 * u, 0, 0, 66 * u); g.quadraticCurveTo(-48 * u, 0, 0, -66 * u); g.fill();
        g.fillStyle = '#8e3528'; g.beginPath(); g.moveTo(0, -38 * u); g.quadraticCurveTo(26 * u, 0, 0, 38 * u); g.quadraticCurveTo(-26 * u, 0, 0, -38 * u); g.fill();
      } else {
        g.fillStyle = '#a9b39a'; for (const q of [-1, 1]) for (const y of [-34, 0, 34]) { g.beginPath(); g.ellipse(q * 27 * u, y * u, 23 * u, 8 * u, q * -0.6, 0, 7); g.fill(); }
        g.fillStyle = '#b8734e'; g.fillRect(-3.5 * u, -58 * u, 7 * u, 116 * u);
      }
    });
    around(64, 0.703, (i) => { g.fillStyle = i % 2 ? '#c99a50' : '#1d4650'; g.beginPath(); g.moveTo(0, -26 * u); g.lineTo(20 * u, 0); g.lineTo(0, 26 * u); g.lineTo(-20 * u, 0); g.fill(); });
    around(48, 0.61, () => { g.fillStyle = 'rgba(205,177,132,0.6)'; g.beginPath(); g.arc(0, 0, 7 * u, 0, 7); g.fill(); });
    const rnd = makeRng(2);
    for (let i = 0; i < 34000 * u; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,240,210,0.07)' : 'rgba(20,5,10,0.1)'; g.fillRect(rnd() * size, rnd() * size, 9 * u, 2.4 * u); }
  });
}

function floorTexture() {
  return canvasTexture(1024, 1024, (g, S) => {
    const rnd = makeRng(4); const w = S / 8; const l = S / 2; // herringbone tile: planks w wide, l long
    g.fillStyle = '#3a2014'; g.fillRect(0, 0, S, S);
    const plank = (x, y, horizontal) => {
      const hue = rnd.range(21, 28); const lum = rnd.range(27, 38);
      g.save(); g.translate(x, y); if (!horizontal) { g.rotate(Math.PI / 2); g.scale(1, -1); }
      g.fillStyle = `hsl(${hue} 52% ${lum}%)`; g.fillRect(2, 2, l - 4, w - 4);
      for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(${rnd() < 0.6 ? '40,16,6' : '255,190,120'},${rnd.range(0.06, 0.2)})`; g.lineWidth = rnd.range(1, 3.5); const yy = rnd.range(6, w - 6); g.beginPath(); g.moveTo(3, yy); g.bezierCurveTo(l * 0.3, yy + rnd.range(-9, 9), l * 0.7, yy + rnd.range(-9, 9), l - 3, yy + rnd.range(-6, 6)); g.stroke(); }
      g.restore();
    };
    for (let i = -8; i < 16; i++) for (let k = -2; k < 3; k++) { const x = i * w + k * l * 2; const y = i * w; for (const [ox, oy] of [[0, 0], [0, -S], [0, S]]) { plank(x + ox, y + oy, true); plank(x + l + ox, y + oy - l + w, false); } }
  }, { repeat: [1, 1] });
}

function wallTexture() {
  return canvasTexture(256, 256, (g, S) => {
    g.fillStyle = '#1d4a5c'; g.fillRect(0, 0, S, S);
    const sprig = (x, y) => {
      g.save(); g.translate(x, y); g.strokeStyle = '#3f8090'; g.fillStyle = '#34707f'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, 46); g.lineTo(0, -40); g.stroke();
      for (const s of [-1, 1]) for (const [yy, k] of [[26, 1], [4, 0.85], [-18, 0.65]]) { g.beginPath(); g.ellipse(s * 17 * k, yy - 9, 18 * k, 7 * k, s * -0.7, 0, 7); g.fill(); }
      g.fillStyle = '#c99a58'; g.beginPath(); g.arc(0, -47, 5, 0, 7); g.fill(); g.restore();
    };
    sprig(64, 64); sprig(192, 192);
  }, { repeat: [1, 1] });
}

function buildShell() {
  const b = new Batch({ uv: true });
  const { left, right, back, front, top } = ROOM; const h = top - FLOOR;
  const dim = (p, _n, c) => { // corners and ceiling line fall into shadow
    const corner = Math.min(right - Math.abs(p.x), p.z > 0 ? front - p.z : p.z - back);
    c.setScalar((0.8 + 0.5 * smooth(0, 2.6, Math.max(corner, 0.35 * Math.abs(corner)))) * (1 - 0.62 * smooth(2.0, top - 0.5, p.y)));
  };
  const plane = (w, parent) => {
    const g = new THREE.PlaneGeometry(w, h, 24, 12); const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.3, uv.getY(i) * h / 1.3);
    b.add(g, { parent, at: [0, h / 2, 0], paint: dim });
  };
  plane(right - left, wallPlace.back((left + right) / 2)); plane(right - left, wallPlace.front((left + right) / 2));
  plane(front - back, wallPlace.left((front + back) / 2)); plane(front - back, wallPlace.right((front + back) / 2));
  const walls = b.mesh(paintMaterial({ rough: 0.9 }), { receive: false });
  walls.material.map = wallTexture();

  const f = new Batch({ uv: true });
  const g = new THREE.PlaneGeometry(38, 38, 38, 38).rotateX(-Math.PI / 2); const uv = g.attributes.uv; const p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) { const x = p.getX(i) / 5.2; const z = p.getZ(i) / 5.2; uv.setXY(i, (x + z) * 0.7071, (x - z) * 0.7071); }
  f.add(g, { at: [0, FLOOR, 0], paint: (q, _n, c) => { const out = Math.max(Math.abs(q.x) - 9.6, q.z - 9.6, -q.z - 8.7); c.setScalar(1 - smooth(-0.2, 3.4, out)); } });
  const floor = f.mesh(paintMaterial({ rough: 0.55 }), { receive: true });
  floor.material.map = floorTexture();
  return { walls, floor };
}

function hangingLamp(b, glow) {
  const y = 6.35;
  b.add(lathe([[0.98, 0], [1.0, 0.03], [0.9, 0.22], [0.62, 0.46], [0.24, 0.62], [0.12, 0.78], [0.1, 0.92], [0, 0.94]], 36), { at: [0, y, 0], color: 0x1f6b5c });
  b.add(new THREE.TorusGeometry(0.98, 0.035, 8, 40).rotateX(Math.PI / 2), { at: [0, y + 0.01, 0], color: C.brass });
  b.add(new THREE.CylinderGeometry(0.025, 0.025, 5, 6), { at: [0, y + 3.4, 0], color: 0x2a1a18 });
  glow.add(lathe([[0.1, 0.62], [0.58, 0.45], [0.87, 0.2], [0.96, 0.03]], 32), { at: [0, y - 0.01, 0], color: 0xffd08a, intensity: 1.1 });
  glow.add(new THREE.SphereGeometry(0.24, 18, 12), { at: [0, y + 0.2, 0], color: 0xffe2b0, intensity: 2.4 });
}

function lampBeam() {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 3.4, 3.4, 40, 1, true), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(vec3(1.0, 0.72, 0.38), f * pow(vUv.y, 2.4) * 0.16); ${OUTPUT_CHUNKS} }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  mesh.position.y = 4.65;
  mesh.renderOrder = 4;
  return mesh;
}

function build({ quality = 'high' } = {}) {
  const group = new THREE.Group();
  const time = { value: 0 };
  const low = quality === 'low';
  boxDetail = byQuality(quality, 1, 2, 4);
  const rnd = makeRng(33);
  const env = reflectionMap([[0, '#3a2418'], [0.45, '#6b3f26'], [0.6, '#3a2220'], [1, '#2a1512']], [[0.5, 0.08, 0.3, '#ffe0a8'], [0.12, 0.5, 0.2, '#ff8a3a'], [0.8, 0.45, 0.16, '#6f8fd8']]);
  const paint = paintMaterial({ rough: 0.72, env, envIntensity: 0.5 });
  const lit = glowMaterial({ side: THREE.DoubleSide });

  const { walls, floor } = buildShell();
  group.add(walls, floor);

  // Tall things live in one group per wall. When the camera swings behind a wall, that group steps out of the way.
  const sides = {};
  for (const side of ['back', 'left', 'right', 'front']) sides[side] = { group: new THREE.Group(), b: new Batch(), glow: new Batch() };
  const loose = new Batch(); const lowGlow = new Batch();

  // back wall: fireplace, window
  {
    const { b, glow, group: g } = sides.back;
    wainscot(b, wallPlace.back(0), ROOM.right - ROOM.left, [[-7.2, -3.0], [1.4, 8]]);
    buildFireplace(b, glow, -5.1);
    buildWindow(b, g, 4.7, time);
    g.add(fireMesh(-5.1, time, low));
    picture(b, wallPlace.back(0, 0), -1.75, 2.15, 1.0, 1.25, 0); picture(b, wallPlace.back(0, 0), -0.35, 2.4, 0.9, 0.7, 1); picture(b, wallPlace.back(0, 0), -0.35, 1.45, 0.9, 0.7, 2);
  }
  // left wall: a run of bookcases
  {
    const { b } = sides.left;
    wainscot(b, wallPlace.left(0.45), ROOM.front - ROOM.back);
    for (const z of [-4.9, -1.7, 1.5]) bookcase(b, wallPlace.left(z), rnd, 3.05, 4.7);
    picture(b, wallPlace.left(0, 0), -5.6, 2.2, 1.3, 1.6, 3);
  }
  // right wall: pictures and sconces over the sofa
  {
    const { b, glow } = sides.right;
    wainscot(b, wallPlace.right(0.45), ROOM.front - ROOM.back);
    [[-2.6, 2.5, 1.5, 1.1, 1], [-0.75, 2.75, 1.1, 1.5, 3], [1.0, 2.45, 1.3, 1.0, 0]].forEach(([x, y, w, h, k]) => picture(b, wallPlace.right(0.4, 0), x, y, w, h, k));
    for (const z of [-4.0, 5.05]) sconce(b, glow, wallPlace.right(z, 1.5));
  }
  // front wall: door, bookcase
  {
    const { b, glow } = sides.front;
    for (const x of [-2.6, 2.6]) sconce(b, glow, wallPlace.front(x, 2.1));
    wainscot(b, wallPlace.front(0), ROOM.right - ROOM.left, [[-1.6, 1.6]]);
    const d = wallPlace.front(0);
    b.add(roundBox(2.3, 4.2, 0.16, 0.05, 2), { parent: d, at: [0, 2.1, 0.08], color: C.walnut });
    b.add(roundBox(1.9, 3.95, 0.2, 0.05, 2), { parent: d, at: [0, 1.98, 0.1], color: C.rust });
    for (const y of [1.05, 2.85]) for (const x of [-0.45, 0.45]) b.add(roundBox(0.7, y < 2 ? 1.4 : 1.7, 0.22, 0.04, 2), { parent: d, at: [x, y, 0.11], color: 0xd4653f });
    b.add(new THREE.SphereGeometry(0.09, 14, 10), { parent: d, at: [0.8, 1.95, 0.28], color: C.brass });
    bookcase(b, wallPlace.front(5.4), rnd, 3.2, 4.4); picture(b, wallPlace.front(0, 0), 5.6, 2.3, 1.6, 1.2, 1);
  }

  // free-standing furniture, all low enough to look over
  const place = (x, z, ry) => matrix({ at: [x, FLOOR, z], rot: [0, ry, 0] });
  seat(loose, place(-7.7, -4.35, 1.02), { w: 1.95, color: C.mustard, back: 1.35, pillows: [[0.1, C.cream, -0.2]] });
  seat(loose, place(8.35, 0.9, -Math.PI / 2), { w: 4.6, color: C.caramel, cushions: 3, cushion: 0xc87038, back: 1.1, pillows: [[-1.6, 0x2aa39a, 0.25], [1.55, C.cream, -0.25], [1.05, C.rust, -0.1]] });
  seat(loose, place(-7.6, 5.4, 2.25), { w: 1.95, color: C.pine, back: 1.35, pillows: [[0, C.mustard, 0.15]] });
  // side tables with lamps
  const sideTable = (x, z, lampOn = true) => {
    const p = place(x, z, 0.4);
    loose.add(lathe([[0, 0], [0.34, 0], [0.32, 0.06], [0.07, 0.12], [0.06, 0.78], [0.5, 0.84], [0.52, 0.9], [0, 0.9]], 24), { parent: p, color: C.walnut });
    if (lampOn) tableLamp(loose, lowGlow, p.clone().multiply(matrix({ at: [0, 0.9, 0] })), { h: 0.78, s: 1.05 });
    loose.add(lathe([[0, 0], [0.08, 0], [0.09, 0.16], [0.075, 0.16], [0.07, 0.03], [0, 0.03]], 14), { parent: p, at: [0.3, 0.9, 0.18], color: 0x2aa39a });
  };
  sideTable(-8.75, -2.55); sideTable(8.75, -2.4); sideTable(-8.8, 7.4);
  // stacks of books by the hearth
  [[-1.5, -7.75, 5, 0.3], [-1.25, -8.3, 3, -0.4]].forEach(([x, z, n, ry]) => { for (let i = 0; i < n; i++) loose.add(roundBox(0.62 - i * 0.03, 0.11, 0.46, 0.025, 1), { at: [x, FLOOR + 0.06 + i * 0.115, z], rot: [0, ry + rnd.range(-0.35, 0.35), 0], color: [C.rust, 0x3b5f8f, C.mustard, C.pine, C.cream][i % 5] }); });
  plant(loose, [1.15, FLOOR, -8.05], { size: 1.05, leaves: 13, pot: C.cream, seed: 4, potSize: 0.36 });
  plant(loose, [8.6, FLOOR, -7.6], { size: 1.75, leaves: 18, pot: C.rust, seed: 7, potSize: 0.5 });
  plant(loose, [-8.7, FLOOR, -7.7], { size: 1.35, leaves: 14, pot: 0x2aa39a, seed: 11, potSize: 0.42, light: 0x9ccf6a });
  plant(loose, [8.6, FLOOR, 7.6], { size: 1.6, leaves: 16, pot: C.mustard, seed: 13, potSize: 0.48 });

  const lamp = new Batch(); const lampGlow = new Batch(); const pendant = new THREE.Group();
  hangingLamp(lamp, lampGlow);
  pendant.add(lamp.mesh(paint), lampGlow.mesh(lit), lampBeam());

  for (const s of Object.values(sides)) {
    s.group.add(s.b.mesh(paint, { receive: true }));
    if (!s.glow.empty) s.group.add(s.glow.mesh(lit));
    group.add(s.group);
  }
  group.add(loose.mesh(paint, { cast: true, receive: true }), lowGlow.mesh(lit), pendant);

  // rug: low disc with a fringe
  const rugMap = rugTexture(byQuality(quality, 1024, 1536, 2048));
  const rug = new THREE.Mesh(new THREE.CircleGeometry(7.35, 96).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: rugMap, roughness: 1, color: 0xe8e0dc }));
  rug.position.y = FLOOR + 0.035;
  rug.receiveShadow = true;
  const fringe = new Batch({ flat: true });
  for (let i = 0; i < 150; i++) { const a = (i / 150) * Math.PI * 2; fringe.add(new THREE.BoxGeometry(0.28, 0.02, 0.07), { at: [Math.cos(a) * 7.45, FLOOR + 0.02, Math.sin(a) * 7.45], rot: [0, -a + rnd.range(-0.2, 0.2), 0], color: 0xe9d3a6 }); }
  group.add(rug, fringe.mesh(paint, { receive: true }));

  group.add(...buildTable(quality, env));

  const shade = new SoftPatches();
  shade.add(0, FLOOR + 0.05, 0, 5.2, 5.2, 0.42);
  shade.add(-7.7, FLOOR + 0.02, -4.35, 1.7, 1.7, 0.75).add(8.35, FLOOR + 0.02, 0.9, 1.6, 3.2, 0.75).add(-7.6, FLOOR + 0.02, 5.4, 1.7, 1.7, 0.75);
  shade.add(8.6, FLOOR + 0.02, -7.6, 1.1, 1.1, 0.7).add(-8.7, FLOOR + 0.02, -7.7, 1, 1, 0.7).add(1.15, FLOOR + 0.02, -8.05, 0.8, 0.8, 0.7).add(-1.4, FLOOR + 0.02, -7.9, 0.8, 0.8, 0.6);
  shade.add(0, FLOOR + 0.015, ROOM.back + 0.3, 11, 1.4, 0.7).add(ROOM.left + 0.3, FLOOR + 0.015, 0.4, 1.4, 11, 0.7).add(ROOM.right - 0.3, FLOOR + 0.015, 0.4, 1.4, 11, 0.7);
  group.add(shade.mesh(0x0a0408));

  const pools = new SoftPatches();
  pools.wall(wallPlace.right(-4.0), 0, 3.0, 2.3, 2.1, 0.5).wall(wallPlace.right(5.05), 0, 3.0, 2.3, 2.1, 0.5).wall(wallPlace.right(-2.4), 0, 1.7, 1.8, 1.6, 0.35);
  pools.wall(wallPlace.front(-2.6), 0, 3.6, 2.4, 2.2, 0.5).wall(wallPlace.front(2.6), 0, 3.6, 2.4, 2.2, 0.5).wall(wallPlace.left(7.4), 0, 2.2, 2.4, 2.2, 0.55);
  group.add(pools.mesh(0xff9a48, true));

  if (!low) {
    group.add(particles({ // dust in the lamplight
      count: quality === 'high' ? 130 : 70, seed: 3, time, size: [0.02, 0.05], color: [0xffd9a0, 0xffe9c8], opacity: 0.55, twinkle: 0.8, maxPx: 10,
      place: (r) => { const a = r() * 6.3; const q = Math.sqrt(r()) * 7.5; return [Math.cos(a) * q, r.range(0.6, 6), Math.sin(a) * q]; },
      motion: 'p += vec3(sin(t * 0.13 + seed * 31.0), sin(t * 0.1 + seed * 17.0) * 0.7, cos(t * 0.11 + seed * 23.0)) * 0.7;',
    }));
    group.add(particles({ // sparks above the logs
      count: 22, seed: 5, time, size: [0.03, 0.06], color: [0xff9a3a, 0xffc76a], opacity: 1, maxPx: 8,
      place: (r) => [-5.1 + r.range(-0.55, 0.55), FLOOR + 0.4, ROOM.back + 0.55],
      motion: 'float k = fract(t * (0.25 + seed * 0.35) + seed * 7.0); p.y += k * 1.15; p.x += sin(k * 7.0 + seed * 20.0) * 0.12; vA = (1.0 - k) * smoothstep(0.0, 0.1, k) * 1.6;',
    }));
  }

  // --- light
  const key = new THREE.SpotLight(0xffd2a0, 2.5, 0, 0.92, 0.8, 0);
  key.position.set(-1.8, 9.2, 3.0);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(byQuality(quality, 1024, 1536, 2048));
  key.shadow.camera.near = 2; key.shadow.camera.far = 16;
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.045; key.shadow.radius = 3;
  const fire = new THREE.PointLight(0xff7a30, 27, 13, 1.9);
  fire.position.set(-5.1, 0.1, ROOM.back + 1.7);
  // Soft light from behind the player, so a held hand (outside the lamp's cone) reads as well as the table.
  const fill = new THREE.DirectionalLight(0xffc89a, 1.0);
  fill.position.set(1.5, 7, 12);
  const moon = new THREE.DirectionalLight(0x8fa4f0, 0.6);
  moon.position.set(6, 5, -9);
  const glowL = new THREE.PointLight(0xffa04a, 9, 8, 1.8); glowL.position.set(-8.3, 0.95, -2.6);
  const glowR = new THREE.PointLight(0xffa04a, 9, 8, 1.8); glowR.position.set(8.3, 0.95, -2.5);
  group.add(key, key.target, fill, fill.target, fire, moon, moon.target, glowL, glowR, new THREE.HemisphereLight(0x9a93d0, 0x8a4c30, 1.15));

  // A mesh that is always drawn tells us where the camera is, which decides which walls to open up.
  const eye = new THREE.Vector3(0, 6, 8);
  walls.frustumCulled = false;
  walls.onBeforeRender = (_r, _s, camera) => { eye.setFromMatrixPosition(camera.matrixWorld); openWalls(); };
  const openWalls = () => {
    sides.back.group.visible = eye.z > ROOM.back + 0.3; sides.front.group.visible = eye.z < ROOM.front - 0.3;
    // High framings (portrait) would look down past the lamp at the far seat, so it is drawn up out of the way.
    pendant.position.y = Math.max(0, eye.y - 6.6) * 1.6; pendant.visible = pendant.position.y < 8;
    sides.left.group.visible = eye.x > ROOM.left + 0.3; sides.right.group.visible = eye.x < ROOM.right - 0.3;
  };

  return {
    group,
    background: new THREE.Color(DARK),
    fog: null,
    environment: env,
    exposure: 1.1,
    bloom: { strength: 0.3, radius: 0.6, threshold: 0.92 },
    palette: { accent: 0xffa64d, glow: 0xffc98a, felt: 0x4f2749 },
    update(dt, t) {
      time.value = t;
      fire.intensity = 27 * (0.86 + 0.16 * Math.sin(t * 9.1) * Math.sin(t * 5.3 + 1) + 0.12 * Math.sin(t * 17.7 + 2));
      fire.position.x = -5.1 + Math.sin(t * 7.3) * 0.05;
    },
    dispose() { disposeTree(group, [env]); },
  };
}

export const lounge = { id: 'lounge', name: 'Cozy night lounge', blurb: 'Lamplight, rain on the glass and a crackling fire.', build };

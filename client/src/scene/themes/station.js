import * as THREE from 'three';
import {
  Batch, OUTPUT_CHUNKS, SoftPatches, blob, byQuality, canvasTexture, clamp01, disposeTree, extrude, glowMaterial,
  instances, keyLight, lathe, makeRng, matrix, mottle, noise3, paintMaterial, paints, particles, reflectionMap, roundBox,
  skyDome, smooth, tintTo, tube,
} from './kit.js';
import { suitMarks } from './suitmarks.js';

const DECK = -1.1;
const SUN = new THREE.Vector3(-0.83, 0.44, 0.02).normalize();
// Kept low and behind the far seat so its lit limb and rings cross the top of the default view.
const PLANET = { dir: new THREE.Vector3(-0.3, -0.66, -0.72).normalize(), dist: 100, radius: 41, tilt: new THREE.Vector3(0.36, 0.9, 0.3).normalize() };

const C = { hull: 0xd3d9ec, hullDark: 0x6d7599, deck: 0x3a4468, deckDark: 0x232b4a, deckLight: 0x55618c, trim: 0x171d36, cyan: 0x4fe3ff, amber: 0xffa23d, magenta: 0xff5fb0 };

const SKY_FRAG = `
  uniform vec3 sun, pDir, tilt; uniform float pDist, pRad, t;
  float ringDensity(float r){ // r is 0..1 across the ring system
    float a = 0.55 + 0.45 * vnoise(vec3(r * 26.0, 1.0, 1.0)); a *= 0.6 + 0.4 * vnoise(vec3(r * 90.0, 4.0, 2.0));
    a *= smoothstep(0.0, 0.05, r) * smoothstep(1.0, 0.93, r);
    a *= 1.0 - 0.92 * smoothstep(0.03, 0.012, abs(r - 0.61)); a *= 1.0 - 0.7 * smoothstep(0.014, 0.004, abs(r - 0.86));
    return a * mix(0.75, 1.0, smoothstep(0.1, 0.4, r)); }
  void main(){
    vec3 d = normalize(vDir); vec3 c = vec3(0.004, 0.006, 0.02);
    // nebula: a warped band with warm and cool lobes
    vec3 q = d * 2.1 + vec3(3.1, 0.0, 1.7); float w = fbm(q); float n = fbm(q * 1.7 + w * 2.4 + 4.0); float n2 = fbm(q * 3.1 - w * 1.6 + 9.0);
    float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.86, -0.36))) * 1.9 + (w - 0.5) * 1.5, 2.0));
    float dens = smoothstep(0.34, 0.8, n) * band;
    vec3 neb = mix(vec3(0.05, 0.09, 0.42), vec3(0.36, 0.05, 0.4), smoothstep(0.4, 0.75, n2)); neb = mix(neb, vec3(0.9, 0.32, 0.22), smoothstep(0.6, 0.85, n) * 0.7); neb = mix(neb, vec3(0.05, 0.42, 0.5), smoothstep(0.5, 0.3, w) * 0.6);
    c += neb * dens * 0.58 + vec3(0.016, 0.026, 0.09) * band * 0.7; c *= 1.0 - 0.6 * smoothstep(0.52, 0.72, fbm(q * 2.3 + 20.0)) * band;
    // sun
    float s = max(dot(d, sun), 0.0); c += vec3(1.0, 0.86, 0.66) * (pow(s, 900.0) * 3.0 + pow(s, 24.0) * 0.12) + vec3(1.0, 0.97, 0.9) * smoothstep(0.99935, 0.9996, s) * 14.0;
    // planet
    vec3 pc = pDir * pDist; float b = dot(d, pc); float perp = sqrt(max(0.0, pDist * pDist - b * b)); float px = fwidth(perp) + 1e-4;
    float disc = b > 0.0 ? smoothstep(px, -px, perp - pRad) : 0.0; float tHit = b - sqrt(max(0.0, pRad * pRad - perp * perp));
    float air = b > 0.0 ? max(0.0, perp - pRad) : 1e3; vec3 limbN = normalize(d * b - pc);
    float limbLit = smoothstep(-0.35, 0.65, dot(limbN, sun));
    c += (vec3(1.0, 0.42, 0.28) * exp(-air * 1.3) * 0.75 + vec3(0.42, 0.12, 0.5) * exp(-air * 0.32) * 0.2) * (0.06 + limbLit) * (1.0 - disc);
    // rings: plane through the planet's centre
    float dn = dot(d, tilt); float tr = dot(pc, tilt) / (abs(dn) < 1e-4 ? 1e-4 : dn); vec3 hp = d * tr - pc; float rr = length(hp) / pRad;
    float ringK = (rr - 1.28) / (2.42 - 1.28); float ring = tr > 0.0 && ringK > 0.0 && ringK < 1.0 ? ringDensity(ringK) : 0.0;
    float along = dot(hp, sun); float off = length(hp - sun * along); float ringShade = along < 0.0 ? smoothstep(pRad * 0.94, pRad * 1.04, off) : 1.0;
    vec3 ringCol = mix(vec3(0.86, 0.4, 0.22), vec3(0.5, 0.4, 0.66), smoothstep(0.15, 0.95, ringK)) * (0.06 + 0.94 * ringShade) * (0.42 + 0.3 * vnoise(vec3(ringK * 60.0, 2.0, 7.0)));
    if (disc > 0.0) {
      vec3 h = d * tHit; vec3 nn = normalize(h - pc); float lat = dot(nn, tilt);
      vec3 ax = normalize(cross(tilt, vec3(0.0, 0.0, 1.0))); vec3 ay = cross(tilt, ax); float lon = atan(dot(nn, ax), dot(nn, ay));
      vec3 sp = vec3(cos(lon + t * 0.004), sin(lon + t * 0.004), 0.0) * sqrt(max(0.0, 1.0 - lat * lat));
      float swirl = fbm(vec3(sp.xy * 2.4, lat * 7.0)) - 0.5; float y = lat * 9.0 + swirl * 1.9;
      float b1 = vnoise(vec3(y * 1.15, 3.0, 1.0)); float b2 = vnoise(vec3(y * 3.1, 8.0, 2.0)); float fine = fbm(vec3(sp.xy * 7.0, lat * 34.0 + swirl * 5.0));
      vec3 pcol = mix(vec3(0.6, 0.09, 0.09), vec3(1.0, 0.37, 0.12), smoothstep(0.25, 0.75, b1)); pcol = mix(pcol, vec3(1.0, 0.64, 0.34), smoothstep(0.6, 0.9, b2) * 0.75); pcol = mix(pcol, vec3(0.3, 0.07, 0.24), smoothstep(0.62, 0.95, 1.0 - b1) * 0.7); pcol *= 0.8 + 0.4 * fine;
      vec2 storm = vec2((lon + 1.05) * 1.6, (lat - 0.42) * 5.2); pcol = mix(pcol, vec3(1.0, 0.92, 0.82), smoothstep(1.0, 0.55, length(storm) + (fine - 0.5) * 0.5) * 0.8);
      float lam = dot(nn, sun); float day = smoothstep(-0.22, 0.75, lam);
      float st = dot(pc - h, tilt) / dot(sun, tilt); vec3 rp = h + sun * st - pc; float rk = (length(rp) / pRad - 1.28) / 1.14; float shade = st > 0.0 && rk > 0.0 && rk < 1.0 ? ringDensity(rk) : 0.0;
      pcol *= day * (1.0 - shade * 0.75) * 0.72 + vec3(0.05, 0.018, 0.07) * (0.35 + 0.65 * b1); float fres = pow(1.0 - clamp(dot(nn, -d), 0.0, 1.0), 2.6);
      pcol += mix(vec3(0.45, 0.1, 0.4), vec3(1.0, 0.5, 0.3), day) * fres * (0.05 + day * 0.7);
      c = mix(c, pcol, disc);
      if (tr > tHit) ring = 0.0;
    }
    c = mix(c, ringCol, clamp(ring, 0.0, 0.94) * (tr < b || disc < 0.5 ? 1.0 : 0.0));
    gl_FragColor = vec4(c, 1.0); ${OUTPUT_CHUNKS}
  }`;

function starField(count, time, seed, radius, size) {
  return particles({
    count, seed, time, size, color: [0xffffff, 0xcfe0ff, 0xffe3c4, 0xa9c8ff, 0xffffff], twinkle: 0.45, maxPx: 7, opacity: 1,
    place: (r) => { const y = r.range(-1, 1); const a = r() * Math.PI * 2; const q = Math.sqrt(1 - y * y); return [Math.cos(a) * q * radius, y * radius, Math.sin(a) * q * radius]; },
    // stars never show through the planet
    motion: `vec3 sd = normalize(p); float hide = dot(sd, vec3(${PLANET.dir.toArray().map((x) => x.toFixed(4)).join(',')})); vA = 1.0 - smoothstep(${Math.cos(Math.asin(PLANET.radius / PLANET.dist) + 0.012).toFixed(4)}, ${Math.cos(Math.asin(PLANET.radius / PLANET.dist)).toFixed(4)}, hide); vA *= 0.3 + 0.7 * seed * seed;`,
  });
}

/** Deck plates with panel lines, hex grip tiles and painted markings. */
function deckTexture(size) {
  return canvasTexture(size, size, (g) => {
    const mid = size / 2; const u = size / 2048; const R = mid; const rnd = makeRng(6);
    g.fillStyle = '#232941'; g.fillRect(0, 0, size, size);
    const h = 46 * u; const w = h * Math.sqrt(3);
    for (let row = -1; row < size / (h * 1.5) + 1; row++) for (let col = -1; col < size / w + 1; col++) {
      const x = col * w + (row % 2 ? w / 2 : 0); const y = row * h * 1.5; const r = Math.hypot(x - mid, y - mid) / R;
      if (r > 0.93) continue;
      const tone = rnd.range(-3, 5) + (rnd() < 0.05 ? 7 : 0);
      g.fillStyle = `hsl(226 26% ${25 + tone}%)`; g.beginPath();
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(x + Math.cos(a) * h * 0.95, y + Math.sin(a) * h * 0.95); }
      g.fill();
    }
    const band = (a, b, css) => { g.beginPath(); g.arc(mid, mid, b * R, 0, 7); g.arc(mid, mid, a * R, 0, 7, true); g.fillStyle = css; g.fill('evenodd'); };
    band(0.905, 1, '#a9b1cb'); band(0.888, 0.905, '#12172c'); band(0.66, 0.672, '#12172c'); band(0.672, 0.684, '#7a86b4'); band(0, 0.6, '#1d2338');
    g.strokeStyle = '#1a2040'; g.lineWidth = 9 * u;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + 0.13; g.beginPath(); g.moveTo(mid + Math.cos(a) * R * 0.684, mid + Math.sin(a) * R * 0.684); g.lineTo(mid + Math.cos(a) * R, mid + Math.sin(a) * R); g.stroke(); }
    for (let i = 0; i < 6; i++) { // hazard chevrons and pad numbers on the rim
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6 + 0.13;
      g.save(); g.translate(mid + Math.cos(a) * R * 0.952, mid + Math.sin(a) * R * 0.952); g.rotate(a + Math.PI / 2);
      g.fillStyle = '#ff9d38'; for (let k = -4; k <= 4; k++) { g.beginPath(); g.moveTo(k * 40 * u - 12 * u, 26 * u); g.lineTo(k * 40 * u + 8 * u, -26 * u); g.lineTo(k * 40 * u + 26 * u, -26 * u); g.lineTo(k * 40 * u + 6 * u, 26 * u); g.fill(); }
      g.restore();
    }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '190,200,240' : '8,10,24'},${rnd.range(0.05, 0.16)})`; const a = rnd() * 7; const r = Math.sqrt(rnd()) * R; g.fillRect(mid + Math.cos(a) * r, mid + Math.sin(a) * r, rnd.range(6, 46) * u, 2.5 * u); }
  });
}

function tableTexture(size) {
  return canvasTexture(size, size, (g) => {
    const mid = size / 2; const u = size / 2048; const R = mid;
    const base = g.createRadialGradient(mid, mid, 0, mid, mid, R); base.addColorStop(0, '#26305c'); base.addColorStop(0.55, '#1d264c'); base.addColorStop(1, '#141a36');
    g.fillStyle = base; g.fillRect(0, 0, size, size);
    g.strokeStyle = 'rgba(120,160,255,0.10)'; g.lineWidth = 2.5 * u;
    const h = 62 * u; const w = h * Math.sqrt(3);
    for (let row = -1; row < size / (h * 1.5) + 1; row++) for (let col = -1; col < size / w + 1; col++) { const x = col * w + (row % 2 ? w / 2 : 0); const y = row * h * 1.5; if (Math.hypot(x - mid, y - mid) > R * 0.76) continue; g.beginPath(); for (let k = 0; k < 7; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(x + Math.cos(a) * h, y + Math.sin(a) * h); } g.stroke(); }
    const ring = (q, wd, css, from = 0, to = 7) => { g.strokeStyle = css; g.lineWidth = wd * u; g.beginPath(); g.arc(mid, mid, q * R, from, to); g.stroke(); };
    ring(0.8, 60, '#10162e'); ring(0.782, 3, '#5fb8e8'); ring(0.905, 3, '#5fb8e8'); ring(0.4, 3, 'rgba(110,190,240,0.6)');
    for (let i = 0; i < 4; i++) ring(0.4, 11, '#7fd6ff', i * Math.PI / 2 - 0.16, i * Math.PI / 2 + 0.16);
    for (let i = 0; i < 144; i++) { const a = (i / 144) * Math.PI * 2; const long = i % 12 === 0; g.strokeStyle = long ? '#9fe6ff' : 'rgba(120,180,235,0.55)'; g.lineWidth = (long ? 6 : 3) * u; g.beginPath(); g.moveTo(mid + Math.cos(a) * R * (long ? 0.862 : 0.882), mid + Math.sin(a) * R * (long ? 0.862 : 0.882)); g.lineTo(mid + Math.cos(a) * R * 0.898, mid + Math.sin(a) * R * 0.898); g.stroke(); }
    suitMarks(g, size, R * 0.832, R * 0.04, () => { g.fillStyle = '#a8ecff'; g.fill(); });
  });
}

const HOLO_FRAG = `
  uniform float t; uniform vec3 cA, cB; varying vec2 vUv; varying float vKind;
  float seg(float a, float n, float fill){ return smoothstep(0.0, 0.02, fill - abs(fract(a * n) - 0.5) * 1.0); }
  void main(){ float a = vUv.x; float y = vUv.y; float k = 0.0; vec3 c = cA;
    if (vKind < 0.5) { // flat ring floating just outside the table edge
      k = seg(a + t * 0.008, 6.0, 0.43) * (smoothstep(0.03, 0.06, y) * smoothstep(0.15, 0.11, y)) * 0.85;
      k += step(0.78, fract(a * 240.0 - t * 0.35)) * smoothstep(0.3, 0.33, y) * smoothstep(0.52, 0.49, y) * (0.16 + 0.5 * seg(a - t * 0.02, 3.0, 0.3));
      k += seg(a - t * 0.03, 2.0, 0.1) * smoothstep(0.66, 0.7, y) * smoothstep(0.8, 0.76, y); c = mix(cA, cB, smoothstep(0.55, 0.66, y));
    } else { // low curtain rising from the edge
      k = pow(1.0 - y, 2.0) * (0.36 + 0.16 * sin(a * 400.0)) + smoothstep(0.03, 0.0, abs(y - fract(t * 0.13))) * 0.22 * (1.0 - y); }
    gl_FragColor = vec4(c * 1.3, k * 0.72); ${OUTPUT_CHUNKS} }`;

function ringStrip(b, r0, r1, y0, y1, kind) {
  const n = 128; const pos = []; const uv = []; const idx = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; for (const [r, y, v] of [[r0, y0, 0], [r1, y1, 1]]) { pos.push(Math.cos(a) * r, y, Math.sin(a) * r); uv.push(i / n, v); } }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  b.add(g, { color: new THREE.Color(kind, 0, 0) });
}

function buildTable(glow, quality, env, time) {
  const seg = byQuality(quality, 64, 96, 128);
  const b = new Batch();
  b.add(lathe([[0, -0.42], [2.6, -0.42], [3.3, -0.36], [3.78, -0.24], [3.88, -0.17], [3.86, -0.13], [3.86, -0.09], [3.97, -0.075], [4.0, -0.04], [3.98, 0.01], [3.92, 0.032], [3.72, 0.032], [3.66, -0.005]], seg), { color: C.hull, paint: (p, _n, c) => { if (p.y < -0.12) tintTo(c, C.hullDark, 0.75); if (p.y < -0.38) c.multiplyScalar(0.5); } });
  b.add(lathe([[1.6, -1.1], [1.5, -1.0], [0.72, -0.86], [0.55, -0.7], [0.66, -0.54], [1.3, -0.42]], 40), { color: C.hullDark });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.add(roundBox(0.22, 0.12, 1.5, 0.05, 2), { at: [Math.sin(a) * 1.25, -0.99, Math.cos(a) * 1.25], rot: [0.12, a, 0], color: C.hull }); }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; b.add(roundBox(0.5, 0.05, 0.16, 0.02, 1), { at: [Math.sin(a) * 3.82, 0.03, Math.cos(a) * 3.82], rot: [0, a, 0], color: i % 3 ? C.hullDark : C.amber }); }
  glow.add(new THREE.CylinderGeometry(3.885, 3.885, 0.05, seg, 1, true), { at: [0, -0.112, 0], color: C.cyan, intensity: 1.5 });
  glow.add(new THREE.CylinderGeometry(0.585, 0.585, 0.07, 32, 1, true), { at: [0, -0.7, 0], color: C.amber, intensity: 1.5 });
  const body = b.mesh(paintMaterial({ rough: 0.38, metal: 0.25, env, envIntensity: 0.9 }), { cast: true, receive: true });
  const size = byQuality(quality, 1024, 1536, 2048);
  const top = new THREE.Mesh(new THREE.CircleGeometry(3.68, 96).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tableTexture(size), roughness: 0.82, envMap: env, envMapIntensity: 0.2 }));
  top.receiveShadow = true;
  const h = new Batch({ uv: true }); ringStrip(h, 4.1, 4.72, -0.06, -0.06, 0); ringStrip(h, 4.02, 4.1, -0.14, 0.2, 1);
  const holo = h.mesh(new THREE.ShaderMaterial({
    uniforms: { t: time, cA: { value: new THREE.Color(C.cyan) }, cB: { value: new THREE.Color(C.amber) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 color; varying vec2 vUv; varying float vKind; void main(){ vUv = uv; vKind = color.r; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: HOLO_FRAG,
  }));
  holo.renderOrder = 2;
  return [body, top, holo];
}

const hullPaint = (p, n, c) => { tintTo(c, 0x3b4470, smooth(0.1, -0.9, n.y) * 0.75); };

/** Round deck, its machinery below, railings and the two side piers. */
function buildDeck(b, glow, glassParts) {
  const R = 7.6;
  b.add(lathe([[0, -3.6], [0.9, -3.5], [1.4, -2.9], [2.0, -2.7], [2.4, -2.1], [4.2, -1.95], [5.6, -1.75], [7.2, -1.55], [7.72, -1.42], [7.8, -1.26], [7.74, -1.13], [7.58, DECK]], 72), { color: C.hull, paint: paints(hullPaint, (p, _n, c) => { const a = Math.atan2(p.z, p.x); if (p.y < -1.6) c.multiplyScalar(Math.abs(Math.sin(a * 12)) < 0.2 ? 0.6 : 0.9); }) });
  glow.add(new THREE.TorusGeometry(7.79, 0.035, 6, 120).rotateX(Math.PI / 2), { at: [0, -1.27, 0], color: C.cyan, intensity: 1.3 });
  glow.add(new THREE.TorusGeometry(5.13, 0.022, 4, 100).rotateX(Math.PI / 2), { at: [0, DECK + 0.012, 0], color: C.cyan, intensity: 0.9 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + 0.13; glow.add(new THREE.CapsuleGeometry(0.075, 0.26, 3, 8).rotateX(Math.PI / 2), { at: [Math.cos(a) * 6.98, DECK - 0.03, Math.sin(a) * 6.98], rot: [0, -a + Math.PI / 2, 0], color: i % 2 ? C.amber : C.cyan, intensity: 1.2 }); }
  // railing: short posts, light rail and glass, open at the piers
  const open = (a) => Math.abs(Math.sin(a)) < 0.24;
  const posts = 28;
  for (let i = 0; i < posts; i++) {
    const a = ((i + 0.5) / posts) * Math.PI * 2; const next = ((i + 1.5) / posts) * Math.PI * 2;
    if (!open(a)) {
      b.add(roundBox(0.1, 0.56, 0.16, 0.04, 1), { at: [Math.cos(a) * 7.42, DECK + 0.28, Math.sin(a) * 7.42], rot: [0, -a, 0], color: C.hull });
    }
    if (open(a) || open(next)) continue;
    const arc = (r, y) => [0, 0.5, 1].map((k) => { const q = a + (next - a) * k; return [Math.cos(q) * r, y, Math.sin(q) * r]; });
    b.add(tube(arc(7.42, DECK + 0.6), 0.055, { seg: 4, radial: 6, caps: false }), { color: C.hull });
    glow.add(tube(arc(7.36, DECK + 0.585), 0.018, { seg: 4, radial: 4, caps: false }), { color: C.cyan, intensity: 1.1 });
    const pane = new THREE.BufferGeometry(); const [p0, , p1] = arc(7.42, 0);
    pane.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], DECK + 0.06, p0[2], p1[0], DECK + 0.06, p1[2], p0[0], DECK + 0.55, p0[2], p1[0], DECK + 0.55, p1[2]], 3)); pane.setIndex([0, 1, 2, 1, 3, 2]);
    glassParts.add(pane, { color: 0x8fd8ff });
  }
}

function addDish(b, glow, parent, s = 1) {
  b.add(new THREE.CylinderGeometry(0.16 * s, 0.24 * s, 0.7 * s, 12), { parent, at: [0, 0.35 * s, 0], color: C.hullDark });
  b.add(new THREE.SphereGeometry(0.2 * s, 14, 10), { parent, at: [0, 0.74 * s, 0], color: C.hull });
  const dish = lathe([[0, 0], [0.3, 0.03], [0.62, 0.15], [0.9, 0.36], [0.93, 0.34], [0.64, 0.1], [0.3, -0.04], [0, -0.08]].map(([r, y]) => [r * s, y * s]), 26);
  const at = [0, 0.82 * s, 0]; const rot = [-0.75, 0.4, 0];
  b.add(dish, { parent, at, rot, color: C.hull });
  b.add(new THREE.CylinderGeometry(0.02 * s, 0.02 * s, 0.6 * s, 6).translate(0, 0.3 * s, 0), { parent, at, rot, color: C.hullDark });
  glow.add(new THREE.SphereGeometry(0.055 * s, 10, 8).translate(0, 0.62 * s, 0), { parent, at, rot, color: C.amber, intensity: 1.8 });
}

function addConsole(b, glow, parent) {
  b.add(extrude([[-0.38, 0], [0.38, 0], [0.38, 0.62], [0.1, 1.02], [-0.16, 1.02], [-0.38, 0.4]], 1.3, { bevel: 0.05 }).rotateY(-Math.PI / 2), { parent, color: C.hull, paint: hullPaint });
  glow.add(new THREE.PlaneGeometry(1.1, 0.36), { parent, at: [0, 0.855, 0.3], rot: [-0.96, 0, 0], color: 0x1c7fa8, intensity: 0.8 });
  for (let i = 0; i < 5; i++) glow.add(new THREE.PlaneGeometry(0.1, 0.06 + 0.22 * noise3(i * 3.3 + 5, 1, 1)), { parent, at: [-0.4 + i * 0.15, 0.862, 0.306], rot: [-0.96, 0, 0], color: i % 3 ? C.cyan : C.amber, intensity: 1.2 });
  glow.add(new THREE.CircleGeometry(0.1, 20), { parent, at: [0.4, 0.862, 0.306], rot: [-0.96, 0, 0], color: C.magenta, intensity: 1.0 });
  glow.add(new THREE.BoxGeometry(1.1, 0.035, 0.02), { parent, at: [0, 0.24, 0.44], color: C.cyan, intensity: 1.2 });
}

/** Sprout under a glass bell: the one living thing out here. */
function addTerrarium(b, glow, glassParts, parent) {
  b.add(lathe([[0, 0], [0.52, 0], [0.56, 0.08], [0.5, 0.42], [0.56, 0.5], [0.56, 0.58], [0, 0.58]], 28), { parent, color: C.hull, paint: hullPaint });
  glow.add(new THREE.TorusGeometry(0.565, 0.02, 6, 32).rotateX(Math.PI / 2), { parent, at: [0, 0.54, 0], color: 0x9dff8a, intensity: 1.2 });
  b.add(blob([0.46, 0.16, 0.46], { detail: 2, amp: 0.3 }), { parent, at: [0, 0.6, 0], color: 0x4f3a44, flat: true });
  for (let i = 0; i < 7; i++) { const a = i * 2.4; const h = 0.3 + 0.5 * noise3(i * 1.9 + 3, 2, 2); b.add(tube([[0, 0, 0], [Math.sin(a) * 0.05, h * 0.5, Math.cos(a) * 0.05], [Math.sin(a) * 0.17, h, Math.cos(a) * 0.17]], [0.025, 0.012], { seg: 5, radial: 5 }), { parent, at: [0, 0.68, 0], color: 0x3fae5a }); b.add(blob([0.13, 0.08, 0.13], { detail: 1, amp: 0.2, seed: i }), { parent, at: [Math.sin(a) * 0.17, 0.68 + h, Math.cos(a) * 0.17], color: i % 3 ? 0x7be06a : C.magenta }); }
  glassParts.add(new THREE.SphereGeometry(0.52, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), { parent, at: [0, 0.58, 0], scale: [1, 1.95, 1], color: 0xbfeaff });
}

/** Wide pier with a docking ring at the end and a truss below. */
function addPier(b, glow, s) {
  const parent = matrix({ rot: [0, s > 0 ? 0 : Math.PI, 0] });
  b.add(roundBox(5.2, 0.34, 2.9, 0.1, 2), { parent, at: [9.9, DECK - 0.2, 0], color: C.hullDark, paint: (p, n, c) => { if (n.y > 0.7) c.set(C.deckLight).multiplyScalar(0.8); } });
  for (const z of [-1.3, 1.3]) { b.add(roundBox(5.2, 0.24, 0.22, 0.06, 2), { parent, at: [9.9, DECK + 0.06, z], color: C.hull }); glow.add(new THREE.BoxGeometry(4.6, 0.03, 0.04), { parent, at: [9.9, DECK + 0.19, z], color: C.amber, intensity: 1.2 }); }
  for (let i = 0; i < 4; i++) glow.add(new THREE.PlaneGeometry(0.34, 0.1).rotateX(-Math.PI / 2), { parent, at: [8.4 + i * 1.0, DECK - 0.022, 0], rot: [0, Math.PI / 2, 0], color: C.cyan, intensity: 0.9 });
  for (let i = 0; i < 5; i++) b.add(tube([[7.8 + i, DECK - 0.35, 1.1 * (i % 2 ? 1 : -1)], [8.8 + i, DECK - 1.5, 0]], 0.07, { seg: 2, radial: 6 }), { parent, color: C.hull });
  b.add(tube([[7.0, DECK - 1.5, 0], [13.2, DECK - 1.5, 0]], 0.12, { seg: 2, radial: 8 }), { parent, color: C.hull });
  b.add(new THREE.TorusGeometry(1.75, 0.3, 14, 44).rotateY(Math.PI / 2), { parent, at: [13, DECK + 0.1, 0], color: C.hull, paint: (p, n, c) => { const a = Math.atan2(p.y - DECK, p.z); if (Math.abs(Math.sin(a * 4)) < 0.24) c.set(C.amber); } });
  glow.add(new THREE.TorusGeometry(1.44, 0.035, 6, 48).rotateY(Math.PI / 2), { parent, at: [13, DECK + 0.1, 0], color: C.cyan, intensity: 1.5 });
}

/** The rest of the station, hanging out beyond the deck: a long spine, habitat drum and solar wings. */
function buildOutpost() {
  const b = new Batch(); const glow = new Batch();
  b.add(new THREE.CylinderGeometry(0.7, 0.7, 26, 14).rotateX(Math.PI / 2), { color: C.hullDark });
  for (const z of [-9, -4.5, 0, 4.5, 9]) b.add(new THREE.CylinderGeometry(1.05, 1.05, 1.0, 16).rotateX(Math.PI / 2), { at: [0, 0, z], color: C.hull });
  b.add(lathe([[0, -3.4], [1.9, -3.2], [2.7, -2.5], [2.9, 0], [2.7, 2.5], [1.9, 3.2], [0, 3.4]], 24), { at: [0, 2.6, 0], color: C.hull, paint: hullPaint });
  for (let r = 0; r < 4; r++) for (let i = 0; i < 16; i++) { if (noise3(i * 1.7 + 4, r * 2.9 + 4, 1) < 0.42) continue; const a = (i / 16) * Math.PI * 2; glow.add(new THREE.PlaneGeometry(0.42, 0.34), { at: [Math.sin(a) * 2.93, 1.1 + r * 0.95, Math.cos(a) * 2.93], rot: [0, a, 0], color: i % 5 ? 0xffd08a : C.cyan, intensity: 1.4 }); }
  for (const s of [-1, 1]) for (const z of [-8.5, 8.5]) {
    b.add(tube([[0, 0, z], [s * 3.4, 0, z]], 0.14, { seg: 2, radial: 6 }), { color: C.hull });
    for (let i = 0; i < 4; i++) b.add(new THREE.BoxGeometry(2.1, 0.07, 3.6), { at: [s * (4.6 + i * 2.25), 0, z], rot: [0, 0, s * 0.12], color: 0x2a3f9a, paint: (p, n, c) => { if (Math.abs(n.y) < 0.5) c.set(C.hull); } });
  }
  glow.add(new THREE.TorusGeometry(2.96, 0.05, 5, 48).rotateX(Math.PI / 2), { at: [0, 5.1, 0], color: C.cyan, intensity: 1.4 });
  return { b, glow };
}

function build({ quality = 'high' } = {}) {
  const group = new THREE.Group();
  const time = { value: 0 };
  const low = quality === 'low'; const high = quality === 'high';
  const rnd = makeRng(44);
  const env = reflectionMap([[0, '#0c1230'], [0.4, '#28306a'], [0.52, '#5a3a72'], [0.7, '#c26a55'], [1, '#6a2f3c']], [[0.33, 0.28, 0.2, '#ffffff'], [0.72, 0.2, 0.12, '#7fc4ff']]);

  const sky = { sun: { value: SUN }, pDir: { value: PLANET.dir }, tilt: { value: PLANET.tilt }, pDist: { value: PLANET.dist }, pRad: { value: PLANET.radius }, t: time };
  group.add(skyDome(SKY_FRAG, sky, low ? 3 : 5));
  group.add(starField(byQuality(quality, 900, 2200, 3600), time, 2, 150, [0.12, 0.85]));
  if (!low) group.add(starField(byQuality(quality, 0, 60, 110), time, 9, 90, [0.02, 0.05]));

  const paint = paintMaterial({ rough: 0.45, metal: 0.2, env, envIntensity: 0.85 });
  const lit = glowMaterial({ side: THREE.DoubleSide });
  const hull = new Batch(); const glow = new Batch(); const glass = new Batch();
  buildDeck(hull, glow, glass);
  addPier(hull, glow, 1); addPier(hull, glow, -1);
  const on = (r, a, ry) => matrix({ at: [Math.sin(a) * r, DECK, -Math.cos(a) * r], rot: [0, ry ?? -a, 0] });
  // Small pods bolted to the rim carry the props, so nothing crowds the seats.
  for (const a of [-0.62, 0.66, 2.45, -2.5]) {
    hull.add(lathe([[0, -0.9], [0.5, -0.8], [1.15, -0.3], [1.3, -0.12], [1.28, 0], [0, 0]], 28), { parent: on(8.55, a), color: C.hull, paint: hullPaint });
    glow.add(new THREE.TorusGeometry(1.31, 0.025, 5, 40).rotateX(Math.PI / 2), { parent: on(8.55, a), at: [0, -0.1, 0], color: C.amber, intensity: 1.2 });
  }
  addDish(hull, glow, on(8.65, 0.66), 1.15);
  addTerrarium(hull, glow, glass, on(8.55, -0.62));
  addConsole(hull, glow, on(8.6, 2.45)); addTerrarium(hull, glow, glass, on(8.55, -2.5));
  // crates and canisters by the piers
  [[7.95, -2.15, 0.55, 0.3, C.amber], [8.45, -2.1, 0.42, -0.2, C.hull], [-7.95, -2.2, 0.5, 0.5, C.hullDark], [-8.35, 2.2, 0.6, -0.35, C.amber]].forEach(([x, z, s, ry, color]) => {
    hull.add(lathe([[0, -0.5], [0.7, -0.4], [0.85, -0.1], [0.85, 0], [0, 0]], 20), { at: [x, DECK, z], color: C.hull, paint: hullPaint });
    hull.add(roundBox(s, s, s, 0.07, 2), { at: [x, DECK + s / 2, z], rot: [0, ry, 0], color }); hull.add(roundBox(s * 1.04, s * 0.14, s * 1.04, 0.03, 1), { at: [x, DECK + s / 2, z], rot: [0, ry, 0], color: C.trim });
  });
  const deckTop = new THREE.Mesh(new THREE.CircleGeometry(7.6, 96).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: deckTexture(byQuality(quality, 1024, 1536, 2048)), roughness: 0.62, metalness: 0.2, envMap: env, envMapIntensity: 0.6 }));
  deckTop.position.y = DECK + 0.004; deckTop.receiveShadow = true;
  group.add(deckTop, ...buildTable(glow, quality, env, time), hull.mesh(paint, { cast: true, receive: true }));
  group.add(glow.mesh(lit));
  const glassMesh = glass.mesh(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 color; varying vec3 vC; varying vec3 vN; varying vec3 vV; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec3 vC; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); gl_FragColor = vec4(vC, 0.07 + f * 0.4); ${OUTPUT_CHUNKS} }`,
  }));
  glassMesh.renderOrder = 3;
  group.add(glassMesh);

  const shade = new SoftPatches(); shade.add(0, DECK + 0.02, 0, 5.3, 5.3, 0.7); group.add(shade.mesh(0x05060f));

  // --- things drifting outside
  const outpost = new THREE.Group(); const o = buildOutpost();
  outpost.add(o.b.mesh(paint), o.glow.mesh(lit)); outpost.position.set(25, -12.5, -38); outpost.rotation.set(0.25, 0.6, 0.18); outpost.scale.setScalar(0.62); group.add(outpost);
  const rockMat = paintMaterial({ rough: 0.95 });
  const rockGeo = (seed) => { const b = new Batch(); b.add(blob([1, 0.8, 0.9], { detail: 2, amp: 0.55, freq: 1.5, seed }), { flat: true, facet: true, color: 0x8d7f98, paint: mottle(0.35, 2.4, seed) }); return b.geometry(); };
  const rocks = [];
  const nRocks = byQuality(quality, 10, 22, 34);
  [1, 2].forEach((seed) => {
    const list = Array.from({ length: nRocks / 2 | 0 }, () => { const a = rnd() * Math.PI * 2; const d = rnd.range(24, 60); return { at: [Math.cos(a) * d, rnd.range(-20, 16), Math.sin(a) * d], rot: [rnd() * 6, rnd() * 6, 0], scale: rnd.range(0.25, 1.5) * (d / 40), spin: rnd.range(-0.25, 0.25) }; });
    // a few deliberate ones for the default view
    if (seed === 1) { Object.assign(list[0], { at: [-4.9, -6.4, -22], scale: 0.75 }); Object.assign(list[1], { at: [-6.5, -5.4, -21], scale: 0.3 }); }
    const mesh = instances(rockGeo(seed), rockMat, list); mesh.frustumCulled = false; rocks.push({ mesh, list }); group.add(mesh);
  });
  const satellite = new THREE.Group(); const sat = new Batch(); const satGlow = new Batch();
  sat.add(roundBox(0.9, 0.9, 1.3, 0.12, 2), { color: C.hull }); for (const s of [-1, 1]) { sat.add(new THREE.BoxGeometry(2.4, 0.05, 1.0), { at: [s * 1.95, 0, 0], color: 0x2d49b8 }); sat.add(new THREE.BoxGeometry(2.4, 0.07, 0.06), { at: [s * 1.95, 0, 0], color: C.hull }); }
  addDish(sat, satGlow, matrix({ at: [0, 0.35, 0.2] }), 0.8); satellite.add(sat.mesh(paint), satGlow.mesh(lit)); group.add(satellite);
  if (!low) group.add(particles({ // slow glitter of ice and dust around the deck
    count: high ? 150 : 80, seed: 12, time, size: [0.03, 0.08], color: [0xbfe6ff, 0xffd9b0, 0xffffff], opacity: 0.8, twinkle: 0.9, maxPx: 9,
    place: (r) => { const a = r() * 6.3; const d = r.range(8.5, 22); return [Math.cos(a) * d, r.range(-7, 8), Math.sin(a) * d]; },
    motion: 'float sa = t * 0.012 * (0.5 + seed); p.xz = mat2(cos(sa), sin(sa), -sin(sa), cos(sa)) * p.xz; p.y += sin(t * 0.2 + seed * 30.0) * 0.5;',
  }));

  // --- light: hard white key, warm bounce from the planet below, cool rim
  const key = keyLight(0xfff2e0, 2.75, [-6, 13, 2.6], quality, { size: 9 });
  const bounce = new THREE.DirectionalLight(0xff7a50, 1.35); bounce.position.set(-4, -3.5, -9);
  const rim = new THREE.DirectionalLight(0x6aa8ff, 0.85); rim.position.set(9, 4, -5);
  group.add(key, key.target, bounce, bounce.target, rim, rim.target, new THREE.HemisphereLight(0xa9b8f0, 0x7a4456, 1.1));

  const dummy = new THREE.Object3D(); let sinceRocks = 1;
  return {
    group,
    background: new THREE.Color(0x03040c),
    fog: null,
    environment: env,
    exposure: 1.0,
    bloom: { strength: 0.34, radius: 0.55, threshold: 0.95 },
    palette: { accent: 0x5ce1ff, glow: 0x7be8ff, felt: 0x1d264c },
    update(dt, t) {
      time.value = t;
      const a = 2.6 + t * 0.03;
      satellite.position.set(Math.cos(a) * 27, 1.5 + Math.sin(t * 0.09) * 2, Math.sin(a) * 27); satellite.rotation.set(0.4, t * 0.12, 0.3);
      outpost.rotation.y = 0.6 + Math.sin(t * 0.03) * 0.08;
      sinceRocks += dt;
      if (sinceRocks > 0.03) {
        sinceRocks = 0;
        for (const { mesh, list } of rocks) {
          list.forEach((r, i) => { dummy.position.set(r.at[0], r.at[1] + Math.sin(t * 0.12 + i) * 0.5, r.at[2]); dummy.rotation.set(r.rot[0] + t * r.spin, r.rot[1] + t * r.spin * 0.7, 0); dummy.scale.setScalar(r.scale); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
    dispose() { disposeTree(group, [env]); },
  };
}

export const station = { id: 'station', name: 'Deep space station', blurb: 'An open deck above a ringed giant and its slow debris.', build };

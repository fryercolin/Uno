import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------------------------------------------------------------- randomness

export function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (a, b) => a + (b - a) * next();
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

const hash3 = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const fade = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

/** Value noise in 0..1. */
export function noise3(x, y = 0, z = 0) {
  const xi = Math.floor(x); const yi = Math.floor(y); const zi = Math.floor(z);
  const u = fade(x - xi); const v = fade(y - yi); const w = fade(z - zi);
  const row = (j, k) => mix(hash3(xi, yi + j, zi + k), hash3(xi + 1, yi + j, zi + k), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

export function fbm3(x, y, z, octaves = 4) {
  let sum = 0; let amp = 0.5; let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x, y, z);
    total += amp;
    amp *= 0.5; x *= 2.03; y *= 2.03; z *= 2.03;
  }
  return sum / total;
}

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (a, b, x) => fade(clamp01((x - a) / (b - a)));

// ----------------------------------------------------------------- geometry

/** Icosphere pushed around by noise; `scale` is a radius or [x, y, z]. */
export function blob(scale, { detail = 1, amp = 0.18, freq = 1.4, seed = 0 } = {}) {
  const [sx, sy, sz] = Array.isArray(scale) ? scale : [scale, scale, scale];
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i); const y = p.getY(i); const z = p.getZ(i);
    const q = (n) => Math.round(n * 1e4) / 1e4;
    const k = 1 + (noise3(q(x) * freq + seed * 7.1 + 50, q(y) * freq + 50, q(z) * freq + 50) - 0.5) * 2 * amp;
    p.setXYZ(i, x * k * sx, y * k * sy, z * k * sz);
  }
  return geo;
}

export const roundBox = (w, h, d, r = 0.08, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2));

/** Solid of revolution from [radius, y] pairs, bottom to top. */
export const lathe = (pairs, seg = 32) => new THREE.LatheGeometry(pairs.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), seg);

/** Tube along points with a radius that varies along its length (number, [start, end] or fn(u)). */
export function tube(points, radius, { seg = 16, radial = 8, closed = false, caps = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  const r = typeof radius === 'function' ? radius : Array.isArray(radius) ? (u) => mix(radius[0], radius[1], u) : () => radius;
  const frames = curve.computeFrenetFrames(seg, closed);
  const pos = []; const idx = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const c = curve.getPointAt(u);
    const k = Math.max(r(u), 1e-4);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const n = frames.normals[i]; const b = frames.binormals[i];
      pos.push(
        c.x + k * (Math.cos(a) * n.x + Math.sin(a) * b.x),
        c.y + k * (Math.cos(a) * n.y + Math.sin(a) * b.y),
        c.z + k * (Math.cos(a) * n.z + Math.sin(a) * b.z),
      );
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j; const b = i * radial + ((j + 1) % radial);
      idx.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  if (caps && !closed) {
    for (const end of [0, 1]) {
      const c = curve.getPointAt(end);
      const at = pos.length / 3;
      pos.push(c.x, c.y, c.z);
      const base = end * seg * radial;
      for (let j = 0; j < radial; j++) {
        const a = base + j; const b = base + ((j + 1) % radial);
        if (end) idx.push(a, b, at); else idx.push(b, a, at);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Extrudes an outline ([x, y] pairs or a THREE.Shape) along z, centred on z=0. */
export function extrude(outline, depth, { bevel = 0, bevelSeg = 2, curve = 12 } = {}) {
  const shape = Array.isArray(outline) ? new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))) : outline;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: bevelSeg, curveSegments: curve,
  });
  return geo.translate(0, 0, -depth / 2);
}

const tmpColor = new THREE.Color();
const tmpMatrix = new THREE.Matrix4();
const v = new THREE.Vector3();
const n = new THREE.Vector3();

export function matrix({ at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
  const s = Array.isArray(scale) ? scale : [scale, scale, scale];
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...s),
  );
}

/**
 * Collects painted parts and merges them into one vertex-coloured mesh, so a whole set of props costs one draw call.
 * `paint(p, n, c)` may adjust the colour of each vertex; `facet` then evens it out per triangle for a crisp low-poly look;
 * `intensity` above 1 makes HDR colours for the glow material.
 */
export class Batch {
  constructor({ flat = false, sway = false, uv = false } = {}) {
    Object.assign(this, { flat, sway, uv, pos: [], nor: [], col: [], idx: [], swy: [], uvs: [] });
  }

  add(source, { color = 0xffffff, intensity = 1, paint, flat = this.flat, facet = false, sway, parent, keep = false, ...place } = {}) {
    let geo = source;
    if (flat && geo.index) geo = geo.toNonIndexed();
    if (flat || !geo.attributes.normal) geo.computeVertexNormals();
    const m = matrix(place);
    if (parent) m.premultiply(parent);
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const mirrored = m.determinant() < 0;
    const p = geo.attributes.position; const q = geo.attributes.normal; const uv = geo.attributes.uv;
    const start = this.pos.length / 3;
    const base = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      n.fromBufferAttribute(q, i).applyMatrix3(nm).normalize();
      tmpColor.copy(base);
      const local = paint?.length > 3 ? v.clone() : null;
      v.applyMatrix4(m);
      if (paint) paint(v, n, tmpColor, local);
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(tmpColor.r * intensity, tmpColor.g * intensity, tmpColor.b * intensity);
      if (this.sway) this.swy.push(typeof sway === 'function' ? sway(v) : sway ?? 0);
      if (this.uv) this.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    if (flat && facet) {
      for (let i = start * 3; i < this.col.length; i += 9) {
        for (let k = 0; k < 3; k++) {
          const mean = (this.col[i + k] + this.col[i + 3 + k] + this.col[i + 6 + k]) / 3;
          this.col[i + k] = this.col[i + 3 + k] = this.col[i + 6 + k] = mean;
        }
      }
    }
    const count = geo.index ? geo.index.count : p.count;
    const at = (i) => start + (geo.index ? geo.index.getX(i) : i);
    for (let i = 0; i < count; i += 3) {
      if (mirrored) this.idx.push(at(i), at(i + 2), at(i + 1));
      else this.idx.push(at(i), at(i + 1), at(i + 2));
    }
    if (geo !== source) geo.dispose();
    if (!keep) source.dispose();
    return this;
  }

  get empty() { return !this.idx.length; }

  geometry() {
    const g = new THREE.BufferGeometry();
    const f = (name, data, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('color', this.col, 3);
    if (this.sway) f('sway', this.swy, 1);
    if (this.uv) f('uv', this.uvs, 2);
    g.setIndex(this.idx);
    return g;
  }

  mesh(material, { cast = false, receive = false } = {}) {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

/** Many soft discs in one draw call: contact shadows on the floor, or (additive) pools of lamplight on a wall. */
export class SoftPatches {
  constructor() { this.batch = new Batch({ uv: true }); }

  add(x, y, z, rx, rz = rx, strength = 0.5, turn = 0) {
    this.batch.add(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), { at: [x, y, z], rot: [0, turn, 0], scale: [rx, 1, rz], color: new THREE.Color(strength, strength, strength) });
    return this;
  }

  /** An upright disc on a surface placed by `parent`, facing its +z. */
  wall(parent, x, y, rx, ry, strength = 0.5) {
    this.batch.add(new THREE.PlaneGeometry(2, 2), { parent, at: [x, y, 0.13], scale: [rx, ry, 1], color: new THREE.Color(strength, strength, strength) });
    return this;
  }

  mesh(tint = 0x000000, additive = false) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(tint) } },
      vertexShader: 'attribute vec3 color; varying vec2 vUv; varying float vA; void main(){ vUv = uv * 2.0 - 1.0; vA = color.r; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 tint; varying vec2 vUv; varying float vA;
        void main(){ float d = clamp(1.0 - length(vUv), 0.0, 1.0); gl_FragColor = vec4(tint, vA * d * d * (3.0 - 2.0 * d));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const mesh = this.batch.mesh(mat);
    mesh.renderOrder = 1;
    return mesh;
  }
}

// ----------------------------------------------------------------- painting

const c2 = new THREE.Color();
/** paint(): darken towards `lo`, lighten towards `hi` between two heights. */
export const byHeight = (y0, y1, bottom, top, power = 1) => {
  const a = new THREE.Color(bottom); const b = new THREE.Color(top);
  return (p, _n, c) => c.copy(a).lerp(b, clamp01((p.y - y0) / (y1 - y0)) ** power);
};
/** paint(): small per-vertex value variation so big shapes never look like flat plastic. */
export const mottle = (amount = 0.12, freq = 1.3, seed = 0) => (p, _n, c) => {
  c.multiplyScalar(1 + (fbm3(p.x * freq + 40 + seed, p.y * freq + 40, p.z * freq + 40, 3) - 0.5) * 2 * amount);
};
export const tintTo = (c, hex, t) => c.lerp(c2.set(hex), clamp01(t));
export const paints = (...fns) => (p, nn, c, l) => fns.forEach((f) => f(p, nn, c, l));

// ----------------------------------------------------------------- textures

export function canvasTexture(w, h, draw, { srgb = true, repeat = null, aniso = 8, mips = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(...repeat); }
  tex.anisotropy = aniso;
  tex.generateMipmaps = mips;
  if (!mips) tex.minFilter = THREE.LinearFilter;
  return tex;
}

/** Tiny equirectangular reflection map: vertical gradient stops plus soft light patches [u, v, radius, css]. */
export function reflectionMap(stops, lights = []) {
  const tex = canvasTexture(256, 128, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    stops.forEach(([at, css]) => grad.addColorStop(at, css));
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (const [u, vv, r, css] of lights) {
      const x = u * w; const y = vv * h; const rr = r * h;
      const rad = g.createRadialGradient(x, y, 0, x, y, rr);
      rad.addColorStop(0, css); rad.addColorStop(0.45, css); rad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rad;
      g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
  }, { mips: false, aniso: 1 });
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

// ---------------------------------------------------------------- materials

export function paintMaterial({ rough = 0.85, metal = 0, env = null, envIntensity = 1, flat = false, ...rest } = {}) {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, envMap: env, envMapIntensity: envIntensity, flatShading: flat, ...rest });
}

/** Unlit vertex colours; values above 1 feed the bloom. */
export const glowMaterial = (opts = {}) => new THREE.MeshBasicMaterial({ vertexColors: true, ...opts });

/** Makes geometry with a `sway` attribute lean and flutter in the wind. */
export function addWind(material, time, { lean = [0.12, 0, 0.05], speed = 1.6, scale = 0.35 } = {}) {
  material.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sway;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wPos = (modelMatrix * vec4(position, 1.0)).xyz;
        #ifdef USE_INSTANCING
          wPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        #endif
        float gust = sin(uTime * ${speed.toFixed(2)} + wPos.x * ${scale.toFixed(2)} + wPos.z * ${(scale * 0.7).toFixed(2)}) * 0.6 + sin(uTime * ${(speed * 2.7).toFixed(2)} + wPos.x * 1.7 + wPos.y * 1.3) * 0.25;
        transformed += vec3(${lean.map((x) => x.toFixed(3)).join(',')}) * sway * gust;`);
  };
  material.customProgramCacheKey = () => `wind${lean}${speed}${scale}`;
  return material;
}

export const OUTPUT_CHUNKS = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

export const GLSL_NOISE = `
  float h31(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < OCTAVES; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

/** Backdrop that always surrounds the camera and sits behind everything, whatever the camera's far plane is. */
export function skyDome(fragmentShader, uniforms, octaves = 4) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.ShaderMaterial({
      uniforms,
      defines: { OCTAVES: octaves },
      vertexShader: `varying vec3 vDir;
        void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 10.0, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `varying vec3 vDir; ${GLSL_NOISE} ${fragmentShader}`,
      side: THREE.BackSide, depthWrite: false, depthTest: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** Soft round particles. attrs: position, size, seed; motion is a GLSL body that edits `p` using `t` and `seed`. */
export function particles({ count, place, size = [0.05, 0.1], color, motion = '', opacity = 1, additive = true, twinkle = 0, time, seed = 1, maxPx = 64 }) {
  const rnd = makeRng(seed);
  const pos = new Float32Array(count * 3); const sz = new Float32Array(count); const sd = new Float32Array(count); const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const p = place(rnd, i);
    pos.set(p, i * 3);
    sz[i] = rnd.range(...size);
    sd[i] = rnd();
    c.set(Array.isArray(color) ? rnd.pick(color) : color).toArray(col, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sz, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const view = { value: new THREE.Vector2(800, 600) };
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: time, view, opacity: { value: opacity } },
    vertexShader: `attribute float size; attribute float seed; attribute vec3 color; uniform float t; uniform vec2 view; varying vec3 vC; varying float vA;
      void main(){ vec3 p = position; vA = 1.0; ${motion}
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        float px = size * view.y * projectionMatrix[1][1] * 0.5 / max(0.1, -mv.z);
        vA *= min(1.0, px / 1.6) * (1.0 - ${twinkle.toFixed(2)} * (0.5 + 0.5 * sin(t * (1.0 + seed * 3.0) + seed * 40.0)));
        gl_PointSize = clamp(px, 1.6, ${maxPx.toFixed(1)}); vC = color; }`,
    fragmentShader: `uniform float opacity; varying vec3 vC; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.1, d); gl_FragColor = vec4(vC, a * vA * opacity); ${OUTPUT_CHUNKS} }`,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    if (target) view.value.set(target.width, target.height); else renderer.getDrawingBufferSize(view.value);
  };
  return pts;
}

/** InstancedMesh from a list of { at, rot, scale, color? }. */
export function instances(geo, mat, list, { cast = false, receive = false } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((it, i) => {
    mesh.setMatrixAt(i, matrix(it));
    if (it.color !== undefined) mesh.setColorAt(i, tmpColor.set(it.color));
  });
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.computeBoundingSphere();
  return mesh;
}

// ------------------------------------------------------------------ lights

/** The one shadow-casting sun/key for a theme, fitted to the play area. */
export function keyLight(color, intensity, from, quality, { size = 8.4, bias = 0.025, radius = 4 } = {}) {
  const light = new THREE.DirectionalLight(color, intensity);
  light.position.set(...from);
  light.castShadow = true;
  light.shadow.mapSize.setScalar({ low: 1024, medium: 1536, high: 2048 }[quality] ?? 2048);
  Object.assign(light.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 48 });
  light.shadow.normalBias = bias;
  light.shadow.bias = -0.0004;
  light.shadow.radius = radius;
  return light;
}

// ----------------------------------------------------------------- cleanup

const texturesOf = (material) => [
  ...Object.values(material),
  ...Object.values(material.uniforms ?? {}).map((u) => u?.value),
].filter((x) => x?.isTexture);

/** Frees every geometry, material and texture below `root`, plus anything in `extra`. */
export function disposeTree(root, extra = []) {
  const seen = new Set();
  const free = (x) => { if (x && !seen.has(x)) { seen.add(x); x.dispose(); } };
  root.traverse((o) => {
    free(o.geometry);
    for (const m of [].concat(o.material ?? [], o.customDepthMaterial ?? [])) {
      texturesOf(m).forEach(free);
      free(m);
    }
    if (o.isInstancedMesh || o.isLight) o.dispose?.();
  });
  extra.forEach(free);
  root.removeFromParent();
  root.clear();
}

export const byQuality = (quality, low, medium, high) => ({ low, medium, high }[quality] ?? high);

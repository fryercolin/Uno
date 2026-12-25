// Short-lived flourishes: themed particles, ripples on the table and symbol popups.
import {
  AdditiveBlending, CanvasTexture, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, OctahedronGeometry, Quaternion, RingGeometry, SRGBColorSpace, Sprite, SpriteMaterial, TetrahedronGeometry, Vector3,
} from 'three';
import { SUITS, SUIT_IDS } from '@shared/cards.js';
import { drawFlip, drawSkip, drawText } from './symbols.js';

const MAX_PARTICLES = 640;
const RIPPLES = 5;
const POPUPS = 6;

/** What flies through the air in each theme: paper petals, gilt sparks, light shards. */
const STYLES = {
  island: {
    geometry: () => new CircleGeometry(0.075, 6).scale(1, 0.72, 1), gravity: 4.2, drag: 1.9, flutter: 1, size: 1.15, glow: 1,
    palette: ['#ffffff', '#ffd166', '#ff8a5c', '#7fd6e8', '#ff9ecb'],
  },
  lounge: {
    geometry: () => new OctahedronGeometry(0.055).scale(0.6, 1.25, 0.6), gravity: 6, drag: 1.1, flutter: 0.25, size: 1, glow: 1.5,
    palette: ['#ffe2a0', '#e8bf6a', '#fff4dc', '#ffb35c'],
  },
  station: {
    geometry: () => new TetrahedronGeometry(0.06), gravity: 0.7, drag: 2.1, flutter: 0.1, size: 1, glow: 2.1,
    palette: ['#6fe9ff', '#b48cff', '#eafcff', '#59a0ff'],
  },
};

const matrix = new Matrix4();
const quaternion = new Quaternion();
const scale = new Vector3();
const axis = new Vector3();
const random = (a, b) => a + Math.random() * (b - a);

/** Draws a symbol once into a square texture for use on a sprite. */
export function symbolTexture(draw) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  const ctx = canvas.getContext('2d');
  ctx.translate(128, 128);
  draw(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.reduced = false;
    this.particles = [];
    this.material = new MeshBasicMaterial({ side: DoubleSide });
    this.ripples = Array.from({ length: RIPPLES }, () => {
      const mesh = new Mesh(RING, new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 3;
      scene.add(mesh);
      return { mesh, t: 1, duration: 1, size: 1 };
    });
    this.popups = Array.from({ length: POPUPS }, () => {
      const sprite = new Sprite(new SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
      sprite.visible = false;
      sprite.renderOrder = 20;
      scene.add(sprite);
      return { sprite, t: 1, duration: 1, size: 1 };
    });
    this.textures = new Map();
    this.setTheme('island');
  }

  /** @param {number} white brightest value that does not bloom, so symbols stay crisp */
  setTheme(themeId, white = 0.9) {
    this.style = STYLES[themeId];
    for (const { sprite } of this.popups) sprite.material.color.setScalar(white);
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.mesh?.dispose();
    this.mesh = new InstancedMesh(this.style.geometry(), this.material, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, new Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.scene.add(this.mesh);
    this.particles = [];
  }

  // ---------------------------------------------------------------- particles

  /**
   * @param {Vector3} position
   * @param {{ count?: number, speed?: number, lift?: number, spread?: number, colors?: string[], life?: number, size?: number,
   *   delay?: number }} options
   */
  burst(position, { count = 18, speed = 2.4, lift = 2.6, spread = 0.2, colors = this.style.palette, life = 0.9, size = 1, delay = 0 } = {}) {
    if (this.reduced) return;
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      const a = random(0, Math.PI * 2);
      const out = speed * Math.sqrt(Math.random());
      this.particles.push({
        position: new Vector3(position.x + random(-spread, spread), position.y + random(0, spread), position.z + random(-spread, spread)),
        velocity: new Vector3(Math.cos(a) * out, lift * random(0.5, 1.2), Math.sin(a) * out),
        color: new Color(colors[Math.floor(Math.random() * colors.length)]).multiplyScalar(this.style.glow),
        spin: random(-9, 9), angle: random(0, 6), axis: new Vector3(random(-1, 1), random(-1, 1), random(-1, 1)).normalize(),
        size: size * this.style.size * random(0.7, 1.35), life: life * random(0.7, 1.3), t: -delay, sway: random(0, 6),
      });
    }
  }

  /** Fountains beside the piles and a shower over the whole table, thickest around the winner. */
  celebrate(position) {
    const colors = [...this.style.palette, ...SUIT_IDS.map((id) => SUITS[id].color)];
    this.burst(position, { count: 90, speed: 3.6, lift: 7, colors, life: 1.9, size: 1.5 });
    if (this.reduced) return;
    for (const [i, x] of [-2.9, 2.9, -2.9, 2.9].entries()) {
      this.burst(axis.set(x, 0.1, 0), { count: 45, speed: 2.2, lift: 9, colors, life: 1.7, size: 1.5, delay: 0.1 + i * 0.22 });
    }
    for (let i = 0; i < 300; i++) {
      this.burst(axis.set(random(-4.5, 4.5), random(4, 6.5), random(-3.5, 3)), {
        count: 1, speed: 0.8, lift: 0.4, colors, life: 2.4, size: 1.6, delay: random(0, 1.6),
      });
    }
  }

  // ---------------------------------------------------------------- ripples and popups

  ripple(position, color, size = 1.6, duration = 0.5) {
    const ripple = this.ripples.find((r) => r.t >= 1) ?? this.ripples[0];
    Object.assign(ripple, { t: 0, duration, size });
    ripple.mesh.position.set(position.x, Math.max(0.05, position.y), position.z);
    ripple.mesh.material.color.set(color);
    ripple.mesh.visible = true;
  }

  /** A symbol that pops up over a player: 'skip', 'flip' or any short text. */
  popup(symbol, position, size = 1.3, tint = '#ffffff') {
    const key = `${symbol}${tint}`;
    if (!this.textures.has(key)) {
      const ink = { fill: '#ffffff', outline: tint === '#ffffff' ? '#1b1430' : tint, width: 26, drop: 6 };
      this.textures.set(key, symbolTexture((ctx) => {
        if (symbol === 'skip') drawSkip(ctx, 0, 0, 86, ink);
        else if (symbol === 'flip') drawFlip(ctx, 0, 0, 86, ink);
        else drawText(ctx, symbol, 0, 0, symbol.length > 2 ? 84 : 112, ink);
      }));
    }
    const popup = this.popups.find((p) => p.t >= 1) ?? this.popups[0];
    Object.assign(popup, { t: 0, duration: this.reduced ? 0.5 : 0.75, size, y: position.y });
    popup.sprite.material.map = this.textures.get(key);
    popup.sprite.material.needsUpdate = true;
    popup.sprite.position.copy(position);
    popup.sprite.visible = true;
  }

  update(dt) {
    this.#updateParticles(dt);
    for (const ripple of this.ripples) {
      if (ripple.t >= 1) continue;
      ripple.t = Math.min(1, ripple.t + dt / ripple.duration);
      const k = 1 - (1 - ripple.t) ** 2;
      ripple.mesh.scale.setScalar(0.2 + k * ripple.size);
      ripple.mesh.material.opacity = (1 - ripple.t) * 0.7;
      ripple.mesh.visible = ripple.t < 1;
    }
    for (const popup of this.popups) {
      if (popup.t >= 1) continue;
      popup.t = Math.min(1, popup.t + dt / popup.duration);
      const { sprite, t, size } = popup;
      const grow = this.reduced ? 1 : t < 0.18 ? (t / 0.18) * 1.18 : 1 + 0.18 * Math.max(0, 1 - (t - 0.18) / 0.12);
      sprite.scale.setScalar(Math.max(0.001, size * grow));
      sprite.position.y = popup.y + t * 0.35;
      sprite.material.opacity = t > 0.72 ? (1 - t) / 0.28 : 1;
      sprite.visible = t < 1;
    }
  }

  #updateParticles(dt) {
    const { gravity, drag, flutter } = this.style;
    const slow = Math.exp(-drag * dt);
    const waiting = [];
    let n = 0;
    for (const p of this.particles) {
      p.t += dt;
      if (p.t >= p.life) continue;
      if (p.t < 0) {
        waiting.push(p);
        continue;
      }
      p.velocity.multiplyScalar(slow);
      p.velocity.y -= gravity * dt;
      p.position.addScaledVector(p.velocity, dt);
      p.position.x += Math.sin(p.t * 5 + p.sway) * flutter * dt * 0.7;
      p.angle += p.spin * dt;
      const fade = Math.min(1, (p.life - p.t) / (p.life * 0.4));
      matrix.compose(p.position, quaternion.setFromAxisAngle(p.axis, p.angle), scale.setScalar(p.size * fade));
      this.mesh.setMatrixAt(n, matrix);
      this.mesh.setColorAt(n, p.color);
      this.particles[n++] = p;
    }
    this.particles.length = n;
    this.particles.push(...waiting);
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    this.particles = [];
    for (const item of [...this.ripples, ...this.popups]) {
      item.t = 1;
      (item.mesh ?? item.sprite).visible = false;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
    for (const { mesh } of this.ripples) {
      mesh.removeFromParent();
      mesh.material.dispose();
    }
    for (const { sprite } of this.popups) {
      sprite.removeFromParent();
      sprite.material.dispose();
    }
    for (const texture of this.textures.values()) texture.dispose();
    RING.dispose();
  }
}

const RING = new RingGeometry(0.82, 1, 48);

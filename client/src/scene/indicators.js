// The in-world status display: a band of chevrons round the piles that shows the active suit's colour and the
// direction of play, a pointer and light beam towards whoever's turn it is, a floating suit emblem, and the
// running total when draw cards are stacked.
import {
  Color, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Shape, Sprite, SpriteMaterial, Vector3,
} from 'three';
import { SUITS, SUIT_IDS } from '@shared/cards.js';
import { CARD_H } from './cardGeometry.js';
import { damp } from './motion.js';
import { threeShape } from './shapes.js';
import { drawText } from './symbols.js';
import { symbolTexture } from './effects.js';

const TAU = Math.PI * 2;
const REACH = 3.95;
const HIDDEN = new Color('#8a93a8');
const spot = new Vector3();

const RING_VERTEX = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RING_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uShade;
uniform float uRadius;
uniform float uDirection;
uniform float uPhase;
uniform float uTurn;
uniform float uTurnOn;
uniform float uShow;
uniform float uGlow;
uniform float uBeam;
varying vec2 vAt;
const float HALF_BAND = 0.17;
float wrap(float a) { return mod(a + 3.14159265, 6.2831853) - 3.14159265; }
void main() {
  float r = length(vAt);
  float angle = atan(vAt.x, vAt.y);
  float edge = fwidth(r) * 1.2;
  float t = (r - uRadius) / HALF_BAND;
  float band = 1.0 - smoothstep(1.0 - edge / HALF_BAND, 1.0 + edge / HALF_BAND, abs(t));

  float count = floor(uRadius * 9.0);
  float along = fract(angle / 6.2831853 * count - uPhase + uDirection * abs(t) * 0.42);
  float soft = fwidth(angle) * count / 6.2831853 + 0.02;
  soft = min(soft, 0.2);
  float chevron = smoothstep(0.28 - soft, 0.28 + soft, along) - smoothstep(0.72 - soft, 0.72 + soft, along);
  chevron *= 1.0 - smoothstep(0.62, 0.74, abs(t));

  float away = abs(wrap(angle - uTurn));
  float near = exp(-away * away * 7.0) * uTurnOn;
  float beam = exp(-pow(away * r, 2.0) * 2.6) * uTurnOn
    * smoothstep(uRadius + HALF_BAND, uRadius + HALF_BAND + 0.25, r) * (1.0 - smoothstep(${(REACH - 0.9).toFixed(2)}, ${REACH.toFixed(2)}, r));

  float lit = chevron * (0.62 + 0.38 * near);
  vec3 color = mix(uShade, uColor * (1.0 + uGlow * (0.35 + near)), lit);
  float alpha = band * mix(0.62, 1.0, lit);
  color = mix(color, mix(uColor, vec3(1.0), 0.35), beam * (1.0 - band));
  alpha = max(alpha, beam * uBeam);
  gl_FragColor = vec4(color, alpha * uShow);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function arrowShape() {
  const shape = new Shape();
  [[0, 0.34], [0.32, -0.04], [0.13, -0.04], [0.13, -0.26], [-0.13, -0.26], [-0.13, -0.04], [-0.32, -0.04]]
    .forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  return shape;
}

export const createArrowGeometry = () => new ExtrudeGeometry(arrowShape(), {
  depth: 0.09, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2,
}).center();

/** Seat angles run from the far side of the table; yours is directly opposite. */
const YOUR_ANGLE = Math.PI;

export class Indicators {
  constructor(scene, layout) {
    this.layout = layout;
    this.group = new Group();
    scene.add(this.group);

    this.ring = new Mesh(new PlaneGeometry(REACH * 2, REACH * 2), new ShaderMaterial({
      vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT, transparent: true, depthWrite: false,
      uniforms: {
        uColor: { value: HIDDEN.clone() }, uShade: { value: new Color('#0d0a16') }, uRadius: { value: 2 }, uDirection: { value: 1 },
        uPhase: { value: 0 }, uTurn: { value: YOUR_ANGLE }, uTurnOn: { value: 0 }, uShow: { value: 0 }, uGlow: { value: 0.3 }, uBeam: { value: 0.45 },
      },
    }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.022;
    this.ring.renderOrder = 1;

    this.pointerMaterial = new MeshStandardMaterial({ roughness: 0.35, emissiveIntensity: 0.55 });
    this.pointer = new Mesh(createArrowGeometry(), this.pointerMaterial);
    this.pointer.castShadow = true;
    this.pointerPivot = new Group();
    this.pointerPivot.add(this.pointer);

    this.emblem = new Group();
    this.emblems = Object.fromEntries(SUIT_IDS.map((id) => {
      const suit = new Group();
      const shape = threeShape(SUITS[id].shape, 0.34);
      const face = new Mesh(
        new ExtrudeGeometry(shape, { depth: 0.1, bevelThickness: 0.03, bevelSize: 0.012, bevelSegments: 2, curveSegments: 8 }),
        new MeshStandardMaterial({ color: SUITS[id].color, emissive: SUITS[id].color, emissiveIntensity: 0.5, roughness: 0.35 }),
      );
      const outline = new Mesh(
        new ExtrudeGeometry(shape, { depth: 0.07, bevelThickness: 0.02, bevelSize: 0.075, bevelSegments: 2, curveSegments: 8 }),
        new MeshStandardMaterial({ color: SUITS[id].dark, emissive: SUITS[id].dark, emissiveIntensity: 0.2, roughness: 0.5 }),
      );
      face.position.z = 0.02;
      outline.position.z = -0.05;
      face.castShadow = true;
      suit.add(face, outline);
      suit.visible = false;
      this.emblem.add(suit);
      return [id, suit];
    }));

    this.pending = new Sprite(new SpriteMaterial({ transparent: true, depthTest: false }));
    this.pending.visible = false;
    this.pending.renderOrder = 10;

    this.group.add(this.ring, this.pointerPivot, this.emblem, this.pending);
    this.color = HIDDEN.clone();
    this.emblemPop = 0;
    this.pendingPop = 0;
    this.whirl = 0;
    this.reset();
  }

  reset() {
    this.suit = null;
    this.direction = 1;
    this.turnId = null;
    this.setPending(0);
    this.showing = false;
  }

  show() { this.showing = true; }

  setSuit(suit) {
    if (suit === this.suit) return;
    this.suit = suit;
    for (const [id, mesh] of Object.entries(this.emblems)) mesh.visible = id === suit;
    this.emblemPop = 1;
  }

  setDirection(direction, flourish = false) {
    if (direction !== this.direction && flourish) this.whirl = 1;
    this.direction = direction;
  }

  setTurn(playerId) { this.turnId = playerId; }

  setPending(amount) {
    if (amount === this.amount) return;
    this.amount = amount;
    this.pending.visible = amount > 0;
    if (!amount) return;
    this.pending.material.map?.dispose();
    this.pending.material.map = symbolTexture((ctx) =>
      drawText(ctx, `+${amount}`, 0, 0, amount > 9 ? 84 : 104, { fill: '#ffffff', outline: '#c21f4e', width: 34, drop: 8 }));
    this.pending.material.needsUpdate = true;
    this.pendingPop = 1;
  }

  sync(view) {
    this.show();
    this.setSuit(view.suit);
    this.setDirection(view.direction);
    this.setPending(view.pendingDraw);
    this.setTurn(view.phase === 'over' ? null : view.currentId);
  }

  setTheme(palette, white = 0.9) {
    this.pending.material.color.setScalar(white);
    this.pointerMaterial.color.set(0xffffff);
    this.pointerMaterial.emissive.set(palette.glow ?? palette.accent);
    this.ring.material.uniforms.uGlow.value = 0.3;
  }

  /** Where a player's turn marker points; seats use the same convention as TableLayout. */
  angleOf(playerId) {
    return playerId === this.layout.youId ? YOUR_ANGLE : this.layout.seatOf(playerId)?.angle ?? null;
  }

  update(dt, t, { reduced, camera, handTop }) {
    const { layout, ring } = this;
    const u = ring.material.uniforms;
    const k = reduced ? 1 : damp(9, dt);
    u.uShow.value += ((this.showing ? 1 : 0) - u.uShow.value) * damp(8, dt);
    this.group.visible = u.uShow.value > 0.01;
    u.uRadius.value += (layout.ringRadius - u.uRadius.value) * k;
    this.color.set(this.suit ? SUITS[this.suit].color : HIDDEN);
    u.uColor.value.lerp(this.color, k);

    this.whirl = Math.max(0, this.whirl - dt * 1.6);
    u.uDirection.value += (this.direction - u.uDirection.value) * k;
    const speed = reduced ? 0.25 : 0.55 + this.whirl * 7;
    u.uPhase.value = (u.uPhase.value + u.uDirection.value * speed * dt) % 1;

    const angle = this.turnId ? this.angleOf(this.turnId) : null;
    u.uTurnOn.value += ((angle === null ? 0 : 1) - u.uTurnOn.value) * k;
    // Your own beam would only peek out from under your hand.
    u.uBeam.value += ((angle === YOUR_ANGLE ? 0.1 : 0.45) - u.uBeam.value) * k;
    if (angle !== null) {
      const delta = ((angle - u.uTurn.value + Math.PI * 3) % TAU + TAU) % TAU - Math.PI;
      u.uTurn.value += delta * k;
    }

    const size = Math.max(0.85, layout.pileScale * 0.62);
    this.pointerPivot.rotation.y = -u.uTurn.value;
    const reach = u.uRadius.value + 0.5 * size;
    const { lift, fit } = this.#clearOfHand(size, reach, handTop);
    const yours = Math.max(0, -Math.cos(u.uTurn.value)) ** 4;
    this.pointerPivot.position.set(0, 1, 0).applyQuaternion(layout.camera.quaternion).multiplyScalar(lift * yours);
    this.pointer.scale.setScalar(size * (1 + (fit - 1) * yours) * u.uTurnOn.value * u.uShow.value + 1e-4);
    this.pointer.rotation.x = -Math.PI / 2 + 0.35;
    this.pointer.position.set(0, 0.2, -(reach + (reduced ? 0 : Math.sin(t * 4.5) * 0.06)));

    this.emblemPop = Math.max(0, this.emblemPop - dt * 3.2);
    const pop = reduced ? 1 : 1 + Math.sin(this.emblemPop * Math.PI) * 0.45;
    const token = size * (0.86 + 0.44 * layout.wide);
    this.emblem.scale.setScalar(token * pop * u.uShow.value + 1e-4);
    const behindPiles = (CARD_H / 2) * layout.pileScale;
    this.emblem.position.set(0, 0.46 * token + (reduced ? 0 : Math.sin(t * 1.7) * 0.05), -(behindPiles + u.uRadius.value) / 2);
    this.emblem.quaternion.copy(camera.quaternion);
    if (!reduced) this.emblem.rotateY(Math.sin(t * 0.9) * 0.32 + this.emblemPop * TAU);

    if (this.pending.visible) {
      this.pendingPop = Math.max(0, this.pendingPop - dt * 3);
      const grow = reduced ? 1 : 1 + this.pendingPop * 0.6 + Math.sin(t * 5) * 0.03;
      this.pending.scale.setScalar(layout.pileScale * 1.05 * grow);
      this.pending.position.set(layout.pileGap + layout.pileScale * 0.62, 0.75 * layout.pileScale, -layout.pileScale * 0.45);
    }
  }

  /**
   * On wide screens your hand covers the near edge of the table, so your own pointer hovers between the piles and
   * your cards instead: how far to lift it, and how much to shrink it to fit there (0 when there is no room).
   */
  #clearOfHand(size, reach, handTop = this.layout.height) {
    const { layout } = this;
    const screenY = (y, z) => layout.toScreen(spot.set(0, y, z)).y;
    const centre = screenY(0.2, reach);
    const tip = screenY(0.2, reach + 0.42 * size) - centre;
    const tail = centre - screenY(0.2, reach - 0.36 * size);
    const room = handTop - 10 - screenY(0, (CARD_H / 2) * layout.pileScale);
    let fit = Math.min(1, room / (tip + tail));
    if (fit < 0.5) fit = 0;
    const pixels = Math.max(0, centre + tip * fit + 10 - handTop);
    const depth = -spot.set(0, 0.2, reach).applyMatrix4(layout.camera.matrixWorldInverse).z;
    const unitsPerPixel = (2 * Math.tan((layout.camera.fov * Math.PI) / 360) * depth) / layout.height;
    return { lift: pixels * unitsPerPixel, fit };
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((node) => {
      node.geometry?.dispose();
      node.material?.map?.dispose();
      node.material?.dispose();
    });
  }
}

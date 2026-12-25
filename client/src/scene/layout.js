// Where everything goes: frames the table for any screen shape, then places seats, piles and hands.
// The hand is laid out in CSS pixels and projected onto a plane just in front of the camera, which is how it
// stays fully on screen at every size.
import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { CARD_H, CARD_T, CARD_W } from './cardGeometry.js';

const { clamp, degToRad, lerp, smoothstep } = MathUtils;
const RATIO = CARD_W / CARD_H;

export const SEAT_RADIUS = 5.6;
export const SEAT_Y = -1.1;
const HEAD_TOP = 1.35;
export const FAN_LIMIT = 14;
/** Visible cards of the discard pile; the rest is a plain slab underneath. */
export const DISCARD_LIMIT = 7;
const DECK_LAYER = 0.006;

const HAND_DISTANCE = 4.4;
const HAND_RAISED_DISTANCE = 3.4; // in front of any card still in the fan
const HAND_STEP = 0.02; // wide enough that a card's rim never shows through the next card
const HAND_THICKNESS = 0.3;
const HAND_LEAN = 0.13;
const ROW_SCALE = [1, 0.86, 0.74, 0.64, 0.56];
const NAME_PLATE = 52;

/** Seat angles in degrees from the far side of the table, your left first. */
const ARCS = {
  wide: [[], [0], [-46, 46], [-80, 0, 80], [-88, -31, 31, 88], [-96, -50, 0, 50, 96]],
  tall: [[], [0], [-40, 40], [-68, 0, 68], [-78, -26, 26, 78], [-86, -43, 0, 43, 86]],
};

const FLAT_FACE_UP = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0));
const spinY = new Quaternion();
const spinZ = new Quaternion();
const euler = new Euler();
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const probe = new Vector3();
const side = new Vector3();

/** Stable pseudo-random number in -1..1 for a string, so a card keeps its messy angle. */
function wobble(key, salt) {
  let h = salt * 374761393;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
}

export class TableLayout {
  constructor() {
    this.camera = new PerspectiveCamera(42, 1, 0.1, 400);
    /** @type {{ id: string, angle: number }[]} */
    this.seats = [];
    this.resize(1280, 720);
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.#frame();
  }

  /**
   * @param {string[]} ids every seat in turn order
   * @param {string|null} youId
   * @param {boolean} evenly space seats all the way round, for the menu's orbiting camera
   */
  setSeats(ids, youId, evenly = false) {
    this.evenly = evenly;
    const you = ids.indexOf(youId);
    const others = you < 0 ? ids.slice(0, 5) : [...ids.slice(you + 1), ...ids.slice(0, you)];
    this.others = others;
    this.youId = you < 0 ? null : youId;
    this.#frame();
  }

  // ---------------------------------------------------------------- camera

  #frame() {
    const { width, height, camera } = this;
    const aspect = width / height;
    const wide = smoothstep(aspect, 0.6, 1.25);
    this.wide = wide;
    const count = this.others?.length ?? 0;
    this.seats = (this.others ?? []).map((id, i) => ({
      id, angle: degToRad(this.evenly ? (i / count) * 360 : lerp(ARCS.tall[count][i], ARCS.wide[count][i], wide)),
    }));
    this.fanScale = lerp(0.8, 0.64, wide);
    this.fanLean = lerp(0.8, 0.62, wide);
    this.fanRadius = lerp(3.85, 3.9, wide);

    camera.aspect = aspect;
    camera.fov = lerp(60, 42, wide);
    camera.updateProjectionMatrix();
    const pitch = degToRad(lerp(50, 37, wide));
    this.baseHandHeight = lerp(Math.min(height * 0.185, width * 0.4), clamp(height * 0.24, 104, 260), wide);

    this.pileScale = 1.4;
    const top = NAME_PLATE + 14;
    const usual = this.handSlots(9);
    const bottom = Math.min(...usual.map((s) => s.y - s.cardH * 0.59)) - 4;
    const side = lerp(6, 16, wide);
    for (let pass = 0; pass < 2; pass++) {
      this.#fit(pitch, { top, bottom, side });
      const depth = probe.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse).z * -1;
      const pxPerUnit = height / (2 * Math.tan(degToRad(camera.fov) / 2) * depth);
      this.pileScale = clamp(lerp(width * 0.185, height * 0.145, wide) / (CARD_W * pxPerUnit), 1.2, 2.3);
      this.ringRadius = Math.hypot(this.pileGap + (CARD_W * this.pileScale) / 2, (CARD_H * this.pileScale) / 2) + 0.28;
    }
  }

  get pileGap() {
    return (CARD_W * this.pileScale) / 2 + 0.16;
  }

  /** Pulls the camera back until every avatar and both piles fit between the name plates and the hand. */
  #fit(pitch, { top, bottom, side }) {
    const { width, height, camera } = this;
    const pile = { x: this.pileGap + (CARD_W * this.pileScale) / 2, z: (CARD_H * this.pileScale) / 2 };
    const across = [[-4.1, 0, 0], [4.1, 0, 0]];
    const upper = [[0, 0.2, -4.4]];
    for (const { angle } of this.seats) {
      const [x, z] = [Math.sin(angle) * SEAT_RADIUS, -Math.cos(angle) * SEAT_RADIUS];
      upper.push([x, HEAD_TOP, z]);
      across.push([x - 0.8, 0.4, z], [x + 0.8, 0.4, z]);
    }
    const lower = [[-pile.x, 0, pile.z], [pile.x, 0, pile.z]];
    const px = (p) => (probe.set(...p).project(camera).x + 1) * 0.5 * width;
    const py = (p) => (1 - probe.set(...p).project(camera).y) * 0.5 * height;
    const place = (distance, tz) => {
      camera.position.set(0, Math.sin(pitch) * distance, tz + Math.cos(pitch) * distance);
      camera.lookAt(0, 0, tz);
      camera.updateMatrixWorld();
    };
    for (let distance = 10.28; distance < 30; distance += 0.3) {
      let [near, far] = [-6, 8];
      for (let i = 0; i < 18; i++) {
        const tz = (near + far) / 2;
        place(distance, tz);
        const slackTop = Math.min(...upper.map(py)) - top;
        const slackBottom = bottom - Math.max(...lower.map(py));
        // Moving the target away from us (smaller z) moves the table down the screen.
        if (slackTop < slackBottom) far = tz;
        else near = tz;
      }
      const fits = Math.min(...upper.map(py)) >= top - 1
        && Math.min(...across.map(px)) >= side && Math.max(...across.map(px)) <= width - side;
      if (fits) return;
    }
  }

  // ---------------------------------------------------------------- piles

  deckTop(count) {
    return Math.max(CARD_T * this.pileScale, count * DECK_LAYER * this.pileScale);
  }

  /** How many card edges to draw on the side of a pile: every other card, or fewer if they would blur together. */
  pileLayers(count) {
    const front = (CARD_H * this.pileScale) / 2;
    const onScreen = this.toScreen(side.set(0, 0, front)).y - this.toScreen(side.set(0, this.deckTop(count), front)).y;
    const sharpest = (onScreen * Math.min(window.devicePixelRatio || 1, 2)) / 4;
    return Math.max(1, Math.round(Math.min(count / 2, sharpest)));
  }

  /** The draw pile is one card stretched to the pile's height. */
  deckPose(pose, count) {
    const height = this.deckTop(count);
    pose.position.set(-this.pileGap, height / 2, 0);
    pose.quaternion.copy(FLAT_FACE_UP).multiply(spinY.setFromAxisAngle(Y, Math.PI));
    pose.scale = this.pileScale;
    pose.thickness = height / (CARD_T * this.pileScale);
  }

  /** A single card lying on top of the draw pile, back up. */
  deckCardPose(pose, count, key) {
    pose.position.set(-this.pileGap + wobble(key, 3) * 0.02, this.deckTop(count) + 0.02, wobble(key, 4) * 0.02);
    pose.quaternion.copy(FLAT_FACE_UP).premultiply(spinY.setFromAxisAngle(Y, wobble(key, 5) * 0.05))
      .multiply(spinZ.setFromAxisAngle(Y, Math.PI));
    pose.scale = this.pileScale;
    pose.thickness = 1;
  }

  /** @param {number} index position among the visible cards @param {number} buried cards in the slab below */
  discardPose(pose, index, buried, key, isTop) {
    const s = this.pileScale;
    const mess = isTop ? 0.45 : 1;
    pose.position.set(
      this.pileGap + wobble(key, 1) * 0.1 * mess * s,
      buried * DECK_LAYER * s + (index + 0.5) * CARD_T * 0.62 * s,
      wobble(key, 2) * 0.09 * mess * s,
    );
    pose.quaternion.copy(FLAT_FACE_UP).premultiply(spinY.setFromAxisAngle(Y, wobble(key, 6) * 0.3 * mess));
    pose.scale = s;
    pose.thickness = 0.6;
  }

  buriedPose(pose, buried) {
    const height = Math.max(0.002, buried * DECK_LAYER * this.pileScale);
    pose.position.set(this.pileGap, height / 2, 0);
    pose.quaternion.copy(FLAT_FACE_UP).premultiply(spinY.setFromAxisAngle(Y, 0.04));
    pose.scale = this.pileScale;
    pose.thickness = height / (CARD_T * this.pileScale);
  }

  // ---------------------------------------------------------------- opponents

  seatOf(id) {
    return this.seats.find((seat) => seat.id === id);
  }

  seatPosition(angle, target = new Vector3()) {
    return target.set(Math.sin(angle) * SEAT_RADIUS, SEAT_Y, -Math.cos(angle) * SEAT_RADIUS);
  }

  /** Card i of n in a seat's fan: backs to the table, leaning towards their owner. */
  seatCardPose(pose, angle, i, n) {
    const s = this.fanScale;
    const step = Math.min(0.17, 1.15 / Math.max(1, n - 1));
    const a = (i - (n - 1) / 2) * step;
    const pivot = CARD_H * 0.95;
    const x = Math.sin(a) * pivot * s;
    const y = (Math.cos(a) - 1) * pivot * s;
    // Local axes: +z (the face) points at the player, the fan leans back so we see the backs from above.
    euler.set(this.fanLean, Math.PI - angle * 0.62, 0, 'YXZ');
    spinY.setFromEuler(euler);
    pose.position.set(-x, y, i * CARD_T * 0.42 * s).applyQuaternion(spinY);
    pose.position.x += Math.sin(angle) * this.fanRadius;
    pose.position.y += Math.cos(this.fanLean) * CARD_H * 0.5 * s + 0.1;
    pose.position.z += -Math.cos(angle) * this.fanRadius;
    pose.quaternion.copy(spinY).multiply(spinZ.setFromAxisAngle(Z, a));
    pose.scale = s;
    pose.thickness = 0.35;
  }

  // ---------------------------------------------------------------- your hand

  /**
   * Slots for a hand of n cards, in CSS pixels: centre, angle, height and stacking order.
   * Long hands wrap onto overlapping rows so that every index stays visible and tappable.
   */
  handSlots(n) {
    if (!n) return [];
    const { width, height, wide } = this;
    const margin = lerp(9, width * 0.13, wide);
    const room = width - margin * 2;
    let rows = 0;
    let cardH; let cardW; let perRow; let step;
    do {
      cardH = this.baseHandHeight * ROW_SCALE[rows++];
      cardW = cardH * RATIO;
      perRow = Math.ceil(n / rows);
      step = perRow > 1 ? Math.min(cardW * lerp(0.6, 0.66, wide), (room - cardW) / (perRow - 1)) : 0;
    } while (perRow > 1 && step < Math.max(24, cardW * 0.33) && rows < ROW_SCALE.length);

    const slots = [];
    const bend = degToRad(Math.min(perRow * 2.6, lerp(13, 21, wide))) / (rows > 1 ? 2.2 : 1);
    for (let row = 0, i = 0; row < rows; row++) {
      const inRow = Math.floor(n / rows) + (row < n % rows ? 1 : 0);
      const spanX = step * (inRow - 1);
      const radius = spanX / Math.max(bend, 0.01);
      for (let c = 0; c < inRow; c++, i++) {
        const u = inRow > 1 ? c / (inRow - 1) - 0.5 : 0;
        const angle = u * bend;
        slots.push({
          x: width / 2 + u * spanX,
          y: row * cardH * 0.45 + radius * (1 - Math.cos(angle)),
          angle, cardW, cardH, order: i, row,
        });
      }
    }
    const lowest = Math.max(...slots.map((s) => s.y + (Math.cos(s.angle) * s.cardH + Math.abs(Math.sin(s.angle)) * s.cardW) / 2));
    const shift = height - Math.max(8, height * 0.018) - lowest;
    for (const slot of slots) slot.y += shift;
    return slots;
  }

  /** Turns a slot into a world pose. `raise` 0..1 is hover, `lift` 0..1 marks a playable card. */
  handPose(pose, slot, { raise = 0, lift = 0 } = {}) {
    const { camera, width, height } = this;
    const unitsAt = (distance) => (2 * Math.tan(degToRad(camera.fov) / 2) * distance) / height;
    const grow = 1 + raise * 0.17;
    const angle = slot.angle * (1 - raise * 0.7);
    const up = slot.cardH * (lift * 0.085 + raise * 0.3);
    const halfW = (slot.cardW * grow) / 2 + 4;
    const x = clamp(slot.x + Math.sin(angle) * up, halfW, width - halfW);
    const y = slot.y - Math.cos(angle) * up;
    // Cards lean back, so a card higher on screen must sit further away to stay parallel to its neighbours.
    const lean = (height - y) * unitsAt(HAND_DISTANCE) * Math.tan(HAND_LEAN);
    const inFan = HAND_DISTANCE + lean - slot.order * HAND_STEP - slot.row * 0.05;
    const distance = lerp(inFan, HAND_RAISED_DISTANCE, raise);
    const unitsPerPx = unitsAt(distance);
    pose.position.set((x - width / 2) * unitsPerPx, (height / 2 - y) * unitsPerPx, -distance).applyMatrix4(camera.matrixWorld);
    euler.set(-HAND_LEAN * (1 - raise * 0.6), 0, -angle, 'XYZ');
    pose.quaternion.copy(camera.quaternion).multiply(spinZ.setFromEuler(euler));
    pose.scale = (slot.cardH * grow * unitsPerPx) / CARD_H;
    pose.thickness = HAND_THICKNESS;
  }

  /** Projects a world point to CSS pixels using `camera` (defaults to the framed one). */
  toScreen(point, camera = this.camera) {
    probe.copy(point).project(camera);
    return { x: (probe.x + 1) * 0.5 * this.width, y: (1 - probe.y) * 0.5 * this.height, inFront: probe.z < 1 };
  }
}

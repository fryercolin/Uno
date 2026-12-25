// Finds what is under the pointer and turns mouse and touch into hover, tap and browse gestures.
import { Matrix4, Raycaster, Ray, Sphere, Vector2, Vector3 } from 'three';
import { CARD_H, CARD_W } from './cardGeometry.js';

const TAP_SLOP = 10;
const inverse = new Matrix4();
const world = new Matrix4();
const local = new Ray();
const size = new Vector3();
const head = new Vector3();
const sphere = new Sphere();
const hit = new Vector3();

/** Distance outside the card (0 when inside) where the ray crosses the pose's plane, in card units, or Infinity. */
function missDistance(ray, pose, above = 0) {
  world.compose(pose.position, pose.quaternion, size.setScalar(pose.scale));
  local.copy(ray).applyMatrix4(inverse.copy(world).invert());
  const t = -local.origin.z / local.direction.z;
  if (!(t > 0)) return Infinity;
  const x = local.origin.x + local.direction.x * t;
  const y = local.origin.y + local.direction.y * t;
  const dx = Math.max(0, Math.abs(x) - CARD_W / 2);
  const dy = Math.max(0, y - CARD_H / 2 - above, -CARD_H / 2 - y);
  return Math.hypot(dx, dy);
}

export class Picker {
  constructor({ canvas, camera, board, seats, layout, on }) {
    Object.assign(this, { canvas, camera, board, seats, layout, on });
    this.enabled = false;
    this.raycaster = new Raycaster();
    this.point = new Vector2();
    this.press = null;
    this.pointer = null; // last mouse position, so hover follows cards that move under a still mouse
    this.listeners = {
      pointermove: (e) => this.#move(e),
      pointerdown: (e) => this.#down(e),
      pointerup: (e) => this.#up(e),
      pointercancel: () => this.#leave(),
      // A finger always "leaves" on lifting; the card it browsed to should stay raised.
      pointerleave: (e) => { if (e.pointerType === 'mouse') this.#leave(); },
    };
    for (const [type, listener] of Object.entries(this.listeners)) canvas.addEventListener(type, listener);
    canvas.style.touchAction = 'none';
  }

  /**
   * @param {boolean} tap a tap goes to the raised card if it is on top there; sliding looks past it
   * @returns {{ type: 'card'|'deck'|'seat', id?: string } | null}
   */
  pick(clientX, clientY, touch, tap = false) {
    if (!this.enabled) return null;
    const rect = this.canvas.getBoundingClientRect();
    this.point.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    const { ray } = this.raycaster;
    // The hand is fixed to the framed camera; everything else is seen through the moving one.
    this.raycaster.setFromCamera(this.point, this.layout.camera);
    const card = (tap && this.#raisedUnder(ray)) || this.#pickHand(ray, touch ? 0.34 : 0.03);
    if (card) return { type: 'card', id: card.id };
    this.raycaster.setFromCamera(this.point, this.camera);
    if (this.board.deckCount > 0 && missDistance(ray, this.#deckTop()) < (touch ? 0.25 : 0.06)) return { type: 'deck' };
    return this.#pickSeat(ray);
  }

  /**
   * Tests where cards rest without hover, so raising one never steals the pointer from its neighbours.
   * The raised part only counts where no other card is.
   */
  #pickHand(ray, tolerance) {
    const { hand, hoverId, legal } = this.board;
    let best = null;
    let bestMiss = tolerance;
    let raised = null;
    for (let i = hand.length - 1; i >= 0; i--) {
      const card = hand[i];
      const slot = this.board.slots?.[i];
      if (!slot || card.flight) continue;
      const lift = legal?.plays[card.id] ? 1 : 0;
      this.layout.handPose(this.board.probe, slot, { lift });
      const miss = missDistance(ray, this.board.probe);
      if (miss === 0) return card;
      if (card.id === hoverId && missDistance(ray, this.board.probe, 0.36) === 0) raised = card;
      if (miss < bestMiss) [best, bestMiss] = [card, miss];
    }
    return raised ?? best;
  }

  #raisedUnder(ray) {
    const card = this.board.hand.find((c) => c.id === this.board.hoverId);
    return card && missDistance(ray, card) === 0 ? card : null;
  }

  #deckTop() {
    const { probe } = this.board;
    probe.copy(this.board.deck);
    probe.position.y *= 2;
    return probe;
  }

  #pickSeat(ray) {
    let best = null;
    let nearest = Infinity;
    for (const id of this.seats.seats.keys()) {
      this.seats.headOf(id, head);
      for (const [drop, radius] of [[0.75, 0.85], [1.6, 0.8]]) {
        sphere.center.copy(head).y -= drop;
        sphere.radius = radius;
        if (!ray.intersectSphere(sphere, hit)) continue;
        const distance = hit.distanceTo(ray.origin);
        if (distance < nearest) [best, nearest] = [{ type: 'seat', id }, distance];
      }
      for (const card of this.board.fans.get(id)?.cards ?? []) {
        const distance = card.position.distanceTo(ray.origin);
        if (distance < nearest && missDistance(ray, card) < 0.1) [best, nearest] = [{ type: 'seat', id }, distance];
      }
    }
    return best;
  }

  #hover(target) {
    this.on.hover(target?.type === 'card' ? target.id : null);
    this.canvas.style.cursor = target && this.on.interactive(target) ? 'pointer' : '';
  }

  #move(event) {
    const touch = event.pointerType !== 'mouse';
    if (touch && !this.press) return;
    if (this.press && Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > TAP_SLOP) this.press.moved = true;
    if (!touch) this.pointer = { x: event.clientX, y: event.clientY };
    this.#hover(this.pick(event.clientX, event.clientY, touch));
  }

  #down(event) {
    if (event.button > 0 || (this.press && this.press.id !== event.pointerId)) return;
    const touch = event.pointerType !== 'mouse';
    const target = this.pick(event.clientX, event.clientY, touch, touch);
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, target, moved: false, touch };
    if (touch) this.#hover(target);
  }

  /** A quick tap plays. On touch, sliding along the hand only browses: the last card stays raised. */
  #up(event) {
    const { press } = this;
    if (!press || press.id !== event.pointerId) return;
    this.press = null;
    const target = this.pick(event.clientX, event.clientY, press.touch, press.touch && !press.moved);
    const same = target && press.target && target.type === press.target.type && target.id === press.target.id;
    if (same && !(press.touch && press.moved)) {
      if (press.touch) this.#hover(null);
      this.on.tap(target);
    }
  }

  #leave() {
    this.press = null;
    this.pointer = null;
    this.#hover(null);
  }

  /** Call each frame: cards move under a resting mouse. */
  refresh() {
    if (this.pointer && !this.press) this.#hover(this.pick(this.pointer.x, this.pointer.y, false));
  }

  dispose() {
    for (const [type, listener] of Object.entries(this.listeners)) this.canvas.removeEventListener(type, listener);
    this.canvas.style.cursor = '';
  }
}

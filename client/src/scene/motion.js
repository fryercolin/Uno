// How one card moves: it always drifts towards its rest pose, and can be sent there on an arcing flight.
import { Color, Quaternion, Vector3 } from 'three';

const UP = new Vector3(0, 1, 0);
const LOCAL_Y = new Vector3(0, 1, 0);
const WHITE = new Color('#ffffff');
const twist = new Quaternion();

const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2);
const easeOut = (k) => 1 - (1 - k) ** 3;
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export class Pose {
  constructor() {
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    this.scale = 1;
    this.thickness = 1;
  }

  copy(other) {
    this.position.copy(other.position);
    this.quaternion.copy(other.quaternion);
    this.scale = other.scale;
    this.thickness = other.thickness;
    return this;
  }
}

export class CardBody extends Pose {
  /** @param {{ id?: string|null, face?: number }} options face 0 (the back) means "unknown" */
  constructor({ id = null, face = 0 } = {}) {
    super();
    this.id = id;
    this.face = face;
    this.rest = new Pose();
    this.held = false;
    this.restHeld = false;
    this.bright = this.restBright = 1;
    this.glow = this.restGlow = 0;
    this.glowColor = new Color().copy(WHITE);
    this.layers = 1;
    this.flight = null;
    this.start = new Pose();
  }

  snap() {
    this.copy(this.rest);
    this.bright = this.restBright;
    this.glow = this.restGlow;
    this.held = this.restHeld;
    this.flight = null;
  }

  /**
   * Flies to the rest pose, following it if it moves meanwhile.
   * `waiting` keeps the card invisible until its delay has passed.
   * @param {{ duration: number, delay?: number, arc?: number, spin?: number, soft?: boolean, waiting?: boolean, onStart?: () => void, onLand?: () => void }} flight
   */
  fly(flight) {
    this.flight?.onLand?.();
    this.flight = { delay: 0, arc: 0.8, spin: 0, ...flight, t: 0, started: false };
  }

  get waiting() { return Boolean(this.flight?.waiting && !this.flight.started); }

  get settled() {
    return !this.flight && this.position.distanceToSquared(this.rest.position) < 1e-8
      && Math.abs(this.scale - this.rest.scale) < 1e-4 && Math.abs(this.quaternion.dot(this.rest.quaternion)) > 0.999999;
  }

  update(dt) {
    const k = damp(14, dt);
    this.bright += (this.restBright - this.bright) * k;
    this.glow += (this.restGlow - this.glow) * k;
    if (this.flight) this.#advanceFlight(dt);
    else this.#drift(dt);
  }

  #drift(dt) {
    const { rest } = this;
    const k = damp(17, dt);
    this.held = this.restHeld;
    this.position.lerp(rest.position, k);
    this.quaternion.slerp(rest.quaternion, k);
    this.scale += (rest.scale - this.scale) * k;
    this.thickness += (rest.thickness - this.thickness) * k;
    if (this.position.distanceToSquared(rest.position) < 1e-7 && Math.abs(this.quaternion.dot(rest.quaternion)) > 0.99999) this.copy(rest);
  }

  #advanceFlight(dt) {
    const f = this.flight;
    if (f.delay > 0) {
      f.delay -= dt;
      if (f.delay > 0) return;
      dt = -f.delay;
      f.delay = 0;
    }
    if (!f.started) {
      f.started = true;
      this.start.copy(this);
      f.onStart?.();
    }
    f.t += dt;
    const { rest, start } = this;
    const linear = Math.min(1, f.t / f.duration);
    const k = f.soft ? easeOut(linear) : easeInOut(linear);
    this.position.lerpVectors(start.position, rest.position, k).addScaledVector(UP, f.arc * 4 * k * (1 - k));
    this.quaternion.slerpQuaternions(start.quaternion, rest.quaternion, k);
    if (f.spin) this.quaternion.multiply(twist.setFromAxisAngle(LOCAL_Y, f.spin * Math.PI * 2 * (1 - k)));
    this.scale = start.scale + (rest.scale - start.scale) * k;
    this.thickness = start.thickness + (rest.thickness - start.thickness) * k;
    if (k > 0.5) this.held = this.restHeld;
    if (linear < 1) return;
    this.flight = null;
    this.copy(rest);
    f.onLand?.();
  }
}

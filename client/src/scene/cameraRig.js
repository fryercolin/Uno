// Moves the real camera: a slow orbit for the menu, the framed table pose in play, plus kicks and sways.
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';

const { lerp } = MathUtils;
const MENU_RADIUS = 10.6;
const TRAVEL_SECONDS = 1.3;
/** On wide screens the menu panel covers the left, so the table is framed right of centre. */
const MENU_SHIFT = 0.13;
const ease = (k) => k * k * k * (k * (k * 6 - 15) + 10);
const lookAt = new PerspectiveCamera();

export class CameraRig {
  constructor(layout) {
    this.layout = layout;
    this.camera = new PerspectiveCamera(42, 1, 0.1, 400);
    this.menu = 1; // 1 = orbiting the menu table, 0 = at the player's seat
    this.goal = 1;
    this.orbit = 0.55;
    this.shake = 0;
    this.sway = 0;
    this.lens = '';
    this.offset = new Vector3();
    this.position = new Vector3();
    this.quaternion = new Quaternion();
  }

  setMode(mode, instant) {
    this.goal = mode === 'menu' ? 1 : 0;
    if (instant) this.menu = this.goal;
  }

  /** A short jolt, for draw cards landing. */
  kick(strength) { this.shake = Math.min(1, Math.max(this.shake, strength)); }

  celebrate() { this.sway = 1; }

  update(dt, t, { reduced }) {
    const { camera, layout } = this;
    const framed = layout.camera;
    const step = dt / (reduced ? 0.01 : TRAVEL_SECONDS);
    this.menu += Math.sign(this.goal - this.menu) * Math.min(step, Math.abs(this.goal - this.menu));
    this.orbit += dt * (reduced ? 0 : 0.075) * (0.25 + this.menu);

    this.position.copy(framed.position);
    this.quaternion.copy(framed.quaternion);
    let fov = framed.fov;
    let shift = 0;
    if (this.menu > 0) {
      const k = ease(this.menu);
      shift = -MENU_SHIFT * layout.wide * k;
      const tall = 1 - layout.wide;
      const radius = MENU_RADIUS * lerp(1, 1.12, tall);
      const height = 4.9 + Math.sin(this.orbit * 1.7) * 1.1;
      lookAt.position.set(Math.sin(this.orbit) * radius, height, Math.cos(this.orbit) * radius);
      lookAt.lookAt(0, 0.75, 0);
      this.position.lerp(lookAt.position, k);
      this.quaternion.slerp(lookAt.quaternion, k);
      fov = lerp(fov, lerp(42, 62, tall), k);
    }

    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.sway = Math.max(0, this.sway - dt * 0.4);
    if (!reduced && (this.shake > 0 || this.sway > 0)) {
      const jolt = this.shake ** 2 * 0.16;
      this.offset.set(Math.sin(t * 71) * jolt, Math.sin(t * 83 + 1) * jolt - jolt * 0.6, 0);
      this.offset.x += Math.sin(this.sway * Math.PI) * 0.35;
      this.offset.z -= Math.sin(this.sway * Math.PI) * 0.5;
      this.position.add(this.offset.applyQuaternion(this.quaternion));
    }

    camera.position.copy(this.position);
    camera.quaternion.copy(this.quaternion);
    if (this.lens !== `${fov} ${shift} ${layout.width} ${layout.height}`) {
      this.lens = `${fov} ${shift} ${layout.width} ${layout.height}`;
      camera.fov = fov;
      camera.aspect = framed.aspect;
      if (shift) camera.setViewOffset(layout.width, layout.height, shift * layout.width, 0, layout.width, layout.height);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  get travelling() { return this.menu !== this.goal; }
}

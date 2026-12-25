// The avatars round the table and the highlights over them.
import { Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { buildAvatar } from './avatars.js';
import { damp } from './motion.js';
import { createArrowGeometry } from './indicators.js';

const spot = new Vector3();

export class Seats {
  constructor(scene, layout) {
    this.scene = scene;
    this.layout = layout;
    /** @type {Map<string, { avatar, avatarId: string, angle: number, grown: number, marker: Mesh }>} */
    this.seats = new Map();
    this.markerGeometry = createArrowGeometry();
    this.markerMaterial = new MeshStandardMaterial({ color: '#ffffff', emissive: '#ffd34d', emissiveIntensity: 0.9, roughness: 0.4 });
    this.targets = null;
    this.activeId = null;
    /** Avatars shrinking away after their player left. */
    this.leaving = [];
  }

  /** @param {{ id: string, avatar: string }[]} list everyone but you */
  set(list) {
    for (const [id, seat] of this.seats) {
      if (list.some((s) => s.id === id && s.avatar === seat.avatarId)) continue;
      this.leaving.push(this.seats.get(id));
      this.seats.delete(id);
    }
    for (const { id, avatar: avatarId } of list) {
      if (this.seats.has(id)) continue;
      const avatar = buildAvatar(avatarId);
      const marker = new Mesh(this.markerGeometry, this.markerMaterial);
      marker.visible = false;
      this.scene.add(avatar.group, marker);
      this.seats.set(id, { avatar, avatarId, marker, angle: null, grown: 0 });
      avatar.setActive(id === this.activeId);
    }
  }

  #discard({ avatar, marker }) {
    avatar.group.removeFromParent();
    marker.removeFromParent();
    avatar.dispose();
  }

  setActive(id) {
    this.activeId = id;
    for (const [seatId, { avatar }] of this.seats) avatar.setActive(seatId === id);
  }

  setTargets(ids) { this.targets = ids; }

  react(id, emote) { this.seats.get(id)?.avatar.react(emote); }

  headOf(id, target = new Vector3()) {
    const seat = this.seats.get(id);
    if (!seat) return null;
    return target.copy(seat.avatar.group.position).setY(seat.avatar.group.position.y + seat.avatar.headY);
  }

  update(dt, t, { reduced }) {
    for (const [id, seat] of this.seats) {
      const { avatar, marker } = seat;
      const { group } = avatar;
      const goal = this.layout.seatOf(id)?.angle ?? 0;
      seat.angle = seat.angle === null || reduced ? goal : seat.angle + (goal - seat.angle) * damp(7, dt);
      seat.grown = reduced ? 1 : Math.min(1, seat.grown + dt * 2.6);
      this.layout.seatPosition(seat.angle, spot);
      group.position.copy(spot);
      group.rotation.y = -seat.angle * 0.8;
      const k = seat.grown - 1;
      group.scale.setScalar(Math.max(0.001, 1 + 2.2 * k ** 3 + 1.2 * k ** 2));
      avatar.update(dt, t);
      marker.visible = Boolean(this.targets?.includes(id));
      if (marker.visible) {
        marker.position.set(spot.x, spot.y + avatar.headY + 0.75 + (reduced ? 0 : Math.abs(Math.sin(t * 5)) * 0.22), spot.z);
        marker.rotation.set(0, reduced ? 0 : t * 2, Math.PI);
        marker.scale.setScalar(1.15);
      }
    }
    this.leaving = this.leaving.filter((seat) => {
      seat.grown = reduced ? 0 : seat.grown - dt * 5;
      seat.avatar.group.scale.setScalar(Math.max(0.001, seat.grown));
      seat.marker.visible = false;
      if (seat.grown <= 0) this.#discard(seat);
      return seat.grown > 0;
    });
  }

  dispose() {
    for (const seat of [...this.seats.values(), ...this.leaving]) this.#discard(seat);
    this.seats.clear();
    this.leaving = [];
    this.markerGeometry.dispose();
    this.markerMaterial.dispose();
  }
}

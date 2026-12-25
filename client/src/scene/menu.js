// The idle table behind the menu: cards drifting in two slow rings above it.
import { Euler, Quaternion } from 'three';
import { SUIT_IDS } from '@shared/cards.js';
import { faceIndex } from './atlas.js';
import { CardBody, damp } from './motion.js';

const SHOWN = [
  { kind: 'num', value: 7 }, { kind: 'skip', value: null }, { kind: 'num', value: 3 }, { kind: 'plus2', value: null },
  { kind: 'num', value: 0 }, { kind: 'flip', value: null }, { kind: 'num', value: 9 }, { kind: 'num', value: 5 },
];
const euler = new Euler();
const turn = new Quaternion();

export class MenuCards {
  constructor() {
    const suited = SHOWN.map((card, i) => ({ ...card, suit: SUIT_IDS[(i * 3 + (i >> 2)) % 4] }));
    const faces = [...suited.slice(0, 5), { suit: null, kind: 'prism', value: null }, ...suited.slice(5), { suit: null, kind: 'prism4', value: null }];
    this.cards = faces.map((face, i) => {
      const upper = i % 2 === 0;
      const card = new CardBody({ face: faceIndex(face) });
      return Object.assign(card, { ring: upper ? 1 : 0, at: (i / faces.length) * Math.PI * 2, seed: i * 1.7 });
    });
    this.presence = 0;
    this.shown = false;
  }

  update(dt, t, { reduced }) {
    this.presence += ((this.shown ? 1 : 0) - this.presence) * damp(this.shown ? 3 : 7, dt);
    if (this.presence < 0.005) return;
    const time = reduced ? 0 : t;
    for (const card of this.cards) {
      const a = card.at + time * (card.ring ? 0.16 : -0.11);
      const radius = (card.ring ? 1.75 : 2.75) + Math.sin(time * 0.5 + card.seed) * 0.16;
      const y = (card.ring ? 2.15 : 1.1) + Math.sin(time * 0.9 + card.seed) * 0.16;
      card.position.set(Math.sin(a) * radius, y * this.presence, Math.cos(a) * radius);
      euler.set(-0.22 + Math.sin(time * 0.7 + card.seed) * 0.14, a, Math.sin(time * 0.6 + card.seed * 2) * 0.22, 'YXZ');
      card.quaternion.setFromEuler(euler);
      if (card.ring === 0) card.quaternion.multiply(turn.setFromAxisAngle(UP, Math.sin(time * 0.35 + card.seed) * 0.5));
      card.scale = 1.02 * this.presence;
    }
  }

  draw(renderer) {
    if (this.presence < 0.005) return;
    for (const card of this.cards) renderer.draw(card);
  }
}

const UP = { x: 0, y: 1, z: 0 };

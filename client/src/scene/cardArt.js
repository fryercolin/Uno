// The shared card composition: index in two corners, a big suit emblem carrying the value, and a suit
// "landscape" along the bottom. Skins (skins.js) decide how each part is rendered.
import { SUITS } from '@shared/cards.js';
import { drawFlip, drawGem, drawSkip, drawText } from './symbols.js';
import { traceShape } from './shapes.js';

/** Card art is drawn in units where the card is 100 wide. */
export const ART_W = 100;
export const ART_H = (1.34 / 0.92) * ART_W;
export const CENTER = { x: ART_W / 2, y: ART_H / 2 };

/**
 * A pen draws on the colour canvas and, for foil and glow, on the matching effects canvas.
 * Effects channels: red = foil, green = self-lit glow.
 */
export class Pen {
  constructor(color, effects) {
    this.color = color;
    this.effects = effects;
  }

  foil(draw) { this.#effect('#ff0000', draw); }
  glow(draw, strength = 1) { this.#effect(`rgb(0,${Math.round(strength * 255)},0)`, draw); }
  /** Blanks foil and glow under something drawn over them. */
  matte(draw) { this.#effect('#000000', draw, 'source-over'); }

  #effect(ink, draw, mode = 'lighter') {
    const fx = this.effects;
    fx.save();
    fx.globalCompositeOperation = mode;
    fx.fillStyle = fx.strokeStyle = ink;
    fx.lineJoin = fx.lineCap = 'round';
    draw(fx);
    fx.restore();
  }
}

export function roundRect(ctx, inset, radius) {
  ctx.beginPath();
  ctx.roundRect(inset, inset, ART_W - inset * 2, ART_H - inset * 2, radius);
}

/** Rectangle with stepped or cut corners. `cut` is the corner size; `stepped` gives the deco look. */
export function cutRect(ctx, inset, cut, stepped) {
  const [l, t, r, b] = [inset, inset, ART_W - inset, ART_H - inset];
  const corner = (x, y, dx, dy, first) => {
    const a = [x + dx * cut, y];
    const c = [x, y + dy * cut];
    const mid = [x + dx * cut, y + dy * cut];
    const list = first ? [c, ...(stepped ? [mid] : []), a] : [a, ...(stepped ? [mid] : []), c];
    return list;
  };
  const points = [
    ...corner(l, t, 1, 1, true), ...corner(r, t, -1, 1, false),
    ...corner(r, b, -1, -1, true), ...corner(l, b, 1, -1, false),
  ];
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
  ctx.closePath();
}

const HORIZONS = {
  ember(ctx, y, a, shift) {
    for (let x = -30 + shift; x < 130; x += 21) {
      ctx.bezierCurveTo(x + 2, y + a * 0.5, x + 11, y + a * 0.1, x + 8, y - a);
      ctx.bezierCurveTo(x + 19, y - a * 0.35, x + 20, y + a * 0.3, x + 21, y + a * 0.45);
    }
  },
  tide(ctx, y, a, shift) {
    for (let x = -30 + shift; x < 130; x += 26) {
      ctx.bezierCurveTo(x + 6, y + a * 0.5, x + 11, y - a * 0.8, x + 20, y - a * 0.75);
      ctx.bezierCurveTo(x + 27, y - a * 0.7, x + 28, y - a * 0.1, x + 23, y - a * 0.05);
      ctx.bezierCurveTo(x + 21, y + a * 0.3, x + 24, y + a * 0.5, x + 26, y + a * 0.5);
    }
  },
  dusk(ctx, y, a, shift) {
    for (let x = -30 + shift * 2; x < 130; x += 52) {
      ctx.bezierCurveTo(x + 14, y + a * 0.5, x + 14, y - a * 0.8, x + 26, y - a * 0.8);
      ctx.bezierCurveTo(x + 38, y - a * 0.8, x + 38, y + a * 0.5, x + 52, y + a * 0.5);
    }
  },
  volt(ctx, y, a, shift) {
    for (let x = -30 + shift; x < 130; x += 24) {
      ctx.lineTo(x + 9, y - a * 0.9);
      ctx.lineTo(x + 13, y - a * 0.05);
      ctx.lineTo(x + 18, y - a * 0.35);
      ctx.lineTo(x + 24, y + a * 0.5);
    }
  },
};

/** The suit's skyline at height y: flames, breakers, hills or jagged peaks. Closed below the card. */
export function traceHorizon(ctx, suit, y, amplitude, shift = 0) {
  ctx.beginPath();
  ctx.moveTo(-30 + shift * (suit === 'dusk' ? 2 : 1), y + amplitude * 0.5);
  HORIZONS[suit](ctx, y, amplitude, shift);
  ctx.lineTo(140, ART_H + 20);
  ctx.lineTo(-40, ART_H + 20);
  ctx.closePath();
}

/** Runs `draw(ctx, turned)` for the top-left corner and again rotated for the bottom-right one. */
export function inCorners(ctx, draw) {
  for (const turned of [false, true]) {
    ctx.save();
    if (turned) {
      ctx.translate(ART_W, ART_H);
      ctx.rotate(Math.PI);
    }
    draw(ctx, turned);
    ctx.restore();
  }
}

const TEXT = { plus2: '+2', prism4: '+4' };

/** The value or symbol in a corner. `ink` as in drawText. */
export function drawIndex(ctx, card, x, y, size, ink, gemInk) {
  if (card.kind === 'num') {
    drawText(ctx, String(card.value), x, y, size, ink);
    if (card.value === 6 || card.value === 9) underline(ctx, x, y + size * 0.71, size * 0.56, size * 0.11, ink);
  } else if (card.kind === 'skip') drawSkip(ctx, x, y, size * 0.62, ink);
  else if (card.kind === 'flip') drawFlip(ctx, x, y, size * 0.6, ink);
  else if (card.kind === 'prism') drawGem(ctx, x, y, size * 0.66, gemInk);
  else drawText(ctx, TEXT[card.kind], x + size * 0.12, y, size * 0.78, ink);
}

function underline(ctx, x, y, w, h, ink) {
  const bar = (grow, color) => {
    ctx.beginPath();
    ctx.roundRect(x - w / 2 - grow, y - h / 2 - grow, w + grow * 2, h + grow * 2, h / 2 + grow);
    ctx.fillStyle = color;
    ctx.fill();
  };
  if (ink.outline) bar((ink.width ?? 4) / 2, ink.outline);
  bar(0, ink.fill);
}

/** The big value over the emblem. */
export function drawValue(ctx, card, x, y, size, ink) {
  if (card.kind === 'num') {
    drawText(ctx, String(card.value), x, y, size, ink);
    if (card.value === 6 || card.value === 9) underline(ctx, x, y + size * 0.68, size * 0.5, size * 0.09, ink);
  } else if (card.kind === 'skip') drawSkip(ctx, x, y + size * 0.02, size * 0.56, ink);
  else if (card.kind === 'flip') drawFlip(ctx, x, y, size * 0.56, ink);
  else drawText(ctx, TEXT[card.kind], x, y, size * 0.8, ink);
}

/** Two little cards fanned behind a "+2", so the action reads without the numeral. */
export function traceMiniCards(ctx, count, x, y, w, each) {
  const spread = 0.3;
  for (let i = 0; i < count; i++) {
    const a = (i - (count - 1) / 2) * spread;
    ctx.save();
    ctx.translate(x, y + w * 1.4);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -w * 2.1, w, w * 1.42, w * 0.16);
    each(i);
    ctx.restore();
  }
}

export const suitShape = (ctx, suit, x, y, r) => traceShape(ctx, SUITS[suit].shape, x, y, r);

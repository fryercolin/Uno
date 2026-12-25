// Drawn symbols for the special cards. Shared by all three card skins and by the in-world popups.
import { SUITS, SUIT_IDS } from '@shared/cards.js';
import { traceShape } from './shapes.js';
import { mix } from './color.js';

export const NUMERAL_FONT = '"Bowlby One", "Arial Black", sans-serif';

/**
 * Chunky outlined text centred on (x, y). `size` is roughly the glyph height.
 * @param {{ fill: string, outline?: string, width?: number, drop?: number, rim?: string }} ink
 */
export function drawText(ctx, text, x, y, size, ink) {
  ctx.save();
  ctx.font = `${size * 1.36}px ${NUMERAL_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const m = ctx.measureText(text);
  const by = y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  const bx = x + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
  const { fill, outline, width = size * 0.16, drop = 0, rim } = ink;
  if (rim) {
    ctx.strokeStyle = rim;
    ctx.lineWidth = width * 1.55;
    ctx.strokeText(text, bx, by);
  }
  if (outline) {
    ctx.strokeStyle = ctx.fillStyle = outline;
    ctx.lineWidth = width;
    for (let d = drop; d > 0; d -= 0.8) ctx.strokeText(text, bx, by + d);
    ctx.strokeText(text, bx, by);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, bx, by);
  ctx.restore();
}

/** Strokes `path` twice: a wide outline, then the fill colour on top. */
function inked(ctx, ink, lineWidth, path) {
  const { fill, outline, width = 0, drop = 0 } = ink;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  const pass = (color, w) => {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = lineWidth + w;
    path(ctx, w);
  };
  if (outline) {
    for (let d = drop; d > 0; d -= 0.8) {
      ctx.save();
      ctx.translate(0, d);
      pass(outline, width);
      ctx.restore();
    }
    pass(outline, width);
  }
  pass(fill, 0);
  ctx.restore();
}

function arrowHead(ctx, x, y, angle, r, w) {
  ctx.beginPath();
  for (const [i, a] of [0, 2.2, -2.2].entries()) {
    const px = x + Math.cos(angle + a) * r;
    const py = y + Math.sin(angle + a) * r;
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  if (w) {
    ctx.lineWidth = w;
    ctx.stroke();
  }
}

/** Skip: an arrow hopping over a seated player. */
export function drawSkip(ctx, x, y, r, ink) {
  inked(ctx, ink, r * 0.27, (c, w) => {
    c.beginPath();
    c.ellipse(x - r * 0.06, y + r * 0.3, r * 0.74, r * 0.92, 0, Math.PI * 0.98, Math.PI * 1.83);
    c.stroke();
    arrowHead(c, x + r * 0.68, y + r * 0.2, Math.PI * 0.42, r * 0.42, w);
    c.beginPath();
    c.arc(x - r * 0.06, y + r * 0.12, r * 0.2, 0, Math.PI * 2);
    c.fill();
    if (w) c.lineWidth = w, c.stroke();
    c.beginPath();
    c.arc(x - r * 0.06, y + r * 0.8, r * 0.34, Math.PI, 0);
    c.closePath();
    c.fill();
    if (w) c.lineWidth = w, c.stroke();
  });
}

/** Flip: two arrows chasing each other round a pivot. */
export function drawFlip(ctx, x, y, r, ink) {
  inked(ctx, ink, r * 0.27, (c, w) => {
    for (const turn of [0, Math.PI]) {
      c.beginPath();
      c.arc(x, y, r * 0.72, turn + 0.3, turn + 2.25);
      c.stroke();
    }
    for (const turn of [0, Math.PI]) {
      const a = turn + 2.5;
      arrowHead(c, x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, a + Math.PI / 2, r * 0.44, w);
    }
    c.beginPath();
    c.arc(x, y, r * 0.17, 0, Math.PI * 2);
    c.fill();
    if (w) c.lineWidth = w, c.stroke();
  });
}

const GEM = [[0, -1], [0.78, -0.48], [0.78, 0.42], [0, 1], [-0.78, 0.42], [-0.78, -0.48]];
const GEM_FACETS = [
  { suit: 'ember', points: [5, 0], tint: 0.12 },
  { suit: 'tide', points: [0, 1, 2], tint: 0 },
  { suit: 'dusk', points: [2, 3], tint: 0 },
  { suit: 'volt', points: [3, 4, 5], tint: 0.08 },
];

/**
 * Prism: a cut crystal whose four facets are the four suits.
 * @param {{ outline: string, width: number, shapes?: string, shine?: string, drop?: number, facet?: (suit) => string }} ink
 */
export function drawGem(ctx, x, y, r, ink) {
  const at = ([gx, gy]) => [x + gx * r, y + gy * r];
  const poly = (points) => {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.closePath();
  };
  const center = at([0, -0.03]);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = ink.outline;
  ctx.lineWidth = ink.width * 2;
  for (let d = ink.drop ?? 0; d >= 0; d -= 0.8) {
    ctx.save();
    ctx.translate(0, d);
    poly(GEM.map(at));
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
  for (const { suit, points, tint } of GEM_FACETS) {
    poly([center, ...points.map((i) => at(GEM[i]))]);
    ctx.fillStyle = ink.facet?.(suit) ?? mix(SUITS[suit].color, '#ffffff', tint);
    ctx.fill();
  }
  if (ink.shine) {
    ctx.strokeStyle = ink.shine;
    ctx.lineWidth = r * 0.05;
    for (const i of [0, 2, 3, 5]) {
      ctx.beginPath();
      ctx.moveTo(...center);
      ctx.lineTo(...at(GEM[i]));
      ctx.stroke();
    }
  }
  if (ink.shapes) {
    const spots = { ember: [-0.38, -0.42], tide: [0.44, -0.12], dusk: [0.36, 0.46], volt: [-0.44, 0.18] };
    for (const suit of SUIT_IDS) {
      traceShape(ctx, SUITS[suit].shape, ...at(spots[suit]), r * 0.2);
      ctx.fillStyle = ink.shapes;
      ctx.fill();
    }
  }
  ctx.restore();
}

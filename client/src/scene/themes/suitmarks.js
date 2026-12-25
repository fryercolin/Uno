// The four suit emblems placed around a table top, for each theme to paint in its own material.
import { traceShape } from '../shapes.js';

export const SUIT_SHAPES = ['flame', 'wave', 'crescent', 'bolt'];

/** Draws the four marks at the diagonals of a square canvas; `paint(g, shape)` fills or strokes the current path. */
export function suitMarks(g, size, radius, r, paint) {
  SUIT_SHAPES.forEach((shape, i) => {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    g.save();
    g.translate(size / 2 + Math.cos(a) * radius, size / 2 + Math.sin(a) * radius);
    g.rotate(a - Math.PI / 2);
    traceShape(g, shape, 0, 0, r * 0.9);
    paint(g, shape);
    g.restore();
  });
}

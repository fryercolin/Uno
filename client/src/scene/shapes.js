// Draws the suit emblems as canvas art and as extruded 3D meshes.
import { Shape } from 'three';
import { OUTLINES } from './outlines.js';

function replay(target, commands, x, y, sx, sy) {
  for (const [op, ...n] of commands) {
    const p = n.map((v, i) => (i % 2 ? y + v * sy : x + v * sx));
    if (op === 'M') target.moveTo(p[0], p[1]);
    else if (op === 'L') target.lineTo(p[0], p[1]);
    else target.bezierCurveTo(...p);
  }
}

/** Begins a path of the emblem on a 2D context. */
export function traceShape(ctx, name, x, y, r) {
  ctx.beginPath();
  replay(ctx, OUTLINES[name], x, y, r, r);
  ctx.closePath();
}

/** The emblem as a THREE.Shape of the given radius, y up. */
export function threeShape(name, r = 1) {
  const shape = new Shape();
  replay(shape, OUTLINES[name], 0, 0, r, -r);
  return shape;
}

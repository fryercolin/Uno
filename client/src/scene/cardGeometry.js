import { BufferAttribute, BufferGeometry } from 'three';

export const CARD_W = 0.92;
export const CARD_H = 1.34;
export const CARD_T = 0.03;
const RADIUS = 0.085;
const BEVEL = 0.009;
const CORNER_STEPS = 7;

/** Outline of the rounded card, counter-clockwise seen from the front, with outward normals. */
function outline() {
  const points = [];
  const corners = [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]];
  for (const [sx, sy, quarter] of corners) {
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const a = (quarter + i / CORNER_STEPS) * (Math.PI / 2);
      const [nx, ny] = [Math.cos(a), Math.sin(a)];
      points.push({ nx, ny, x: sx * (CARD_W / 2 - RADIUS) + nx * RADIUS, y: sy * (CARD_H / 2 - RADIUS) + ny * RADIUS });
    }
  }
  return points;
}

/**
 * A rounded, bevelled card centred on the origin with its face towards +z.
 * The `side` attribute is 0 on the face, 1 on the back and 2 on the rim; uv covers the card's rectangle.
 */
export function createCardGeometry() {
  const position = [];
  const normal = [];
  const uv = [];
  const side = [];
  const index = [];
  const vertex = (x, y, z, n, s) => {
    position.push(x, y, z);
    normal.push(...n);
    uv.push(x / CARD_W + 0.5, y / CARD_H + 0.5);
    side.push(s);
    return side.length - 1;
  };
  const ring = outline();
  const next = (i) => (i + 1) % ring.length;
  const h = CARD_T / 2;

  for (const [z, s] of [[h, 0], [-h, 1]]) {
    const n = [0, 0, z > 0 ? 1 : -1];
    const center = vertex(0, 0, z, n, s);
    const rim = ring.map((p) => vertex(p.x - p.nx * BEVEL, p.y - p.ny * BEVEL, z, n, s));
    rim.forEach((v, i) => index.push(center, ...(z > 0 ? [v, rim[next(i)]] : [rim[next(i)], v])));
  }

  const slope = Math.SQRT1_2;
  const profile = [
    [BEVEL, h, slope, slope],
    [0, h - BEVEL, 1, 0.25],
    [0, -h + BEVEL, 1, -0.25],
    [BEVEL, -h, slope, -slope],
  ].map(([inset, z, out, nz]) => ring.map((p) =>
    vertex(p.x - p.nx * inset, p.y - p.ny * inset, z, [p.nx * out, p.ny * out, nz], 2)));
  for (let band = 0; band < profile.length - 1; band++) {
    const [front, back] = [profile[band], profile[band + 1]];
    ring.forEach((_, i) => {
      const j = next(i);
      index.push(front[i], back[i], back[j], front[i], back[j], front[j]);
    });
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('side', new BufferAttribute(new Float32Array(side), 1));
  geometry.setIndex(index);
  return geometry;
}

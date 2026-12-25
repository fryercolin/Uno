// Every card face plus the back, drawn once into one texture so all cards share a single material.
import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { SUIT_IDS } from '@shared/cards.js';
import { ART_H, ART_W, Pen } from './cardArt.js';
import { SKINS, paintFace } from './skins.js';

const FACES = [
  null, // the card back
  ...SUIT_IDS.flatMap((suit) => [
    ...Array.from({ length: 10 }, (_, value) => ({ suit, kind: 'num', value })),
    ...['skip', 'flip', 'plus2'].map((kind) => ({ suit, kind, value: null })),
  ]),
  { suit: null, kind: 'prism', value: null },
  { suit: null, kind: 'prism4', value: null },
];
const keyOf = (card) => (card ? `${card.suit}:${card.kind}:${card.value ?? ''}` : 'back');
const INDEX = new Map(FACES.map((card, i) => [keyOf(card), i]));

export const BACK = 0;
export const faceIndex = (card) => INDEX.get(keyOf(card));

export const COLUMNS = 8;
const ROWS = Math.ceil(FACES.length / COLUMNS);
const PAD = 8;
const FACE_WIDTH = { low: 256, medium: 384, high: 432 };
const SLICE_MS = 9;

const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height });
const breathe = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Draws the atlas in short slices so a live theme change never stalls the frame loop.
 * Resolves to null when `cancelled()` turns true.
 */
export async function buildAtlas({ skinId, quality, maxSize = 4096, anisotropy = 4, cancelled = () => false }) {
  const skin = SKINS[skinId];
  let w = FACE_WIDTH[quality];
  if (ROWS * ((w * ART_H) / ART_W + PAD * 2) > maxSize) w = FACE_WIDTH.medium;
  const h = Math.round((w * ART_H) / ART_W);
  const cell = { w: w + PAD * 2, h: h + PAD * 2 };
  const width = cell.w * COLUMNS;
  const height = cell.h * ROWS;

  const color = canvasOf(width, height);
  const effects = canvasOf(width / 2, height / 2);
  const contexts = [[color.getContext('2d'), 1], [effects.getContext('2d'), 0.5]];
  contexts[1][0].fillRect(0, 0, width, height);
  const pen = new Pen(contexts[0][0], contexts[1][0]);

  let sliceStart = performance.now();
  for (const [i, card] of FACES.entries()) {
    const x = (i % COLUMNS) * cell.w;
    const y = Math.floor(i / COLUMNS) * cell.h;
    for (const [ctx, scale] of contexts) {
      ctx.save();
      ctx.scale(scale, scale);
      ctx.beginPath();
      ctx.rect(x, y, cell.w, cell.h);
      ctx.clip();
      ctx.translate(x + PAD, y + PAD);
      ctx.scale(w / ART_W, h / ART_H);
    }
    paintFace(skin, pen, card);
    for (const [ctx] of contexts) ctx.restore();
    if (performance.now() - sliceStart > SLICE_MS) {
      await breathe();
      if (cancelled()) return null;
      sliceStart = performance.now();
    }
  }

  const texture = (canvas) => Object.assign(new CanvasTexture(canvas), {
    anisotropy, minFilter: LinearMipmapLinearFilter, generateMipmaps: true,
  });
  const map = texture(color);
  map.colorSpace = SRGBColorSpace;
  const fxMap = texture(effects);
  return {
    skin, map, fxMap,
    // cell pitch, face size and padding as fractions of the atlas
    grid: [cell.w / width, cell.h / height, w / width, h / height],
    pad: [PAD / width, PAD / height],
    dispose() {
      map.dispose();
      fxMap.dispose();
    },
  };
}

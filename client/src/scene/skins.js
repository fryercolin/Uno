// The three card skins. Same composition (see cardArt.js), three finishes.
import { SUITS, SUIT_IDS, isPrism } from '@shared/cards.js';
import {
  ART_H, ART_W, CENTER, cutRect, drawIndex, drawValue, inCorners, roundRect, suitShape, traceHorizon, traceMiniCards,
} from './cardArt.js';
import { drawGem } from './symbols.js';
import { alpha, mix } from './color.js';

const BLEED = 6;
const flood = (ctx, style) => {
  ctx.fillStyle = style;
  ctx.fillRect(-BLEED, -BLEED, ART_W + BLEED * 2, ART_H + BLEED * 2);
};
const vertical = (ctx, y0, y1, ...stops) => {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
};
const radial = (ctx, x, y, r, ...stops) => {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
};
const clipped = (ctx, trace, draw) => {
  ctx.save();
  trace();
  ctx.clip();
  draw();
  ctx.restore();
};

/** Four ribbons of light, one per suit, thrown by the prism to the card's corners. */
function traceRays(ctx, paint) {
  const { x, y } = CENTER;
  const targets = {
    ember: [[-40, 18], [18, -60]],
    tide: [[82, -60], [140, 18]],
    dusk: [[140, ART_H - 18], [82, ART_H + 60]],
    volt: [[18, ART_H + 60], [-40, ART_H - 18]],
  };
  for (const suit of SUIT_IDS) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (const [tx, ty] of targets[suit]) ctx.lineTo(tx, ty);
    ctx.closePath();
    paint(suit);
  }
}

/**
 * The quilter's "tumbling blocks" tiling behind the Tumbledeck card back: every rhombus is a card face
 * caught mid-tumble. `paint(face, column, row)` fills or strokes the current path; face 0 = top, 1 = left, 2 = right.
 */
function tumblingBlocks(ctx, size, paint) {
  const w = size * Math.sqrt(3);
  const cols = Math.ceil(ART_W / w) + 2;
  for (let row = -1; row * size * 1.5 < ART_H + size * 2; row++) {
    for (let col = -1; col < cols; col++) {
      const x = CENTER.x + (col - Math.floor(cols / 2)) * w + (row % 2 ? w / 2 : 0);
      const y = CENTER.y + (row - Math.round(ART_H / size / 3)) * size * 1.5;
      const p = [[0, -1], [0.866, -0.5], [0.866, 0.5], [0, 1], [-0.866, 0.5], [-0.866, -0.5]]
        .map(([px, py]) => [x + px * size, y + py * size]);
      [[5, 0, 1], [4, 5, 3], [3, 1, 2]].forEach(([a, b, c], face) => {
        ctx.beginPath();
        const order = face === 0 ? [p[a], p[b], p[c]] : face === 1 ? [p[5], p[4], p[3]] : [p[3], p[2], p[1]];
        ctx.moveTo(x, y);
        order.forEach((q) => ctx.lineTo(...q));
        ctx.closePath();
        paint(face, col, row);
      });
    }
  }
}

/** Three cards falling end over end: the Tumbledeck mark. */
function tumblingMark(ctx, r, paint) {
  const cards = [[-0.42, -0.3, -0.62], [0.05, 0.02, 0.12], [0.46, 0.36, 0.86]];
  cards.forEach(([dx, dy, angle], i) => {
    ctx.save();
    ctx.translate(CENTER.x + dx * r, CENTER.y + dy * r);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.roundRect(-r * 0.3, -r * 0.43, r * 0.6, r * 0.86, r * 0.1);
    paint(i);
    ctx.restore();
  });
}

// ---------------------------------------------------------------- island: moulded toy plastic

const TOY = { cream: '#fff3dc', plum: '#4a2f6b', navy: '#1d4e6b' };

const island = {
  edge: '#fff0d2',
  pile: '#a89a80',
  playable: '#ffd21f',
  material: { roughness: 0.42, metalness: 0, foil: 0, holo: 0, foilColor: '#ffffff', edgeGlow: 0, selfLight: 0.4, gain: 0.96 },
  paintSuited({ color: ctx }, card) {
    const s = SUITS[card.suit];
    const deep = mix(s.color, s.dark, 0.55);
    flood(ctx, TOY.cream);
    clipped(ctx, () => roundRect(ctx, 5, 8.5), () => {
      ctx.fillStyle = vertical(ctx, 0, ART_H, mix(s.color, s.light, 0.3), s.color, mix(s.color, s.dark, 0.18));
      ctx.fillRect(0, 0, ART_W, ART_H);
      traceHorizon(ctx, card.suit, ART_H - 38, 15, 9);
      ctx.fillStyle = alpha(s.dark, 0.2);
      ctx.fill();
      traceHorizon(ctx, card.suit, ART_H - 22, 13);
      ctx.fillStyle = alpha(s.dark, 0.36);
      ctx.fill();
    });
    const y = CENTER.y - 2;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    for (const [dy, tone] of [[5, alpha(s.dark, 0.45)], [2.5, mix(s.light, s.color, 0.55)], [0, s.light]]) {
      suitShape(ctx, card.suit, CENTER.x, y + dy, 35);
      ctx.fillStyle = ctx.strokeStyle = tone;
      ctx.fill();
      ctx.stroke();
    }
    if (card.kind === 'plus2') {
      traceMiniCards(ctx, 2, CENTER.x, y - 6, 25, () => {
        ctx.fillStyle = TOY.cream;
        ctx.strokeStyle = deep;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fill();
      });
    }
    drawValue(ctx, card, CENTER.x, card.kind === 'plus2' ? y + 14 : y, 46, { fill: '#ffffff', outline: s.dark, width: 7.5, drop: 4 });
    inCorners(ctx, (_, turned) => {
      drawIndex(ctx, card, 19.5, 20.5, 22, { fill: '#ffffff', outline: s.dark, width: 4.6, drop: 1.6 });
      if (turned) return;
      suitShape(ctx, card.suit, 19.5, 46, 7.8);
      ctx.fillStyle = ctx.strokeStyle = s.dark;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.fillStyle = TOY.cream;
      ctx.fill();
    });
    this.gloss(ctx);
  },
  paintPrism({ color: ctx }, card) {
    flood(ctx, TOY.cream);
    clipped(ctx, () => roundRect(ctx, 5, 8.5), () => {
      ctx.fillStyle = vertical(ctx, 0, ART_H, '#6b4a93', TOY.plum);
      ctx.fillRect(0, 0, ART_W, ART_H);
      traceRays(ctx, (suit) => {
        ctx.fillStyle = SUITS[suit].color;
        ctx.fill();
      });
      ctx.fillStyle = radial(ctx, CENTER.x, CENTER.y, 62, alpha('#ffffff', 0.55), alpha('#ffffff', 0));
      ctx.fillRect(0, 0, ART_W, ART_H);
    });
    drawGem(ctx, CENTER.x, CENTER.y - 1, 36, { outline: '#ffffff', width: 3.4, shapes: '#ffffff', shine: alpha('#ffffff', 0.75), drop: 4 });
    const ink = { fill: '#ffffff', outline: TOY.plum, width: 4.6, drop: 1.6 };
    if (card.kind === 'prism4') drawValue(ctx, card, CENTER.x, CENTER.y, 45, { ...ink, width: 8, drop: 4 });
    inCorners(ctx, () => drawIndex(ctx, card, 19.5, 21, 22, ink, { outline: TOY.plum, width: 2.6 }));
    this.gloss(ctx);
  },
  gloss(ctx) {
    clipped(ctx, () => roundRect(ctx, 5, 8.5), () => {
      ctx.fillStyle = alpha('#ffffff', 0.13);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ART_W, 0);
      ctx.lineTo(ART_W, 10);
      ctx.quadraticCurveTo(50, 17, 0, 34);
      ctx.closePath();
      ctx.fill();
    });
  },
  paintBack({ color: ctx }) {
    flood(ctx, TOY.cream);
    clipped(ctx, () => roundRect(ctx, 5, 8.5), () => {
      tumblingBlocks(ctx, 13.5, (face) => {
        ctx.fillStyle = ['#7fd6e8', '#2f86ab', '#4fb0cf'][face];
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 0.4;
        ctx.fill();
        ctx.stroke();
      });
    });
    ctx.beginPath();
    ctx.arc(CENTER.x, CENTER.y, 29, 0, Math.PI * 2);
    ctx.fillStyle = TOY.navy;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = TOY.cream;
    ctx.stroke();
    tumblingMark(ctx, 25, (i) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = TOY.navy;
      ctx.stroke();
      ctx.fillStyle = ['#ff8a5c', TOY.cream, '#7fd6e8'][i];
      ctx.fill();
    });
  },
};

// ---------------------------------------------------------------- lounge: engraved, foil-stamped

const GILT = { gold: '#e8bf6a', pale: '#ffe9b8', cream: '#fff4dc', ink: '#170d12' };

const lounge = {
  edge: '#d8ac57',
  pile: '#5d3c1c',
  playable: '#fff6e0',
  material: { roughness: 0.38, metalness: 0.05, foil: 1, holo: 0, foilColor: '#ffd98a', edgeGlow: 0, selfLight: 0.36, gain: 1 },
  frame(pen) {
    const draw = (ctx) => {
      ctx.lineWidth = 1.5;
      cutRect(ctx, 4.4, 6.5, true);
      ctx.stroke();
      ctx.lineWidth = 0.6;
      cutRect(ctx, 7, 6.5, true);
      ctx.stroke();
    };
    pen.color.strokeStyle = GILT.gold;
    draw(pen.color);
    pen.foil(draw);
  },
  /** Concentric engraved lines above the horizon, like a banknote vignette. */
  engraving(pen, suit, tint) {
    const ctx = pen.color;
    for (let i = 0; i < 7; i++) {
      traceHorizon(ctx, suit, ART_H - 44 + i * 6.4, 14 - i * 0.7, i * 1.3);
      ctx.strokeStyle = alpha(tint, 0.5 - i * 0.05);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  },
  paintSuited(pen, card) {
    const ctx = pen.color;
    const s = SUITS[card.suit];
    const shadow = mix(s.dark, '#0a0508', 0.62);
    flood(ctx, shadow);
    clipped(ctx, () => cutRect(ctx, 7, 6.5, true), () => {
      const rich = mix(s.color, s.dark, 0.3);
      ctx.fillStyle = radial(ctx, CENTER.x, CENTER.y - 6, 88, mix(s.color, s.light, 0.12), rich, mix(s.dark, '#000000', 0.25));
      ctx.fillRect(0, 0, ART_W, ART_H);
      ctx.fillStyle = alpha(s.dark, 0.3);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(CENTER.x, CENTER.y - 6);
        ctx.lineTo(CENTER.x + Math.cos(a) * 140, CENTER.y + Math.sin(a) * 140);
        ctx.lineTo(CENTER.x + Math.cos(a + 0.12) * 140, CENTER.y + Math.sin(a + 0.12) * 140);
        ctx.fill();
      }
      traceHorizon(ctx, card.suit, ART_H - 38, 14);
      ctx.fillStyle = alpha(shadow, 0.6);
      ctx.fill();
      this.engraving(pen, card.suit, GILT.gold);
    });
    this.frame(pen);
    const y = CENTER.y - 3;
    ctx.lineJoin = 'round';
    suitShape(ctx, card.suit, CENTER.x, y, 38);
    ctx.fillStyle = vertical(ctx, y - 38, y + 38, mix(s.color, s.light, 0.25), mix(s.color, s.dark, 0.5));
    ctx.fill();
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = shadow;
    ctx.stroke();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = GILT.pale;
    ctx.stroke();
    pen.foil((fx) => {
      suitShape(fx, card.suit, CENTER.x, y, 38);
      fx.lineWidth = 1.7;
      fx.stroke();
    });
    if (card.kind === 'plus2') this.miniCards(pen, 2, y - 6, shadow);
    const ink = { fill: GILT.cream, outline: shadow, width: 6 };
    const vy = card.kind === 'plus2' ? y + 14 : y;
    pen.matte((fx) => drawValue(fx, card, CENTER.x, vy, 45, { fill: '#000000', outline: '#000000', width: 9 }));
    drawValue(ctx, card, CENTER.x, vy, 45, { ...ink, rim: GILT.gold });
    inCorners(ctx, (_, turned) => {
      drawIndex(ctx, card, 20.5, 22, 21.5, { fill: GILT.cream, outline: shadow, width: 4.6 });
      if (turned) return;
      suitShape(ctx, card.suit, 20.5, 47, 7.6);
      ctx.strokeStyle = shadow;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = GILT.pale;
      ctx.fill();
    });
    pen.foil((fx) => {
      suitShape(fx, card.suit, 20.5, 47, 7.6);
      fx.fill();
    });
  },
  miniCards(pen, count, y, ink) {
    const ctx = pen.color;
    traceMiniCards(ctx, count, CENTER.x, y, 25, () => {
      ctx.fillStyle = mix(ink, '#ffffff', 0.12);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = GILT.gold;
      ctx.stroke();
    });
    pen.foil((fx) => traceMiniCards(fx, count, CENTER.x, y, 25, () => {
      fx.lineWidth = 1.5;
      fx.stroke();
    }));
  },
  paintPrism(pen, card) {
    const ctx = pen.color;
    flood(ctx, GILT.ink);
    clipped(ctx, () => cutRect(ctx, 7, 6.5, true), () => {
      ctx.fillStyle = '#23141b';
      ctx.fillRect(0, 0, ART_W, ART_H);
      traceRays(ctx, (suit) => {
        ctx.fillStyle = radial(ctx, CENTER.x, CENTER.y, 96, SUITS[suit].color, mix(SUITS[suit].dark, SUITS[suit].color, 0.45), SUITS[suit].dark);
        ctx.fill();
        ctx.strokeStyle = GILT.gold;
        ctx.lineWidth = 1;
        ctx.stroke();
      });
      pen.foil((fx) => clipped(fx, () => cutRect(fx, 7, 6.5, true), () => traceRays(fx, () => {
        fx.lineWidth = 1;
        fx.stroke();
      })));
    });
    this.frame(pen);
    pen.matte((fx) => drawGem(fx, CENTER.x, CENTER.y, 38, { outline: '#000000', width: 2, facet: () => '#000000' }));
    drawGem(ctx, CENTER.x, CENTER.y, 37, { outline: GILT.gold, width: 2.2, shapes: GILT.cream, shine: GILT.pale });
    const ink = { fill: GILT.cream, outline: GILT.ink, width: 4.6 };
    if (card.kind === 'prism4') drawValue(ctx, card, CENTER.x, CENTER.y, 45, { ...ink, width: 7, rim: GILT.gold });
    inCorners(ctx, () => drawIndex(ctx, card, 20.5, 22, 21.5, ink, { outline: GILT.ink, width: 2.6 }));
  },
  paintBack(pen) {
    const ctx = pen.color;
    flood(ctx, '#2a0c1b');
    const blocks = (c, paint) => clipped(c, () => cutRect(c, 7, 6.5, true), () => tumblingBlocks(c, 13.5, paint));
    blocks(ctx, (face) => {
      ctx.fillStyle = ['#7c2746', '#3d1026', '#571a34'][face];
      ctx.fill();
      ctx.strokeStyle = GILT.gold;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    });
    pen.foil((fx) => blocks(fx, () => {
      fx.lineWidth = 0.7;
      fx.stroke();
    }));
    const disc = (c, r) => {
      c.beginPath();
      c.arc(CENTER.x, CENTER.y, r, 0, Math.PI * 2);
    };
    pen.matte((fx) => { disc(fx, 30); fx.fill(); });
    disc(ctx, 29);
    ctx.fillStyle = '#2a0c1b';
    ctx.fill();
    for (const [r, w] of [[29, 1.8], [25.6, 0.7]]) {
      disc(ctx, r);
      ctx.strokeStyle = GILT.gold;
      ctx.lineWidth = w;
      ctx.stroke();
      pen.foil((fx) => { disc(fx, r); fx.lineWidth = w; fx.stroke(); });
    }
    tumblingMark(ctx, 22, (i) => {
      ctx.strokeStyle = '#2a0c1b';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.fillStyle = [GILT.gold, GILT.pale, GILT.gold][i];
      ctx.fill();
    });
    pen.foil((fx) => tumblingMark(fx, 22, () => fx.fill()));
    this.frame(pen);
  },
};

// ---------------------------------------------------------------- station: etched glass and light

const VOID = { deep: '#050914', glass: '#0d1a33', line: '#6fe9ff', pale: '#eafcff' };

const station = {
  edge: '#59dfff',
  pile: '#0d2140',
  playable: '#eafcff',
  material: { roughness: 0.22, metalness: 0.1, foil: 0, holo: 1, foilColor: '#9fefff', edgeGlow: 1.1, selfLight: 0.5, gain: 1 },
  /** A neon tube: wide faint strokes under a bright core, mirrored to the glow channel. */
  neon(pen, color, width, trace) {
    const ctx = pen.color;
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const [w, a] of [[5, 0.1], [3.2, 0.16], [2, 0.3], [1, 1]]) {
      trace(ctx);
      ctx.lineWidth = width * w;
      ctx.strokeStyle = alpha(color, a);
      ctx.stroke();
    }
    pen.glow((fx) => {
      trace(fx);
      fx.lineWidth = width;
      fx.stroke();
    }, 0.9);
  },
  glass(pen, tints) {
    const ctx = pen.color;
    flood(ctx, vertical(ctx, 0, ART_H, VOID.glass, VOID.deep));
    for (const [tint, x, y, r, a] of tints) {
      ctx.fillStyle = radial(ctx, x, y, r, alpha(tint, a), alpha(tint, a * 0.35), alpha(tint, 0));
      ctx.fillRect(0, 0, ART_W, ART_H);
    }
    ctx.strokeStyle = alpha(VOID.line, 0.07);
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let y = 3; y < ART_H; y += 3.2) ctx.moveTo(0, y), ctx.lineTo(ART_W, y);
    ctx.stroke();
  },
  brackets(pen, color) {
    this.neon(pen, color, 1.25, (c) => cutRect(c, 4.6, 8, false));
  },
  paintSuited(pen, card) {
    const ctx = pen.color;
    const s = SUITS[card.suit];
    const lit = mix(s.color, s.light, 0.25);
    this.glass(pen, [[s.color, CENTER.x, CENTER.y, 92, 0.62], [s.color, CENTER.x, ART_H, 70, 0.45]]);
    clipped(ctx, () => cutRect(ctx, 4.6, 8, false), () => {
      for (let i = 0; i < 4; i++) {
        traceHorizon(ctx, card.suit, ART_H - 40 + i * 9, 14 - i, i * 2);
        ctx.fillStyle = alpha(VOID.deep, 0.22);
        ctx.fill();
        ctx.strokeStyle = alpha(lit, 0.62 - i * 0.12);
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    });
    pen.glow((fx) => clipped(fx, () => cutRect(fx, 4.6, 8, false), () => {
      traceHorizon(fx, card.suit, ART_H - 40, 14, 0);
      fx.lineWidth = 0.9;
      fx.stroke();
    }), 0.5);
    this.brackets(pen, s.color);
    const y = CENTER.y - 3;
    suitShape(ctx, card.suit, CENTER.x, y, 37);
    ctx.fillStyle = alpha(s.color, 0.3);
    ctx.fill();
    this.neon(pen, lit, 1.7, (c) => suitShape(c, card.suit, CENTER.x, y, 37));
    if (card.kind === 'plus2') {
      const mini = (c) => traceMiniCards(c, 2, CENTER.x, y - 6, 25, () => {
        if (c === ctx) {
          c.fillStyle = mix(VOID.deep, s.dark, 0.5);
          c.fill();
          c.strokeStyle = s.light;
        }
        c.lineWidth = 1.4;
        c.stroke();
      });
      mini(ctx);
      pen.glow(mini, 0.7);
    }
    const vy = card.kind === 'plus2' ? y + 14 : y;
    const dark = mix(VOID.deep, s.dark, 0.35);
    pen.matte((fx) => drawValue(fx, card, CENTER.x, vy, 45, { fill: '#000000', outline: '#000000', width: 8 }));
    drawValue(ctx, card, CENTER.x, vy, 45, { fill: mix(s.light, '#ffffff', 0.55), outline: dark, width: 7, rim: alpha(lit, 0.85) });
    inCorners(ctx, (_, turned) => {
      drawIndex(ctx, card, 19.5, 21, 22, { fill: mix(s.light, '#ffffff', 0.45), outline: dark, width: 4.6 });
      if (turned) return;
      suitShape(ctx, card.suit, 19.5, 46.2, 7.8);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.fillStyle = lit;
      ctx.fill();
    });
    pen.glow((fx) => {
      suitShape(fx, card.suit, 19.5, 46.2, 7.8);
      fx.fill();
    }, 0.45);
  },
  paintPrism(pen, card) {
    const ctx = pen.color;
    const corners = { ember: [0, 0], tide: [ART_W, 0], dusk: [ART_W, ART_H], volt: [0, ART_H] };
    this.glass(pen, SUIT_IDS.map((id) => [SUITS[id].color, ...corners[id], 82, 0.8]));
    clipped(ctx, () => cutRect(ctx, 4.6, 8, false), () => traceRays(ctx, (suit) => {
      ctx.fillStyle = alpha(SUITS[suit].color, 0.3);
      ctx.fill();
      ctx.strokeStyle = SUITS[suit].color;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }));
    pen.glow((fx) => clipped(fx, () => cutRect(fx, 4.6, 8, false), () => traceRays(fx, () => {
      fx.lineWidth = 1.3;
      fx.stroke();
    })), 0.7);
    this.brackets(pen, VOID.line);
    pen.matte((fx) => drawGem(fx, CENTER.x, CENTER.y, 38, { outline: '#000000', width: 2, facet: () => '#000000' }));
    drawGem(ctx, CENTER.x, CENTER.y, 36, {
      outline: VOID.pale, width: 1.8, shapes: '#ffffff', shine: '#ffffff',
      facet: (suit) => mix(SUITS[suit].color, VOID.deep, 0.22),
    });
    const ink = { fill: '#ffffff', outline: VOID.deep, width: 4.6 };
    if (card.kind === 'prism4') drawValue(ctx, card, CENTER.x, CENTER.y, 45, { ...ink, width: 7.5, rim: VOID.line });
    inCorners(ctx, () => drawIndex(ctx, card, 19.5, 21, 22, ink, { outline: VOID.deep, width: 2.6 }));
  },
  paintBack(pen) {
    const ctx = pen.color;
    this.glass(pen, [['#2b6cff', CENTER.x, CENTER.y, 95, 0.5]]);
    const blocks = (c, paint) => clipped(c, () => cutRect(c, 4.6, 8, false), () => tumblingBlocks(c, 13.5, paint));
    blocks(ctx, (face) => {
      ctx.fillStyle = [alpha('#5fd9ff', 0.3), alpha('#0a1c4a', 0.5), alpha('#2a63d8', 0.32)][face];
      ctx.fill();
      ctx.strokeStyle = alpha(VOID.line, 0.62);
      ctx.lineWidth = 0.65;
      ctx.stroke();
    });
    pen.glow((fx) => blocks(fx, () => {
      fx.lineWidth = 0.6;
      fx.stroke();
    }), 0.3);
    const disc = (c) => {
      c.beginPath();
      c.arc(CENTER.x, CENTER.y, 28, 0, Math.PI * 2);
    };
    pen.matte((fx) => { disc(fx); fx.fill(); });
    disc(ctx);
    ctx.fillStyle = VOID.deep;
    ctx.fill();
    this.neon(pen, VOID.line, 1.6, disc);
    tumblingMark(ctx, 23, (i) => {
      ctx.fillStyle = ['#123b78', '#1b62b8', '#123b78'][i];
      ctx.fill();
      ctx.strokeStyle = [VOID.line, VOID.pale, VOID.line][i];
      ctx.lineWidth = 1.4;
      ctx.stroke();
    });
    pen.glow((fx) => tumblingMark(fx, 23, () => { fx.lineWidth = 1.2; fx.stroke(); }), 0.7);
    this.brackets(pen, VOID.line);
  },
};

export const SKINS = { island, lounge, station };

export function paintFace(skin, pen, card) {
  if (!card) skin.paintBack(pen);
  else if (isPrism(card)) skin.paintPrism(pen, card);
  else skin.paintSuited(pen, card);
}

import { SUIT_IDS } from '@shared/cards.js';

const KIND_ORDER = ['num', 'skip', 'flip', 'plus2', 'prism', 'prism4'];
const rank = (card) => (card.suit ? SUIT_IDS.indexOf(card.suit) : SUIT_IDS.length) * 100
  + KIND_ORDER.indexOf(card.kind) * 10 + (card.value ?? 0);

/** The order your hand is fanned in, left to right: by suit, then value, prisms last. */
export const sortHand = (hand) => [...hand].sort((a, b) => rank(a) - rank(b));

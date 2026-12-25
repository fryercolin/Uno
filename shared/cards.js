// Card, suit, rule and avatar definitions shared by the server and the client.

/** @typedef {'ember'|'tide'|'dusk'|'volt'} Suit */
/** @typedef {'num'|'skip'|'flip'|'plus2'|'prism'|'prism4'} Kind */
/** @typedef {{ id: string, suit: Suit|null, kind: Kind, value: number|null }} Card */

/** Every suit has a colour AND a shape, so the game never relies on colour alone. */
export const SUITS = {
  ember: { id: 'ember', name: 'Ember', color: '#ff6238', dark: '#a82c10', light: '#ffc2a8', shape: 'flame' },
  tide: { id: 'tide', name: 'Tide', color: '#10b3b0', dark: '#075e66', light: '#a5efe6', shape: 'wave' },
  dusk: { id: 'dusk', name: 'Dusk', color: '#8a5cf0', dark: '#43249a', light: '#d5c4ff', shape: 'crescent' },
  volt: { id: 'volt', name: 'Volt', color: '#f4bf26', dark: '#94650a', light: '#ffeaa6', shape: 'bolt' },
};
export const SUIT_IDS = ['ember', 'tide', 'dusk', 'volt'];

export const KINDS = {
  num: { name: 'Number', points: null },
  skip: { name: 'Skip', points: 20 },
  flip: { name: 'Flip', points: 20 },
  plus2: { name: 'Plus Two', points: 20 },
  prism: { name: 'Prism', points: 50 },
  prism4: { name: 'Prism Plus Four', points: 50 },
};

export const HAND_SIZE = 7;
export const MAX_SEATS = 6;
export const MIN_PLAYERS = 2;
export const CATCH_PENALTY = 2;

/** Optional rules the host can switch on. */
export const RULES = {
  stacking: { name: 'Stack draw cards', blurb: 'Answer a draw card with another and pass on the growing total.' },
  jumpIn: { name: 'Jump in', blurb: 'Play an identical card at any time, even out of turn.' },
  sevenZero: { name: 'Swap and rotate', blurb: 'A 7 swaps hands with a player you pick. A 0 passes every hand around.' },
  drawUntilPlayable: { name: 'Draw until playable', blurb: 'Keep drawing until you find a card you can play.' },
};
export const DEFAULT_RULES = { stacking: false, jumpIn: false, sevenZero: false, drawUntilPlayable: false };
export const TURN_SECONDS_CHOICES = [0, 15, 30, 60]; // 0 = no timer
export const DEFAULT_TURN_SECONDS = 30;

export const AVATARS = ['fox', 'owl', 'cat', 'frog', 'bear', 'robot', 'ghost', 'cactus'];
export const BOT_LEVELS = ['easy', 'normal', 'sharp'];
export const EMOTES = ['wave', 'laugh', 'gasp', 'angry', 'clap', 'sleepy'];
export const THEME_IDS = ['island', 'lounge', 'station'];

/** The full 112-card deck: two of each 0-9, skip, flip and plus2 per suit, four of each prism. */
export function buildDeck() {
  /** @type {Card[]} */
  const deck = [];
  const add = (suit, kind, value = null) => deck.push({ id: `c${deck.length}`, suit, kind, value });
  for (const suit of SUIT_IDS) {
    for (let copy = 0; copy < 2; copy++) {
      for (let v = 0; v <= 9; v++) add(suit, 'num', v);
      add(suit, 'skip');
      add(suit, 'flip');
      add(suit, 'plus2');
    }
  }
  for (let i = 0; i < 4; i++) {
    add(null, 'prism');
    add(null, 'prism4');
  }
  return deck;
}

export const isPrism = (card) => card.kind === 'prism' || card.kind === 'prism4';
export const cardPoints = (card) => (card.kind === 'num' ? card.value : KINDS[card.kind].points);

/** Human-readable name, used for aria labels and the game log. */
export function cardName(card) {
  if (isPrism(card)) return KINDS[card.kind].name;
  return `${SUITS[card.suit].name} ${card.kind === 'num' ? card.value : KINDS[card.kind].name}`;
}

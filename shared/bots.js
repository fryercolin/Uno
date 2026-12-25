// Computer players. They only ever see a GameView, exactly like a human client.

import { isPrism, SUIT_IDS } from './cards.js';

export const BOT_NAMES = [
  'Pip', 'Mochi', 'Biscuit', 'Juniper', 'Waffles', 'Sprout', 'Pickle', 'Noodle', 'Clover', 'Bramble',
  'Tofu', 'Marbles', 'Fidget', 'Pebble', 'Quill', 'Zuzu', 'Dumpling', 'Figgy', 'Kazoo', 'Tumbleweed',
];

/** Chance of each habit. `call` applies before going down to one card, `recall` after forgetting to. */
const HABITS = {
  easy: { call: 0.45, recall: 0.3, catch: 0.08, jumpIn: 0.2 },
  normal: { call: 0.85, recall: 0.75, catch: 0.5, jumpIn: 0.65 },
  sharp: { call: 0.98, recall: 0.97, catch: 0.93, jumpIn: 0.95 },
};

/** Below this score a sharp bot would rather draw or pass than play the card. */
const REFUSE_BELOW = -20;
/** With fewer cards than this left to draw, nobody refuses to play, so every round ends. */
const MIN_CARDS_TO_REFUSE = 12;

/** The bot's move on its own turn, or null if it isn't its turn. After a 'call' or 'catch', ask again. */
export function chooseBotAction(view, level, rng = Math.random) {
  const { legal, hand } = view;
  if (!legal.canDraw && !legal.canPass) return null;
  const caught = tryCatch(view, level, rng);
  if (caught) return caught;

  const best = choosePlay(view, level, rng);
  if (!best) return { type: legal.canDraw ? 'draw' : 'pass' };
  if (legal.canCall && hand.length === 2 && rng() < HABITS[level].call) return { type: 'call' };
  return best;
}

/** A call, catch or jump-in the bot wants to make right now, or null. Meant for when it isn't its turn. */
export function botReaction(view, level, rng = Math.random) {
  const habits = HABITS[level];
  const me = view.players.find((p) => p.id === view.you);
  if (me?.vulnerable && view.legal.canCall && rng() < habits.recall) return { type: 'call' };
  const caught = tryCatch(view, level, rng);
  if (caught) return caught;
  const canJumpIn = Object.values(view.legal.plays).some((option) => option.jumpIn);
  return canJumpIn && rng() < habits.jumpIn ? choosePlay(view, level, rng) : null;
}

function tryCatch({ legal }, level, rng) {
  if (!legal.catchable.length || rng() >= HABITS[level].catch) return null;
  return { type: 'catch', targetId: pick(legal.catchable, rng) };
}

/** The play action this level likes best, or null if it has none it wants to make. */
function choosePlay(view, level, rng) {
  const cards = view.hand.filter((card) => view.legal.plays[card.id]);
  if (!cards.length) return null;
  if (level === 'easy') return toAction(view, pick(cards, rng), level, rng);

  const score = level === 'sharp' ? sharpScore : normalScore;
  const [best] = cards
    .map((card) => ({ card, score: score(view, card) + rng() }))
    .sort((a, b) => b.score - a.score);
  const mayRefuse = !view.pendingDraw && view.drawCount + view.discardCount > MIN_CARDS_TO_REFUSE;
  if (level === 'sharp' && mayRefuse && best.score < REFUSE_BELOW) return null;
  return toAction(view, best.card, level, rng);
}

function toAction(view, card, level, rng) {
  const { needsSuit, needsTarget } = view.legal.plays[card.id];
  const action = { type: 'play', cardId: card.id };
  if (needsSuit) action.suit = level === 'easy' ? pick(SUIT_IDS, rng) : strongestSuit(without(view, card), rng);
  if (needsTarget) action.targetId = pickTarget(view, level, rng);
  return action;
}

function pickTarget(view, level, rng) {
  const others = view.players.filter((p) => p.id !== view.you);
  if (level === 'easy') return pick(others, rng).id;
  const smallest = Math.min(...others.map((p) => p.count));
  // A normal bot only sometimes notices who holds the fewest cards.
  const candidates = level === 'sharp' || rng() < 0.5 ? others.filter((p) => p.count === smallest) : others;
  return pick(candidates, rng).id;
}

/** Follow the strongest suit, get rid of action cards early, save prisms for when nothing else fits. */
function normalScore(view, card) {
  if (isPrism(card)) return card.kind === 'prism' ? -6 : -8;
  const support = without(view, card).filter((c) => c.suit === card.suit).length;
  return support * 2 + (card.kind === 'num' ? card.value / 10 : 1.5);
}

function sharpScore(view, card) {
  const rest = without(view, card);
  if (!rest.length) return 1000;
  const { players, direction, rules } = view;
  const seat = players.findIndex((p) => p.id === view.you);
  const countAt = (steps) => players[(seat + steps * direction + players.length * 2) % players.length].count;

  if (rules.sevenZero && card.value === 7) {
    return handTrade(rest.length, Math.min(...players.filter((p) => p.id !== view.you).map((p) => p.count)));
  }
  // A 0 hands over what is left and brings in the hand of whoever plays before us.
  if (rules.sevenZero && card.value === 0) return handTrade(rest.length, countAt(-1));

  let score = normalScore(view, card);
  const nextThreat = threat(countAt(1));
  if (card.kind === 'skip') score += nextThreat;
  if (card.kind === 'plus2') score += nextThreat * 1.5;
  if (card.kind === 'prism4') score += nextThreat * 1.6;
  if (card.kind === 'flip') score += players.length === 2 ? nextThreat : nextThreat - threat(countAt(-1));
  return score;
}

/** How much a player with `count` cards needs stopping. */
const threat = (count) => [0, 9, 5, 2][count] ?? 0;

/** Value of swapping `giving` cards for `getting`: every card counts, and a nearly empty hand counts most. */
const handTrade = (giving, getting) => (giving - getting) * 6 + (threat(getting) - threat(giving));

const without = (view, card) => view.hand.filter((c) => c !== card);

function strongestSuit(cards, rng) {
  const count = (suit) => cards.filter((c) => c.suit === suit).length;
  const most = Math.max(...SUIT_IDS.map(count));
  return pick(SUIT_IDS.filter((suit) => count(suit) === most), rng);
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

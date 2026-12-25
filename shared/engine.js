// The rules of Tumbledeck. Pure: no timers, no I/O, no Node or DOM APIs. See docs/CONTRACT.md.

import { buildDeck, cardPoints, isPrism, CATCH_PENALTY, DEFAULT_RULES, HAND_SIZE, MAX_SEATS, MIN_PLAYERS, SUIT_IDS } from './cards.js';

const MESSAGES = {
  not_your_turn: "It isn't your turn.",
  illegal_card: "You can't play that card right now.",
  need_suit: 'Pick a suit for your prism.',
  need_target: 'Pick a player to swap hands with.',
  bad_action: "You can't do that right now.",
  game_over: 'This round is over.',
};

export class RuleError extends Error {
  constructor(code) {
    super(MESSAGES[code]);
    this.name = 'RuleError';
    this.code = code;
  }
}

/** @param {{ players: {id: string}[], rules?: object, rng?: () => number, firstIndex?: number }} options */
export function createGame({ players, rules, rng = Math.random, firstIndex = 0 }) {
  if (players.length < MIN_PLAYERS || players.length > MAX_SEATS) {
    throw new RangeError(`Tumbledeck needs ${MIN_PLAYERS}-${MAX_SEATS} players, got ${players.length}`);
  }
  const drawPile = shuffle(buildDeck(), rng);
  const hands = players.map(() => []);
  for (let i = 0; i < HAND_SIZE; i++) for (const hand of hands) hand.push(drawPile.pop());
  const [starter] = drawPile.splice(drawPile.findLastIndex((card) => card.kind === 'num'), 1);

  const state = {
    rules: { ...DEFAULT_RULES, ...rules },
    rng,
    phase: 'play',
    direction: 1,
    current: firstIndex % players.length,
    players: players.map(({ id }, seat) => ({ id, hand: hands[seat], called: false, vulnerable: false })),
    drawPile, // the end of each pile is its top
    discard: [starter],
    suit: starter.suit,
    pendingDraw: 0,
    drawnCardId: null,
    winnerId: null,
    points: 0,
  };
  const events = [{ type: 'start', top: starter, firstId: state.players[state.current].id, handSize: HAND_SIZE }];
  beginTurn(state, state.current, events);
  return { state, events };
}

/** Mutates `state` and returns the resulting events. Throws RuleError before mutating anything. */
export function applyAction(state, playerId, action) {
  if (state.phase === 'over') throw new RuleError('game_over');
  const seat = seatOf(state, playerId);
  if (seat < 0) throw new RuleError('bad_action');
  switch (action?.type) {
    case 'play': return play(state, seat, action);
    case 'draw': return draw(state, seat);
    case 'pass': return pass(state, seat);
    case 'call': return call(state, seat);
    case 'catch': return catchOut(state, seat, action.targetId);
    default: throw new RuleError('bad_action');
  }
}

/** Everything `playerId` is allowed to know, and nothing more. */
export function getView(state, playerId) {
  const seat = seatOf(state, playerId);
  const hand = state.players[seat]?.hand ?? [];
  const plays = {};
  for (const card of hand) {
    const option = playOption(state, seat, card);
    if (option) plays[card.id] = option;
  }
  const onTurn = seat === state.current;
  return {
    you: playerId,
    phase: state.phase,
    direction: state.direction,
    currentId: state.players[state.current].id,
    winnerId: state.winnerId,
    points: state.points,
    players: state.players.map((p) => ({ id: p.id, count: p.hand.length, called: p.called, vulnerable: p.vulnerable })),
    hand: [...hand],
    top: topOf(state),
    suit: state.suit,
    discardCount: state.discard.length,
    drawCount: state.drawPile.length,
    pendingDraw: state.pendingDraw,
    drawnCardId: onTurn ? state.drawnCardId : null,
    rules: { ...state.rules },
    legal: {
      plays,
      canDraw: onTurn && state.phase === 'play',
      canPass: onTurn && state.phase === 'drawn',
      canCall: canCall(state, seat),
      catchable: state.players.filter((_, target) => canCatch(state, seat, target)).map((p) => p.id),
    },
  };
}

/** Drawn cards are the only secret an event can carry. */
export function redactEvent(event, viewerId) {
  if (event.type !== 'draw' || event.playerId === viewerId) return event;
  const { cards, ...visible } = event;
  return visible;
}

/** Points the winner earns from the cards left in everyone else's hands. */
export function scoreRound(state) {
  return state.players
    .filter((p) => p.id !== state.winnerId)
    .flatMap((p) => p.hand)
    .reduce((sum, card) => sum + cardPoints(card), 0);
}

// ---- actions ----

function play(state, seat, { cardId, suit, targetId }) {
  const player = state.players[seat];
  const card = player.hand.find((c) => c.id === cardId);
  const option = card && playOption(state, seat, card);
  if (!option) throw new RuleError(card && seat !== state.current ? 'not_your_turn' : 'illegal_card');
  const suitChosen = SUIT_IDS.includes(suit);
  if (option.needsSuit && !suitChosen) throw new RuleError('need_suit');
  const target = seatOf(state, targetId);
  if (option.needsTarget && (target < 0 || target === seat)) throw new RuleError('need_target');

  player.hand.splice(player.hand.indexOf(card), 1);
  state.discard.push(card);
  // A prism played as the last card needs no suit, so the active one stands.
  state.suit = card.suit ?? (suitChosen ? suit : state.suit);
  state.current = seat;
  const events = [{ type: 'play', playerId: player.id, card, suit: state.suit, jumpIn: option.jumpIn }];
  if (player.hand.length === 0) return win(state, player, events);
  player.vulnerable = player.hand.length === 1 && !player.called;

  const next = seatAfter(state, seat);
  switch (card.kind) {
    case 'num':
      if (option.needsTarget) swapHands(state, seat, target, events);
      else if (state.rules.sevenZero && card.value === 0) rotateHands(state, events);
      break;
    case 'skip':
      return loseTurn(state, next, events);
    case 'flip':
      state.direction = -state.direction;
      events.push({ type: 'flip', direction: state.direction });
      if (state.players.length === 2) return loseTurn(state, next, events);
      break;
    case 'plus2':
    case 'prism4': {
      const amount = card.kind === 'plus2' ? 2 : 4;
      if (!state.rules.stacking) {
        giveCards(state, next, 'effect', (cards) => cards.length === amount, events);
        return loseTurn(state, next, events);
      }
      state.pendingDraw += amount;
      events.push({ type: 'stack', amount: state.pendingDraw });
    }
  }
  return beginTurn(state, seatAfter(state, seat), events);
}

function draw(state, seat) {
  if (seat !== state.current) throw new RuleError('not_your_turn');
  if (state.phase !== 'play') throw new RuleError('bad_action');
  const events = [];

  if (state.pendingDraw) {
    const total = state.pendingDraw;
    state.pendingDraw = 0;
    giveCards(state, seat, 'stack', (cards) => cards.length === total, events);
    return loseTurn(state, seat, events);
  }

  const enough = state.rules.drawUntilPlayable
    ? (cards) => cards.length > 0 && matches(state, cards.at(-1))
    : (cards) => cards.length === 1;
  const drawn = giveCards(state, seat, 'turn', enough, events).at(-1);
  if (drawn && matches(state, drawn)) {
    state.phase = 'drawn';
    state.drawnCardId = drawn.id;
    return events;
  }
  if (!drawn) events.push({ type: 'pass', playerId: state.players[seat].id });
  return beginTurn(state, seatAfter(state, seat), events);
}

function pass(state, seat) {
  if (seat !== state.current) throw new RuleError('not_your_turn');
  if (state.phase !== 'drawn') throw new RuleError('bad_action');
  return beginTurn(state, seatAfter(state, seat), [{ type: 'pass', playerId: state.players[seat].id }]);
}

function call(state, seat) {
  if (!canCall(state, seat)) throw new RuleError('bad_action');
  const player = state.players[seat];
  player.called = true;
  player.vulnerable = false;
  return [{ type: 'call', playerId: player.id }];
}

function catchOut(state, seat, targetId) {
  const target = seatOf(state, targetId);
  if (!canCatch(state, seat, target)) throw new RuleError('bad_action');
  const events = [{ type: 'catch', playerId: state.players[seat].id, targetId }];
  state.players[target].vulnerable = false;
  giveCards(state, target, 'caught', (cards) => cards.length === CATCH_PENALTY, events);
  return events;
}

// ---- what is allowed ----

/** How `seat` may play `card` right now, or null if they may not. */
function playOption(state, seat, card) {
  if (state.phase === 'over') return null;
  const jumpIn = seat !== state.current;
  let allowed;
  if (jumpIn) allowed = state.rules.jumpIn && identical(card, topOf(state));
  else if (state.phase === 'drawn') allowed = card.id === state.drawnCardId;
  else allowed = matches(state, card);
  if (!allowed) return null;
  const isLast = state.players[seat].hand.length === 1;
  return {
    needsSuit: isPrism(card) && !isLast,
    needsTarget: state.rules.sevenZero && card.value === 7 && !isLast,
    jumpIn,
  };
}

function matches(state, card) {
  const top = topOf(state);
  if (state.pendingDraw) return card.kind === 'prism4' || (card.kind === 'plus2' && top.kind === 'plus2');
  return isPrism(card) || card.suit === state.suit || (card.kind === top.kind && card.value === top.value);
}

const identical = (a, b) => !isPrism(a) && a.suit === b.suit && a.kind === b.kind && a.value === b.value;

function canCall(state, seat) {
  const player = state.players[seat];
  if (!player || state.phase === 'over') return false;
  if (player.vulnerable) return true;
  return seat === state.current && player.hand.length === 2 && !player.called
    && player.hand.some((card) => playOption(state, seat, card));
}

function canCatch(state, seat, target) {
  return state.phase !== 'over' && seat >= 0 && seat !== target && Boolean(state.players[target]?.vulnerable);
}

// ---- state changes ----

function beginTurn(state, seat, events) {
  // Skipping your only opponent hands the turn straight back, which must not hide a forgotten call.
  if (seat !== state.current) state.players[seat].vulnerable = false;
  state.current = seat;
  state.phase = 'play';
  state.drawnCardId = null;
  events.push({ type: 'turn', playerId: state.players[seat].id });
  return events;
}

function loseTurn(state, seat, events) {
  events.push({ type: 'skip', playerId: state.players[seat].id });
  return beginTurn(state, seatAfter(state, seat), events);
}

function win(state, player, events) {
  state.phase = 'over';
  state.drawnCardId = null;
  state.pendingDraw = 0;
  state.winnerId = player.id;
  state.points = scoreRound(state);
  for (const p of state.players) p.vulnerable = false;
  events.push({ type: 'win', playerId: player.id, points: state.points });
  return events;
}

/** Draws for `seat` until `enough(cards)` or no cards are left anywhere. Returns the cards drawn. */
function giveCards(state, seat, reason, enough, events) {
  const player = state.players[seat];
  const cards = [];
  while (!enough(cards) && refillDrawPile(state, events)) cards.push(state.drawPile.pop());
  if (cards.length) {
    player.hand.push(...cards);
    player.vulnerable = false;
    if (player.hand.length > 2) player.called = false;
    events.push({ type: 'draw', playerId: player.id, count: cards.length, reason, cards });
  }
  return cards;
}

function refillDrawPile(state, events) {
  if (state.drawPile.length) return true;
  if (state.discard.length < 2) return false;
  state.drawPile = shuffle(state.discard.splice(0, state.discard.length - 1), state.rng);
  events.push({ type: 'reshuffle' });
  return true;
}

function swapHands(state, a, b, events) {
  const [first, second] = [state.players[a], state.players[b]];
  [first.hand, second.hand] = [second.hand, first.hand];
  for (const p of [first, second]) p.called = p.vulnerable = false;
  events.push({ type: 'swap', a: first.id, b: second.id });
}

function rotateHands(state, events) {
  const hands = state.players.map((p) => p.hand);
  hands.forEach((hand, seat) => {
    Object.assign(state.players[seatAfter(state, seat)], { hand, called: false, vulnerable: false });
  });
  events.push({ type: 'rotate', direction: state.direction });
}

// ---- helpers ----

const topOf = (state) => state.discard.at(-1);
const seatOf = (state, playerId) => state.players.findIndex((p) => p.id === playerId);
const seatAfter = (state, seat) => (seat + state.direction + state.players.length) % state.players.length;

function shuffle(cards, rng) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeck, cardPoints, SUIT_IDS } from '../shared/cards.js';
import { applyAction, createGame, getView, redactEvent, RuleError, scoreRound } from '../shared/engine.js';

/** mulberry32: a small seeded rng, so failures can be replayed. */
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

/**
 * A game in an exact position. Cards are written 'ember 5', 'tide skip' or 'prism'. Player ids are the keys of `hands`,
 * the first one is on turn. `next` lists the cards that will be drawn, in order; `rest` says where unused cards go.
 */
function position({ hands, top = 'ember 3', suit, next = [], rest = 'draw', rules, ...overrides }) {
  const ids = Object.keys(hands);
  const { state } = createGame({ players: ids.map((id) => ({ id })), rules, rng: seeded(1) });
  const deck = buildDeck();
  const take = (name) => {
    const [a, b] = name.split(' ');
    const at = deck.findIndex((c) => (b ? c.suit === a && (c.kind === b || String(c.value) === b) : c.kind === a));
    assert.ok(at >= 0, `no ${name} left`);
    return deck.splice(at, 1)[0];
  };
  for (const player of state.players) player.hand = hands[player.id].map(take);
  state.discard = [take(top)];
  state.suit = suit ?? state.discard[0].suit;
  const upcoming = next.map(take).reverse();
  if (rest === 'discard') state.discard.unshift(...deck);
  else if (rest !== 'draw') state.players.find((p) => p.id === rest).hand.push(...deck);
  state.drawPile = [...(rest === 'draw' ? deck : []), ...upcoming];
  return Object.assign(state, overrides);
}

const player = (state, id) => state.players.find((p) => p.id === id);
const cardId = (state, id, name) => {
  const [a, b] = name.split(' ');
  return player(state, id).hand.find((c) => (b ? c.suit === a && (c.kind === b || String(c.value) === b) : c.kind === a)).id;
};
const playCard = (state, id, name, extra) => applyAction(state, id, { type: 'play', cardId: cardId(state, id, name), ...extra });
const draw = (state, id) => applyAction(state, id, { type: 'draw' });
const pass = (state, id) => applyAction(state, id, { type: 'pass' });
const call = (state, id) => applyAction(state, id, { type: 'call' });
const catchOut = (state, id, targetId) => applyAction(state, id, { type: 'catch', targetId });
const types = (events) => events.map((e) => e.type);
const currentId = (state) => state.players[state.current].id;
const counts = (state) => state.players.map((p) => p.hand.length);
const legalPlays = (state, id) => {
  const view = getView(state, id);
  return view.hand.filter((c) => view.legal.plays[c.id]).map((c) => (c.suit ? `${c.suit} ${c.value ?? c.kind}` : c.kind));
};

/** The action must fail with `code` and leave every part of the state as it was. */
function rejects(state, act, code) {
  const before = JSON.stringify(state);
  assert.throws(act, (error) => error instanceof RuleError && error.code === code && error.message.length > 5, `expected ${code}`);
  assert.equal(JSON.stringify(state), before, 'a rejected action changed the state');
}

const filler = ['volt 1', 'volt 2', 'volt 4'];

describe('createGame', () => {
  test('deals seven each, conserves the deck and starts on a number', () => {
    for (let seed = 0; seed < 300; seed++) {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 2 + (seed % 5));
      const { state, events } = createGame({ players: ids.map((id) => ({ id })), rng: seeded(seed), firstIndex: 1 });
      const all = [...state.drawPile, ...state.discard, ...state.players.flatMap((p) => p.hand)];
      assert.equal(new Set(all.map((c) => c.id)).size, 112);
      assert.equal(all.length, 112);
      assert.deepEqual(counts(state), ids.map(() => 7));
      assert.equal(state.discard[0].kind, 'num');
      assert.deepEqual(events, [
        { type: 'start', top: state.discard[0], firstId: 'b', handSize: 7 },
        { type: 'turn', playerId: 'b' },
      ]);
    }
  });

  test('rejects a bad number of players and wraps firstIndex', () => {
    assert.throws(() => createGame({ players: [{ id: 'a' }] }), RangeError);
    assert.throws(() => createGame({ players: 'abcdefg'.split('').map((id) => ({ id })) }), RangeError);
    assert.equal(currentId(createGame({ players: [{ id: 'a' }, { id: 'b' }], firstIndex: 5 }).state), 'b');
  });

  test('the same seed gives the same game', () => {
    const deal = () => JSON.stringify(createGame({ players: [{ id: 'a' }, { id: 'b' }], rng: seeded(9) }));
    assert.equal(deal(), deal());
  });
});

describe('playing a card', () => {
  test('matches by suit, number or action kind, and prisms always fit', () => {
    const hand = ['ember 9', 'tide 3', 'tide 4', 'dusk skip', 'prism', 'prism4'];
    assert.deepEqual(legalPlays(position({ hands: { a: hand, b: filler } }), 'a'), ['ember 9', 'tide 3', 'prism', 'prism4']);
    assert.deepEqual(legalPlays(position({ hands: { a: hand, b: filler }, top: 'volt skip' }), 'a'), ['dusk skip', 'prism', 'prism4']);
  });

  test('follows the chosen suit after a prism', () => {
    const state = position({ hands: { a: ['prism', 'volt 1', 'volt 2'], b: ['tide 3', 'ember 3', 'dusk 1'] } });
    const events = playCard(state, 'a', 'prism', { suit: 'dusk' });
    assert.equal(events[0].suit, 'dusk');
    assert.equal(events[0].card.suit, null);
    assert.equal(getView(state, 'b').suit, 'dusk');
    assert.equal(getView(state, 'b').top.kind, 'prism');
    assert.deepEqual(legalPlays(state, 'b'), ['dusk 1']);
  });

  test('a prism needs a real suit', () => {
    const state = position({ hands: { a: ['prism', 'volt 1'], b: filler } });
    rejects(state, () => playCard(state, 'a', 'prism'), 'need_suit');
    rejects(state, () => playCard(state, 'a', 'prism', { suit: 'plaid' }), 'need_suit');
    rejects(state, () => playCard(state, 'a', 'prism', { suit: '__proto__' }), 'need_suit');
  });

  test('refuses cards that do not match, are not yours, or are played out of turn', () => {
    const state = position({ hands: { a: ['tide 4', 'ember 1'], b: ['ember 9', 'volt 1'] } });
    rejects(state, () => playCard(state, 'a', 'tide 4'), 'illegal_card');
    rejects(state, () => applyAction(state, 'a', { type: 'play', cardId: cardId(state, 'b', 'ember 9') }), 'illegal_card');
    rejects(state, () => applyAction(state, 'a', { type: 'play' }), 'illegal_card');
    rejects(state, () => playCard(state, 'b', 'ember 9'), 'not_your_turn');
  });

  test('a suit sent with an ordinary card is ignored', () => {
    const state = position({ hands: { a: ['ember 1', 'ember 2', 'ember 4'], b: filler } });
    assert.equal(playCard(state, 'a', 'ember 1', { suit: 'volt' })[0].suit, 'ember');
  });

  test('garbage actions and strangers are rejected', () => {
    const state = position({ hands: { a: filler, b: ['ember 1'] } });
    for (const action of [null, undefined, 7, 'draw', {}, { type: 'win' }, { type: 'toString' }, { type: 'catch' }]) {
      rejects(state, () => applyAction(state, 'a', action), 'bad_action');
    }
    rejects(state, () => draw(state, 'nobody'), 'bad_action');
  });
});

describe('drawing', () => {
  test('an unplayable card ends the turn', () => {
    const state = position({ hands: { a: filler, b: filler.slice(0, 1) }, next: ['tide 9'] });
    const events = draw(state, 'a');
    assert.deepEqual(types(events), ['draw', 'turn']);
    assert.equal(events[0].reason, 'turn');
    assert.equal(events[0].count, 1);
    assert.equal(events[0].cards[0].value, 9);
    assert.equal(currentId(state), 'b');
    assert.equal(state.phase, 'play');
  });

  test('a playable card can be played, but no other card can', () => {
    const state = position({ hands: { a: ['ember 1', 'volt 1'], b: filler }, next: ['ember 9'] });
    assert.deepEqual(types(draw(state, 'a')), ['draw']);
    const view = getView(state, 'a');
    assert.equal(view.phase, 'drawn');
    assert.equal(view.drawnCardId, view.hand.at(-1).id);
    assert.deepEqual(legalPlays(state, 'a'), ['ember 9']);
    assert.equal(view.legal.canDraw, false);
    assert.equal(view.legal.canPass, true);
    rejects(state, () => playCard(state, 'a', 'ember 1'), 'illegal_card');
    rejects(state, () => draw(state, 'a'), 'bad_action');
    rejects(state, () => pass(state, 'b'), 'not_your_turn');
    assert.deepEqual(types(playCard(state, 'a', 'ember 9')), ['play', 'turn']);
    assert.equal(state.drawnCardId, null);
  });

  test('or kept, by passing', () => {
    const state = position({ hands: { a: ['volt 1'], b: filler }, next: ['prism'] });
    draw(state, 'a');
    assert.deepEqual(pass(state, 'a'), [{ type: 'pass', playerId: 'a' }, { type: 'turn', playerId: 'b' }]);
    assert.deepEqual(counts(state), [2, 3]);
  });

  test('passing needs a drawn card and drawing needs your turn', () => {
    const state = position({ hands: { a: filler, b: ['ember 1'] } });
    rejects(state, () => pass(state, 'a'), 'bad_action');
    rejects(state, () => draw(state, 'b'), 'not_your_turn');
  });

  test('you may draw even when you could play', () => {
    const state = position({ hands: { a: ['ember 1'], b: filler }, next: ['tide 9'] });
    assert.equal(getView(state, 'a').legal.canDraw, true);
    draw(state, 'a');
    assert.deepEqual(counts(state), [2, 3]);
  });

  test('drawUntilPlayable keeps going to the first playable card', () => {
    const state = position({
      hands: { a: ['volt 1'], b: filler }, next: ['tide 9', 'dusk 8', 'tide skip', 'dusk 3', 'ember 1'], rules: { drawUntilPlayable: true },
    });
    const events = draw(state, 'a');
    assert.deepEqual(types(events), ['draw']);
    assert.equal(events[0].count, 4);
    assert.deepEqual(legalPlays(state, 'a'), ['dusk 3']);
    assert.equal(player(state, 'a').hand.length, 5);
    pass(state, 'a');
    assert.equal(currentId(state), 'b');
  });

  test('drawUntilPlayable does not apply to penalties', () => {
    const state = position({ hands: { a: ['ember plus2', 'volt 1', 'volt 2'], b: filler, c: ['tide 1'] }, rules: { drawUntilPlayable: true } });
    playCard(state, 'a', 'ember plus2');
    assert.deepEqual(counts(state), [2, 5, 1]);
  });
});

describe('an empty draw pile', () => {
  test('is refilled from the discards, leaving the top card', () => {
    const state = position({ hands: { a: ['volt 1'], b: ['volt 2'] }, rest: 'discard' });
    const top = state.discard.at(-1);
    assert.deepEqual(types(draw(state, 'a')).slice(0, 2), ['reshuffle', 'draw']);
    assert.deepEqual(state.discard, [top]);
    assert.equal(state.drawPile.length, 112 - 4);
  });

  test('is refilled in the middle of a penalty', () => {
    const state = position({ hands: { a: ['prism4', 'volt 1', 'volt 2'], b: ['volt 4'] }, next: ['tide 9'], rest: 'discard' });
    const events = playCard(state, 'a', 'prism4', { suit: 'tide' });
    assert.deepEqual(types(events), ['play', 'reshuffle', 'draw', 'skip', 'turn']);
    assert.equal(events[2].count, 4);
  });

  test('gives what exists when there is not enough', () => {
    const state = position({ hands: { a: ['prism4'], b: ['volt 4'], c: ['ember 1'] }, next: ['tide 9'], rest: 'a' });
    const events = playCard(state, 'a', 'prism4', { suit: 'tide' });
    assert.deepEqual(types(events), ['play', 'reshuffle', 'draw', 'skip', 'turn']);
    assert.equal(events[2].count, 2);
    assert.equal(player(state, 'b').hand.length, 3);
  });

  test('passes the turn when nothing can be drawn', () => {
    for (const drawUntilPlayable of [false, true]) {
      const state = position({ hands: { a: ['volt 1'], b: [] }, rest: 'b', rules: { drawUntilPlayable } });
      assert.equal(getView(state, 'a').legal.canDraw, true);
      assert.deepEqual(draw(state, 'a'), [{ type: 'pass', playerId: 'a' }, { type: 'turn', playerId: 'b' }]);
    }
  });

  test('drawUntilPlayable stops when the cards run out', () => {
    const state = position({ hands: { a: ['volt 1'], b: [] }, next: ['tide 9', 'dusk 8'], rest: 'b', rules: { drawUntilPlayable: true } });
    const events = draw(state, 'a');
    assert.deepEqual(types(events), ['draw', 'turn']);
    assert.equal(events[0].count, 2);
  });

  test('a catch with nothing to draw still closes the window', () => {
    const state = position({ hands: { a: ['volt 1'], b: [] }, rest: 'b', current: 1 });
    player(state, 'a').vulnerable = true;
    assert.deepEqual(types(catchOut(state, 'b', 'a')), ['catch']);
    assert.equal(player(state, 'a').vulnerable, false);
  });
});

describe('action cards', () => {
  const three = (card) => ({ a: [card, 'volt 1', 'volt 2'], b: filler.slice(0, 2), c: ['tide 1', 'tide 2'] });

  test('skip', () => {
    const state = position({ hands: three('ember skip') });
    assert.deepEqual(playCard(state, 'a', 'ember skip').slice(1), [{ type: 'skip', playerId: 'b' }, { type: 'turn', playerId: 'c' }]);
  });

  test('flip turns the direction around, and back again', () => {
    const state = position({ hands: { ...three('ember flip'), c: ['tide flip', 'tide 2', 'tide 4'] } });
    assert.deepEqual(playCard(state, 'a', 'ember flip').slice(1), [{ type: 'flip', direction: -1 }, { type: 'turn', playerId: 'c' }]);
    assert.deepEqual(playCard(state, 'c', 'tide flip').slice(1), [{ type: 'flip', direction: 1 }, { type: 'turn', playerId: 'a' }]);
  });

  test('flip and skip give the turn back with two players', () => {
    const state = position({ hands: { a: ['ember flip', 'ember skip', 'volt 1', 'volt 2'], b: ['tide 1'] } });
    assert.deepEqual(playCard(state, 'a', 'ember flip').slice(1), [
      { type: 'flip', direction: -1 }, { type: 'skip', playerId: 'b' }, { type: 'turn', playerId: 'a' },
    ]);
    assert.deepEqual(playCard(state, 'a', 'ember skip').slice(1), [{ type: 'skip', playerId: 'b' }, { type: 'turn', playerId: 'a' }]);
  });

  test('plus2 and prism4 make the next player draw and lose their turn', () => {
    for (const [card, amount, suit] of [['ember plus2', 2], ['prism4', 4, 'dusk']]) {
      const state = position({ hands: three(card) });
      const events = playCard(state, 'a', card, { suit });
      assert.deepEqual(types(events), ['play', 'draw', 'skip', 'turn']);
      assert.equal(events[1].playerId, 'b');
      assert.equal(events[1].reason, 'effect');
      assert.equal(events[1].count, amount);
      assert.equal(events[1].cards.length, amount);
      assert.deepEqual(counts(state), [2, 2 + amount, 2]);
      assert.equal(currentId(state), 'c');
      assert.equal(state.pendingDraw, 0);
    }
  });
});

describe('last card', () => {
  const twoLeft = (extra) => position({ hands: { a: ['ember 1', 'volt 1'], b: filler, c: ['tide 1', 'tide 2', 'tide 4'] }, ...extra });

  test('calling first keeps you safe', () => {
    const state = twoLeft();
    assert.equal(getView(state, 'a').legal.canCall, true);
    assert.deepEqual(call(state, 'a'), [{ type: 'call', playerId: 'a' }]);
    assert.equal(getView(state, 'a').legal.canCall, false);
    rejects(state, () => call(state, 'a'), 'bad_action');
    playCard(state, 'a', 'ember 1');
    assert.deepEqual(getView(state, 'b').players[0], { id: 'a', count: 1, called: true, vulnerable: false });
    assert.deepEqual(getView(state, 'b').legal.catchable, []);
    rejects(state, () => catchOut(state, 'b', 'a'), 'bad_action');
  });

  test('you cannot call without a playable card, out of turn, or with another hand size', () => {
    const state = position({ hands: { a: ['tide 1', 'volt 1'], b: ['ember 1', 'ember 2'], c: ['ember 4'] } });
    for (const id of ['a', 'b', 'c']) rejects(state, () => call(state, id), 'bad_action');
    const three = position({ hands: { a: ['ember 1', 'ember 2', 'ember 4'], b: filler } });
    rejects(three, () => call(three, 'a'), 'bad_action');
  });

  test('you can call with a playable drawn card, and only for that card', () => {
    const state = position({ hands: { a: ['volt 1'], b: filler }, next: ['ember 9'] });
    draw(state, 'a');
    assert.equal(getView(state, 'a').legal.canCall, true);
    call(state, 'a');
    playCard(state, 'a', 'ember 9');
    assert.equal(player(state, 'a').vulnerable, false);
  });

  test('forgetting makes you vulnerable, and calling late closes the window', () => {
    const state = twoLeft();
    playCard(state, 'a', 'ember 1');
    assert.deepEqual(getView(state, 'c').players[0], { id: 'a', count: 1, called: false, vulnerable: true });
    assert.deepEqual(getView(state, 'b').legal.catchable, ['a']);
    assert.deepEqual(getView(state, 'c').legal.catchable, ['a']);
    assert.deepEqual(getView(state, 'a').legal.catchable, []);
    rejects(state, () => catchOut(state, 'a', 'a'), 'bad_action');
    call(state, 'a');
    rejects(state, () => catchOut(state, 'b', 'a'), 'bad_action');
  });

  test('getting caught costs two cards and does not change the turn', () => {
    const state = twoLeft();
    playCard(state, 'a', 'ember 1');
    const events = catchOut(state, 'c', 'a');
    assert.deepEqual(events[0], { type: 'catch', playerId: 'c', targetId: 'a' });
    assert.equal(events[1].reason, 'caught');
    assert.equal(events[1].count, 2);
    assert.equal(events.length, 2);
    assert.equal(currentId(state), 'b');
    assert.deepEqual(getView(state, 'b').players[0], { id: 'a', count: 3, called: false, vulnerable: false });
    rejects(state, () => catchOut(state, 'b', 'a'), 'bad_action');
  });

  test('a catch during phase drawn leaves the drawn card playable', () => {
    const state = twoLeft({ next: ['ember 9'] });
    playCard(state, 'a', 'ember 1');
    draw(state, 'b');
    catchOut(state, 'c', 'a');
    assert.equal(state.phase, 'drawn');
    assert.deepEqual(legalPlays(state, 'b'), ['ember 9']);
  });

  test('the window closes when your next turn starts', () => {
    const state = twoLeft({ next: ['dusk 9', 'dusk 8'] });
    playCard(state, 'a', 'ember 1');
    draw(state, 'b');
    assert.equal(player(state, 'a').vulnerable, true);
    draw(state, 'c');
    assert.equal(currentId(state), 'a');
    assert.equal(player(state, 'a').vulnerable, false);
  });

  test('with two players a skip or flip does not hide a forgotten call', () => {
    for (const card of ['ember skip', 'ember flip']) {
      const setup = () => {
        const state = position({ hands: { a: [card, 'volt 1'], b: ['tide 1', 'tide 2'] }, next: ['dusk 9', 'dusk 8'] });
        playCard(state, 'a', card);
        return state;
      };
      const caught = setup();
      assert.equal(currentId(caught), 'a');
      assert.deepEqual(getView(caught, 'b').legal.catchable, ['a']);
      catchOut(caught, 'b', 'a');
      assert.equal(player(caught, 'a').hand.length, 3);

      const called = setup();
      call(called, 'a');
      assert.deepEqual(getView(called, 'b').legal.catchable, []);

      const moved = setup();
      draw(moved, 'a');
      assert.deepEqual(getView(moved, 'b').legal.catchable, []);
    }
  });

  test('the window closes when your hand grows', () => {
    const state = position({ hands: { a: ['ember 1', 'volt 1'], b: ['ember plus2', 'volt 2', 'volt 4'] } });
    playCard(state, 'a', 'ember 1');
    playCard(state, 'b', 'ember plus2');
    assert.deepEqual(getView(state, 'b').players[0], { id: 'a', count: 3, called: false, vulnerable: false });
  });

  test('a call lasts while you hold two cards or fewer, and resets above that', () => {
    const state = position({ hands: { a: ['ember 1', 'volt 1'], b: filler }, next: ['dusk 9', 'dusk 8', 'tide 8', 'tide 9'] });
    call(state, 'a');
    playCard(state, 'a', 'ember 1');
    draw(state, 'b');
    draw(state, 'a');
    assert.deepEqual([player(state, 'a').hand.length, player(state, 'a').called], [2, true]);
    draw(state, 'b');
    draw(state, 'a');
    assert.deepEqual([player(state, 'a').hand.length, player(state, 'a').called], [3, false]);
  });
});

describe('winning', () => {
  test('ends the round at once and scores every other hand', () => {
    const state = position({ hands: { a: ['ember 1'], b: ['volt 9', 'tide skip'], c: ['prism', 'dusk 0', 'prism4'] } });
    const events = playCard(state, 'a', 'ember 1');
    assert.deepEqual(events.slice(1), [{ type: 'win', playerId: 'a', points: 9 + 20 + 50 + 50 }]);
    assert.equal(scoreRound(state), 129);
    const view = getView(state, 'b');
    assert.deepEqual([view.phase, view.winnerId, view.points], ['over', 'a', 129]);
    assert.deepEqual(view.legal, { plays: {}, canDraw: false, canPass: false, canCall: false, catchable: [] });
    for (const type of ['play', 'draw', 'pass', 'call', 'catch', 'nonsense']) {
      rejects(state, () => applyAction(state, 'b', { type }), 'game_over');
    }
  });

  test('the last card has no effect', () => {
    for (const stacking of [false, true]) {
      for (const name of ['ember skip', 'ember flip', 'ember plus2', 'prism4', 'prism', 'ember 7', 'ember 0']) {
        const state = position({ hands: { a: [name], b: ['volt 1'], c: ['volt 2'] }, rules: { stacking, sevenZero: true } });
        const [option] = Object.values(getView(state, 'a').legal.plays);
        assert.deepEqual(option, { needsSuit: false, needsTarget: false, jumpIn: false });
        assert.deepEqual(types(playCard(state, 'a', name)), ['play', 'win'], name);
        assert.deepEqual(counts(state), [0, 1, 1]);
        assert.equal(state.direction, 1);
        assert.equal(state.pendingDraw, 0);
        assert.ok(SUIT_IDS.includes(getView(state, 'b').suit), 'the active suit is always a real suit');
      }
    }
  });

  test('answering a stack with your last card wins and cancels it', () => {
    const state = position({ hands: { a: ['tide plus2'], b: ['volt 1'] }, top: 'ember plus2', pendingDraw: 4, rules: { stacking: true } });
    assert.deepEqual(types(playCard(state, 'a', 'tide plus2')), ['play', 'win']);
    assert.equal(state.pendingDraw, 0);
  });

  test('nobody stays vulnerable once the round is over', () => {
    const state = position({ hands: { a: ['ember 1', 'volt 1'], b: ['ember 2'] } });
    playCard(state, 'a', 'ember 1');
    playCard(state, 'b', 'ember 2');
    assert.deepEqual(getView(state, 'b').legal.catchable, []);
    assert.equal(getView(state, 'b').players[0].vulnerable, false);
  });
});

describe('stacking', () => {
  const rules = { stacking: true };

  test('a draw card passes a growing total along until someone takes it', () => {
    const state = position({
      hands: { a: ['ember plus2', 'volt 1', 'volt 2'], b: ['tide plus2', 'volt 4', 'volt 5'], c: ['prism4', 'dusk 1', 'dusk 2'], d: ['ember 1'] }, rules,
    });
    assert.deepEqual(playCard(state, 'a', 'ember plus2').slice(1), [{ type: 'stack', amount: 2 }, { type: 'turn', playerId: 'b' }]);
    assert.deepEqual(playCard(state, 'b', 'tide plus2').slice(1), [{ type: 'stack', amount: 4 }, { type: 'turn', playerId: 'c' }]);
    assert.deepEqual(playCard(state, 'c', 'prism4', { suit: 'ember' }).slice(1), [{ type: 'stack', amount: 8 }, { type: 'turn', playerId: 'd' }]);
    assert.equal(getView(state, 'a').pendingDraw, 8);
    assert.deepEqual(legalPlays(state, 'd'), []);
    rejects(state, () => playCard(state, 'd', 'ember 1'), 'illegal_card');
    const events = draw(state, 'd');
    assert.deepEqual(types(events), ['draw', 'skip', 'turn']);
    assert.deepEqual([events[0].reason, events[0].count, events[1].playerId, events[2].playerId], ['stack', 8, 'd', 'a']);
    assert.equal(state.pendingDraw, 0);
    assert.equal(state.phase, 'play');
  });

  test('plus2 takes plus2 or prism4; prism4 takes prism4 only', () => {
    const hand = ['tide plus2', 'ember plus2', 'prism4', 'prism', 'ember 1'];
    const on = (top) => legalPlays(position({ hands: { a: hand, b: filler }, top, suit: 'ember', pendingDraw: 2, rules }), 'a');
    assert.deepEqual(on('volt plus2'), ['tide plus2', 'ember plus2', 'prism4']);
    assert.deepEqual(on('prism4'), ['prism4']);
  });

  test('once taken, the top card is an ordinary card again', () => {
    const state = position({ hands: { a: ['ember plus2', 'volt 1', 'volt 2'], b: ['volt 4'], c: ['ember 1', 'tide 1', 'tide plus2'] }, rules });
    playCard(state, 'a', 'ember plus2');
    draw(state, 'b');
    assert.deepEqual(legalPlays(state, 'c'), ['ember 1', 'tide plus2']);
  });

  test('taking a stack never leads to phase drawn, whatever the other rules', () => {
    const state = position({
      hands: { a: ['volt 1'], b: filler }, top: 'ember plus2', next: ['tide 9', 'ember 1', 'ember 2'], pendingDraw: 2, rules: { stacking: true, drawUntilPlayable: true },
    });
    assert.equal(draw(state, 'a')[0].count, 2);
    assert.equal(currentId(state), 'b');
  });

  test('you can call before answering with your second to last card', () => {
    const state = position({ hands: { a: ['tide plus2', 'volt 1'], b: filler }, top: 'ember plus2', pendingDraw: 2, rules });
    assert.equal(getView(state, 'a').legal.canCall, true);
    const stuck = position({ hands: { a: ['ember 1', 'volt 1'], b: filler }, top: 'ember plus2', pendingDraw: 2, rules });
    assert.equal(getView(stuck, 'a').legal.canCall, false);
  });
});

describe('jump in', () => {
  const rules = { jumpIn: true };

  test('needs the rule and an identical card', () => {
    const hands = { a: filler, b: ['ember 1', 'ember 2'], c: ['ember 3', 'tide 3', 'ember 5', 'prism'] };
    const off = position({ hands });
    rejects(off, () => playCard(off, 'c', 'ember 3'), 'not_your_turn');
    const state = position({ hands, rules });
    assert.deepEqual(getView(state, 'c').legal.plays, {
      [cardId(state, 'c', 'ember 3')]: { needsSuit: false, needsTarget: false, jumpIn: true },
    });
    for (const name of ['tide 3', 'ember 5', 'prism']) rejects(state, () => playCard(state, 'c', name, { suit: 'tide' }), 'not_your_turn');
  });

  test('play continues from the jumper, in the current direction', () => {
    const hands = { a: filler, b: ['ember 1', 'ember 2'], c: ['ember 3', 'tide 3', 'ember 5'], d: ['tide 1'] };
    const state = position({ hands, rules });
    const events = playCard(state, 'c', 'ember 3');
    assert.equal(events[0].jumpIn, true);
    assert.deepEqual(events[1], { type: 'turn', playerId: 'd' });
    const reversed = position({ hands, rules, direction: -1 });
    assert.deepEqual(playCard(reversed, 'c', 'ember 3')[1], { type: 'turn', playerId: 'b' });
  });

  test('the current player plays an identical card normally', () => {
    const state = position({ hands: { a: ['ember 3', 'volt 1', 'volt 2'], b: filler.slice(0, 1) }, rules });
    assert.equal(playCard(state, 'a', 'ember 3')[0].jumpIn, false);
  });

  test('a jump-in that arrives after the top card changed is refused', () => {
    const state = position({ hands: { a: ['ember 9', 'volt 1', 'volt 2'], b: ['ember 1', 'volt 4', 'volt 5'], c: ['ember 9', 'tide 4', 'tide 2'] }, next: ['dusk 8'], rules });
    playCard(state, 'a', 'ember 9');
    assert.deepEqual(legalPlays(state, 'c'), ['ember 9']);
    playCard(state, 'b', 'ember 1');
    draw(state, 'c');
    rejects(state, () => playCard(state, 'c', 'ember 9'), 'not_your_turn');
  });

  test('during phase drawn it takes the turn away from the player who drew', () => {
    const state = position({ hands: { a: ['volt 1'], b: filler, c: ['ember 3', 'tide 1', 'tide 2'] }, next: ['ember 9'], rules });
    draw(state, 'a');
    assert.equal(state.phase, 'drawn');
    playCard(state, 'c', 'ember 3');
    assert.equal(state.phase, 'play');
    assert.equal(state.drawnCardId, null);
    assert.equal(currentId(state), 'a', 'a sits after c, so a gets a fresh turn');
    assert.deepEqual(legalPlays(state, 'a'), ['ember 9']);
    assert.equal(getView(state, 'a').legal.canDraw, true);
    rejects(state, () => pass(state, 'a'), 'bad_action');
  });

  test('action cards take effect from the jumper', () => {
    const state = position({ hands: { a: filler, b: ['ember skip', 'volt 5', 'volt 6'], c: ['tide 1'], d: ['tide 2'] }, top: 'ember skip', rules });
    assert.deepEqual(playCard(state, 'b', 'ember skip').slice(1), [{ type: 'skip', playerId: 'c' }, { type: 'turn', playerId: 'd' }]);
  });

  test('a plus2 joins a pending stack', () => {
    const state = position({
      hands: { a: filler, b: ['tide 1'], c: ['ember plus2', 'tide 2', 'tide 4'], d: ['dusk 1'] }, top: 'ember plus2', pendingDraw: 2, rules: { jumpIn: true, stacking: true },
    });
    assert.deepEqual(playCard(state, 'c', 'ember plus2').slice(1), [{ type: 'stack', amount: 4 }, { type: 'turn', playerId: 'd' }]);
    assert.equal(player(state, 'a').hand.length, 3);
    assert.equal(draw(state, 'd')[0].count, 4);
  });

  test('without stacking a plus2 resolves on the player after the jumper', () => {
    const state = position({ hands: { a: filler, b: ['ember plus2', 'tide 2', 'tide 4'], c: ['dusk 1'] }, top: 'ember plus2', rules });
    const events = playCard(state, 'b', 'ember plus2');
    assert.deepEqual(types(events), ['play', 'draw', 'skip', 'turn']);
    assert.equal(events[1].playerId, 'c');
  });

  test('prisms can never jump in', () => {
    const state = position({ hands: { a: filler, b: ['prism', 'prism4'] }, top: 'prism4', suit: 'tide', rules });
    assert.deepEqual(legalPlays(state, 'b'), []);
  });

  test('jumping down to one card leaves you vulnerable, and jumping with the last card wins', () => {
    const state = position({ hands: { a: filler, b: ['ember 3', 'tide 2'], c: ['tide 1'] }, rules });
    assert.equal(getView(state, 'b').legal.canCall, false);
    playCard(state, 'b', 'ember 3');
    assert.equal(player(state, 'b').vulnerable, true);
    call(state, 'b');
    assert.equal(player(state, 'b').vulnerable, false);
    const last = position({ hands: { a: filler, b: ['ember 3'], c: ['tide 1'] }, rules });
    assert.deepEqual(types(playCard(last, 'b', 'ember 3')), ['play', 'win']);
    assert.equal(getView(last, 'a').currentId, 'b');
  });
});

describe('swap and rotate', () => {
  const rules = { sevenZero: true };

  test('a 7 swaps hands with the chosen player', () => {
    const state = position({ hands: { a: ['ember 7', 'volt 1', 'volt 2'], b: ['tide 1'], c: ['dusk 1', 'dusk 2', 'dusk 4', 'dusk 5'] }, rules });
    assert.equal(Object.values(getView(state, 'a').legal.plays)[0].needsTarget, true);
    rejects(state, () => playCard(state, 'a', 'ember 7'), 'need_target');
    rejects(state, () => playCard(state, 'a', 'ember 7', { targetId: 'a' }), 'need_target');
    rejects(state, () => playCard(state, 'a', 'ember 7', { targetId: 'zed' }), 'need_target');
    const events = playCard(state, 'a', 'ember 7', { targetId: 'c' });
    assert.deepEqual(events.slice(1), [{ type: 'swap', a: 'a', b: 'c' }, { type: 'turn', playerId: 'b' }]);
    assert.deepEqual(counts(state), [4, 1, 2]);
    assert.deepEqual(player(state, 'c').hand.map((c) => c.value), [1, 2]);
  });

  test('a 0 passes every hand one seat in the direction of play', () => {
    const hands = { a: ['ember 0', 'volt 1', 'volt 2'], b: ['tide 1'], c: ['dusk 1', 'dusk 2', 'dusk 4', 'dusk 5'] };
    const forward = position({ hands, rules });
    assert.deepEqual(playCard(forward, 'a', 'ember 0').slice(1), [{ type: 'rotate', direction: 1 }, { type: 'turn', playerId: 'b' }]);
    assert.deepEqual(counts(forward), [4, 2, 1]);
    const backward = position({ hands, rules, direction: -1 });
    assert.deepEqual(playCard(backward, 'a', 'ember 0').slice(1), [{ type: 'rotate', direction: -1 }, { type: 'turn', playerId: 'c' }]);
    assert.deepEqual(counts(backward), [1, 4, 2]);
  });

  test('7 and 0 are ordinary numbers when the rule is off', () => {
    for (const name of ['ember 7', 'ember 0']) {
      const state = position({ hands: { a: [name, 'volt 1', 'volt 2'], b: ['tide 1'] } });
      assert.deepEqual(types(playCard(state, 'a', name, { targetId: 'b' })), ['play', 'turn']);
      assert.deepEqual(counts(state), [2, 1]);
    }
  });

  test('a hand of one that changes owner is neither called nor vulnerable', () => {
    const swap = position({ hands: { a: ['ember 7', 'volt 1'], b: ['tide 1'], c: filler }, rules });
    player(swap, 'b').called = true;
    playCard(swap, 'a', 'ember 7', { targetId: 'b' });
    const rotate = position({ hands: { a: ['ember 0', 'volt 1'], b: ['tide 1'], c: filler }, rules });
    call(rotate, 'a');
    player(rotate, 'b').vulnerable = true;
    playCard(rotate, 'a', 'ember 0');
    for (const state of [swap, rotate]) {
      for (const p of getView(state, 'c').players) assert.deepEqual([p.called, p.vulnerable], [false, false]);
      assert.deepEqual(getView(state, 'c').legal.catchable, []);
    }
  });

  test('players outside a swap keep their call and their vulnerability', () => {
    const state = position({ hands: { a: ['ember 7', 'volt 1', 'volt 2'], b: ['tide 1'], c: filler, d: ['dusk 1'] }, rules });
    player(state, 'b').called = true;
    player(state, 'd').vulnerable = true;
    playCard(state, 'a', 'ember 7', { targetId: 'c' });
    assert.equal(player(state, 'b').called, true);
    assert.equal(player(state, 'd').vulnerable, true);
  });

  test('a jump-in 7 swaps too', () => {
    const state = position({ hands: { a: filler, b: ['tide 1'], c: ['ember 7', 'dusk 1', 'dusk 2'] }, top: 'ember 7', rules: { sevenZero: true, jumpIn: true } });
    assert.deepEqual(Object.values(getView(state, 'c').legal.plays), [{ needsSuit: false, needsTarget: true, jumpIn: true }]);
    rejects(state, () => playCard(state, 'c', 'ember 7'), 'need_target');
    playCard(state, 'c', 'ember 7', { targetId: 'a' });
    assert.deepEqual(counts(state), [2, 1, 3]);
    assert.equal(currentId(state), 'a');
  });
});

describe('secrets', () => {
  const cardIds = (value) => JSON.stringify(value).match(/"c\d+"/g) ?? [];

  test('a view holds only your own cards and the top card', () => {
    const state = position({ hands: { a: ['volt 1'], b: filler, c: ['tide 1', 'tide 2'] }, next: ['ember 9'] });
    draw(state, 'a');
    for (const p of state.players) {
      const allowed = new Set([...p.hand, state.discard.at(-1)].map((c) => `"${c.id}"`));
      assert.deepEqual(cardIds(getView(state, p.id)).filter((id) => !allowed.has(id)), []);
    }
    assert.equal(getView(state, 'a').drawnCardId, player(state, 'a').hand.at(-1).id);
    assert.equal(getView(state, 'b').drawnCardId, null);
    assert.equal(getView(state, 'b').phase, 'drawn');
    assert.deepEqual(Object.keys(getView(state, 'b').players[0]).sort(), ['called', 'count', 'id', 'vulnerable']);
  });

  test('a stranger sees no cards but the top one', () => {
    const state = position({ hands: { a: filler, b: ['tide 1'] } });
    const view = getView(state, 'zed');
    assert.deepEqual([view.hand, view.legal.plays, view.legal.canCall, view.legal.catchable], [[], {}, false, []]);
    assert.equal(cardIds(view).length, 1);
  });

  test('changing a view does not change the game', () => {
    const state = position({ hands: { a: filler, b: ['tide 1'] } });
    const view = getView(state, 'a');
    view.hand.pop();
    view.rules.stacking = true;
    view.players[0].count = 0;
    assert.equal(player(state, 'a').hand.length, 3);
    assert.equal(state.rules.stacking, false);
  });

  test('drawn cards are redacted for everyone else, for every reason', () => {
    for (const reason of ['turn', 'effect', 'stack', 'caught']) {
      const event = { type: 'draw', playerId: 'a', count: 1, reason, cards: [buildDeck()[5]] };
      assert.equal(redactEvent(event, 'a').cards.length, 1);
      assert.deepEqual(redactEvent(event, 'b'), { type: 'draw', playerId: 'a', count: 1, reason });
      assert.equal(event.cards.length, 1, 'the original event is untouched');
    }
    const flip = { type: 'flip', direction: 1 };
    assert.deepEqual(redactEvent(flip, 'b'), flip);
  });
});

test('scoreRound adds up cardPoints of the losing hands', () => {
  const state = position({ hands: { a: ['ember 1'], b: ['volt 9', 'tide plus2'], c: ['prism'] } });
  playCard(state, 'a', 'ember 1');
  assert.equal(scoreRound(state), [...player(state, 'b').hand, ...player(state, 'c').hand].reduce((n, c) => n + cardPoints(c), 0));
});

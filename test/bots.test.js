import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_LEVELS, buildDeck, isPrism } from '../shared/cards.js';
import { applyAction, createGame, getView } from '../shared/engine.js';
import { BOT_NAMES, botReaction, chooseBotAction } from '../shared/bots.js';
import { playRound, RULE_SETS, seeded } from './simulate.js';

describe('simulation', () => {
  test('legal actions are exact at every step', () => {
    RULE_SETS.forEach((rules, i) => playRound({ levels: BOT_LEVELS.concat(BOT_LEVELS).slice(0, 2 + (i % 5)), rules, seed: 500 + i, probe: 1 }));
  });

  test('extreme random numbers do not trap a bot', () => {
    for (const value of [0, 0.5, 0.999999]) {
      for (const level of BOT_LEVELS) {
        for (const rules of [RULE_SETS[0], RULE_SETS[15]]) {
          const { state } = createGame({ players: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], rules, rng: seeded(3) });
          for (let turn = 0; turn < 60 && state.phase !== 'over'; turn++) {
            const before = state.current;
            const { id } = state.players[before];
            let asked = 0;
            while (state.phase !== 'over' && asked < 6) {
              const action = chooseBotAction(getView(state, id), level, () => value);
              if (!action) break;
              applyAction(state, id, action);
              asked++;
              if (action.type !== 'call' && action.type !== 'catch' && state.phase !== 'drawn') break;
            }
            assert.ok(asked < 6, 'a turn takes a handful of actions at most');
          }
        }
      }
    }
  });
});

describe('decisions', () => {
  /** A hand-made view. Cards are written 'ember 5', 'tide skip' or 'prism'; `playable` lists the ones that may be played. */
  function viewOf({ hand, playable = hand, counts = [hand.length, 5, 5], legal = {}, rules = {}, ...rest }) {
    const deck = buildDeck();
    const take = (name) => {
      const [a, b] = name.split(' ');
      return deck.splice(deck.findIndex((c) => (b ? c.suit === a && (c.kind === b || String(c.value) === b) : c.kind === a)), 1)[0];
    };
    const cards = hand.map(take);
    const plays = {};
    hand.forEach((name, i) => {
      if (!playable.includes(name)) return;
      const last = hand.length === 1;
      plays[cards[i].id] = { needsSuit: isPrism(cards[i]) && !last, needsTarget: Boolean(rules.sevenZero) && cards[i].value === 7 && !last, jumpIn: false };
    });
    return {
      you: 'p0', phase: 'play', direction: 1, currentId: 'p0', winnerId: null, points: 0,
      players: counts.map((count, i) => ({ id: `p${i}`, count, called: false, vulnerable: false })),
      hand: cards, top: take('ember 3'), suit: 'ember', discardCount: 20, drawCount: 50, pendingDraw: 0, drawnCardId: null, rules,
      legal: { plays, canDraw: true, canPass: false, canCall: false, catchable: [], ...legal },
      ...rest,
    };
  }
  const chosen = (view, level = 'sharp', rng = () => 0.5) => {
    const action = chooseBotAction(view, level, rng);
    const card = view.hand.find((c) => c.id === action.cardId);
    return card ? { ...action, name: card.suit ? `${card.suit} ${card.value ?? card.kind}` : card.kind } : action;
  };
  /** How often `make()` gives an action of this type over many random tries. */
  const rate = (type, make) => {
    const rng = seeded(11);
    let hits = 0;
    for (let i = 0; i < 4000; i++) if (make(rng)?.type === type) hits++;
    return hits / 4000;
  };

  test('normal and sharp bots save prisms and follow their strongest suit', () => {
    for (const level of ['normal', 'sharp']) {
      assert.equal(chosen(viewOf({ hand: ['prism', 'ember 1', 'volt 2', 'volt 4'], playable: ['prism', 'ember 1'] }), level).name, 'ember 1');
      const spread = viewOf({ hand: ['tide 3', 'ember 5', 'tide 1', 'tide 2'], playable: ['tide 3', 'ember 5'] });
      assert.equal(chosen(spread, level).name, 'tide 3');
      assert.equal(chosen(viewOf({ hand: ['prism', 'dusk 1', 'dusk 2', 'volt 4'], playable: ['prism'] }), level).suit, 'dusk');
    }
  });

  test('a sharp bot stops a player who is about to go out', () => {
    const hand = ['ember plus2', 'ember 5', 'tide 5', 'ember 8', 'prism4'];
    assert.equal(chosen(viewOf({ hand: ['ember skip', ...hand.slice(1, 4)], counts: [4, 1, 6] })).name, 'ember skip');
    assert.equal(chosen(viewOf({ hand, counts: [5, 1, 6] })).name, 'ember plus2');
    assert.equal(chosen(viewOf({ hand: hand.slice(1), playable: ['ember 5', 'prism4'], counts: [4, 1, 6] })).name, 'prism4');
    assert.equal(chosen(viewOf({ hand: hand.slice(1), playable: ['ember 5', 'prism4'], counts: [4, 6, 6] })).name, 'ember 5');
  });

  test('a sharp bot does not flip the turn towards a player with one card', () => {
    const hand = ['ember flip', 'ember 1', 'volt 2', 'volt 4'];
    const playable = ['ember flip', 'ember 1'];
    assert.equal(chosen(viewOf({ hand, playable, counts: [4, 6, 1] })).name, 'ember 1');
    assert.equal(chosen(viewOf({ hand, playable, counts: [4, 1, 6] })).name, 'ember flip');
  });

  test('a sharp bot swaps with the smallest hand, and keeps a good hand to itself', () => {
    const rules = { sevenZero: true };
    const swap = chosen(viewOf({ hand: ['ember 7', 'tide 1', 'tide 2', 'volt 4', 'volt 5'], playable: ['ember 7'], counts: [5, 6, 1, 3], rules }));
    assert.deepEqual([swap.name, swap.targetId], ['ember 7', 'p2']);
    for (const name of ['ember 7', 'ember 0']) {
      const view = viewOf({ hand: [name, 'tide 1'], playable: [name], counts: [2, 7, 8], rules });
      assert.deepEqual(chosen(view), { type: 'draw' });
      assert.equal(chosen({ ...view, drawCount: 2, discardCount: 3 }).name, name, 'but never stalls once cards run low');
      const drawn = { ...view, phase: 'drawn', legal: { ...view.legal, canDraw: false, canPass: true } };
      assert.deepEqual(chosen(drawn), { type: 'pass' });
    }
    const incoming = viewOf({ hand: ['ember 0', 'ember 5', 'tide 1', 'tide 2', 'volt 1'], playable: ['ember 0', 'ember 5'], counts: [5, 9, 1], rules });
    assert.equal(chosen(incoming).name, 'ember 0', 'a 0 brings in the one-card hand behind');
    assert.equal(chosen({ ...incoming, direction: -1 }).name, 'ember 5', 'but not when play runs the other way');
  });

  test('a 7 played as the last card needs no target', () => {
    const action = chosen(viewOf({ hand: ['ember 7'], rules: { sevenZero: true } }));
    assert.deepEqual([action.type, 'targetId' in action], ['play', false]);
  });

  test('calling depends on the level, and only happens before playing', () => {
    const view = viewOf({ hand: ['ember 1', 'volt 1'], playable: ['ember 1'], legal: { canCall: true } });
    const rates = BOT_LEVELS.map((level) => rate('call', (rng) => chooseBotAction(view, level, rng)));
    assert.ok(rates[0] > 0.3 && rates[0] < 0.6 && rates[0] < rates[1] && rates[1] < rates[2] && rates[2] > 0.95, String(rates));
    const called = viewOf({ hand: ['ember 1', 'volt 1'], playable: ['ember 1'] });
    for (const level of BOT_LEVELS) assert.equal(rate('call', (rng) => chooseBotAction(called, level, rng)), 0);
  });

  test('catching depends on the level, on turn or off', () => {
    const offTurn = { currentId: 'p1', legal: { canDraw: false, catchable: ['p2'] } };
    const rates = BOT_LEVELS.map((level) => rate('catch', (rng) => botReaction(viewOf({ hand: ['ember 1', 'volt 1'], playable: [], ...offTurn }), level, rng)));
    assert.ok(rates[0] < 0.15 && rates[0] < rates[1] && rates[1] < rates[2] && rates[2] > 0.9, String(rates));
    const onTurn = viewOf({ hand: ['ember 1', 'volt 1'], legal: { catchable: ['p2'] } });
    assert.deepEqual(chooseBotAction(onTurn, 'sharp', () => 0), { type: 'catch', targetId: 'p2' });
  });

  test('a vulnerable bot calls late, and an idle one does nothing', () => {
    const view = viewOf({ hand: ['volt 1'], playable: [], currentId: 'p1', legal: { canDraw: false, canCall: true } });
    view.players[0].vulnerable = true;
    assert.deepEqual(botReaction(view, 'sharp', () => 0.5), { type: 'call' });
    const idle = viewOf({ hand: ['volt 1'], playable: [], currentId: 'p1', legal: { canDraw: false } });
    for (const level of BOT_LEVELS) {
      assert.equal(botReaction(idle, level, () => 0), null);
      assert.equal(chooseBotAction(idle, level, () => 0), null);
    }
  });
});

test('BOT_NAMES are short and unique', () => {
  assert.ok(BOT_NAMES.length >= 18);
  assert.equal(new Set(BOT_NAMES).size, BOT_NAMES.length);
  for (const name of BOT_NAMES) assert.match(name, /^[A-Z][a-z]{2,10}$/);
});

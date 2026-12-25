// Seeded bot rounds with every invariant checked, shared by the simulation and bot tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeck, isPrism, RULES, SUIT_IDS } from '../shared/cards.js';
import { applyAction, createGame, getView, redactEvent, RuleError } from '../shared/engine.js';
import { botReaction, chooseBotAction } from '../shared/bots.js';

export const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

const RULE_IDS = Object.keys(RULES);
export const RULE_SETS = Array.from({ length: 16 }, (_, bits) => Object.fromEntries(RULE_IDS.map((id, i) => [id, Boolean(bits & (1 << i))])));

const allCards = (state) => [...state.drawPile, ...state.discard, ...state.players.flatMap((p) => p.hand)];
const copyOf = (state) => ({
  ...state,
  players: state.players.map((p) => ({ ...p, hand: [...p.hand] })),
  drawPile: [...state.drawPile],
  discard: [...state.discard],
});

function assertConserved(state) {
  const cards = allCards(state);
  assert.equal(cards.length, 112);
  assert.equal(new Set(cards.map((c) => c.id)).size, 112);
}

/** Neither a view nor a redacted event may name a card the viewer can't see. */
function assertNoLeaks(state, events) {
  const top = state.discard.at(-1);
  for (const { id, hand } of state.players) {
    const visible = new Set([...hand, top].map((c) => c.id));
    const seen = JSON.stringify([getView(state, id), events.map((e) => redactEvent(e, id))]).match(/"c\d+"/g) ?? [];
    for (const quoted of seen) assert.ok(visible.has(quoted.slice(1, -1)), `${id} can see ${quoted}`);
  }
}

/** Tries every action every player could send: exactly the ones in `view.legal` must work. */
function assertLegalIsExact(state) {
  const ids = state.players.map((p) => p.id);
  const before = JSON.stringify(state);
  const accepts = (id, action) => applyAction(copyOf(state), id, action);
  const refuses = (id, action, code) => {
    try {
      applyAction(state, id, action);
    } catch (error) {
      if (error instanceof RuleError && (!code || error.code === code)) return;
      throw error;
    }
    assert.fail(`${id} ${JSON.stringify(action)} should be refused`);
  };

  for (const id of ids) {
    const { legal } = getView(state, id);
    const others = ids.filter((other) => other !== id);
    const check = (allowed, action) => (allowed ? accepts : refuses)(id, action);
    check(legal.canDraw, { type: 'draw' });
    check(legal.canPass, { type: 'pass' });
    check(legal.canCall, { type: 'call' });
    for (const targetId of ids) check(legal.catchable.includes(targetId), { type: 'catch', targetId });
    for (const card of allCards(state)) {
      const option = legal.plays[card.id];
      const action = { type: 'play', cardId: card.id };
      if (!option) {
        refuses(id, { ...action, suit: 'tide', targetId: others[0] });
        continue;
      }
      if (option.needsSuit) refuses(id, { ...action, targetId: others[0] }, 'need_suit');
      if (option.needsTarget) refuses(id, { ...action, suit: 'tide' }, 'need_target');
      for (const suit of option.needsSuit ? SUIT_IDS : [undefined]) {
        for (const targetId of option.needsTarget ? others : [undefined]) accepts(id, { ...action, suit, targetId });
      }
    }
  }
  assert.equal(JSON.stringify(state), before, 'a refused action changed the state');
}

/** Plays one round of bots, checking the cards after every action and the views after some. Returns the final state and how many actions it took. */
export function playRound({ levels, rules, seed, firstIndex = 0, probe = 0, maxActions = 2500 }) {
  const rng = seeded(seed);
  const players = levels.map((level, i) => ({ id: `p${i}`, level }));
  const { state, events: opening } = createGame({ players, rules, rng, firstIndex });
  const used = new Set();
  let actions = 0;

  const act = (id, action) => {
    const events = applyAction(state, id, action);
    actions++;
    used.add(action.type).add(events[0].jumpIn ? 'jumpIn' : '');
    for (const e of events) used.add(e.type);
    assertConserved(state);
    if (rng() < probe * 5) assertNoLeaks(state, events);
    if (rng() < probe) assertLegalIsExact(state);
    assert.equal(events.at(-1).type === 'win', state.phase === 'over');
    assert.ok(actions < maxActions, `round did not end within ${maxActions} actions`);
  };

  assertConserved(state);
  assertNoLeaks(state, opening);
  while (state.phase !== 'over') {
    for (const { id, level } of players) {
      const reaction = state.phase !== 'over' && botReaction(getView(state, id), level, rng);
      if (reaction) act(id, reaction);
    }
    if (state.phase === 'over') break;
    const { id, level } = players[state.current];
    const action = chooseBotAction(getView(state, id), level, rng);
    assert.ok(action, 'the bot on turn always has a move');
    act(id, action);
  }
  assert.equal(state.players.find((p) => p.id === state.winnerId).hand.length, 0);
  return { state, actions, used };
}

/** One cast's share of the simulation. Each cast has its own test file so that node runs them side by side. */
export function simulateCast(name, levelAt, { neverSeen = [] } = {}) {
  test(`${name} bots finish every round legally, for 2-6 players and all 16 rule sets`, () => {
    const used = new Set();
    let games = 0;
    for (const rules of RULE_SETS) {
      for (let count = 2; count <= 6; count++) {
        for (let round = 0; round < 10; round++) {
          const seed = games++ * 7919 + name.length;
          try {
            const result = playRound({ levels: Array.from({ length: count }, (_, i) => levelAt(i)), rules, seed, firstIndex: round, probe: 0.04 });
            for (const type of result.used) used.add(type);
          } catch (error) {
            error.message += ` [${name}, ${count} players, seed ${seed}, ${JSON.stringify(rules)}]`;
            throw error;
          }
        }
      }
    }
    const expected = ['play', 'draw', 'pass', 'call', 'catch', 'jumpIn', 'skip', 'flip', 'stack', 'swap', 'rotate', 'reshuffle', 'turn', 'win'];
    assert.deepEqual(expected.filter((type) => !used.has(type)), neverSeen, 'every other action and event should come up');
  });
}

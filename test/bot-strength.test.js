import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playRound, RULE_SETS } from './simulate.js';

test('stronger bots win more often', () => {
  const winRate = (strong, weak, rules) => {
    let wins = 0;
    const games = 1200;
    for (let seed = 0; seed < games; seed++) {
      // Going first is an advantage, so the stronger bot does it in exactly half the rounds.
      const firstIndex = seed % 2;
      if (playRound({ levels: [strong, weak], rules, seed, firstIndex }).state.winnerId === 'p0') wins++;
    }
    return wins / games;
  };
  const [basic, everything] = [RULE_SETS[0], RULE_SETS[15]];
  assert.ok(winRate('normal', 'easy', basic) > 0.55);
  assert.ok(winRate('normal', 'easy', everything) > 0.55);
  assert.ok(winRate('sharp', 'easy', basic) > 0.6);
  // Without the optional rules, luck leaves sharp only 2-3 points above normal: too close to assert here.
  assert.ok(winRate('sharp', 'normal', everything) > 0.55);
});

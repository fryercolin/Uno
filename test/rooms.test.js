import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { botReaction, chooseBotAction } from '../shared/bots.js';
import { getView } from '../shared/engine.js';
import { RoomManager } from '../shared/rooms.js';

const BOT_DELAY = [100, 200];
const RECONNECT_MS = 5000;
const TAKEOVER_MS = 1000;

let manager;
let clients;
let errors;
let rng;

/** Repeatable random numbers (mulberry32). */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function setup(seed = 1, options = {}) {
  rng = seeded(seed);
  clients = [];
  errors = [];
  manager = new RoomManager({
    botDelay: BOT_DELAY, reconnectMs: RECONNECT_MS, takeoverMs: TAKEOVER_MS, rng, onError: (err) => errors.push(err), ...options,
  });
}

class Client {
  constructor(name, { token, onMessage } = {}) {
    this.name = name;
    this.inbox = [];
    this.onMessage = onMessage;
    clients.push(this);
    this.connection = manager.connect((message) => this.take(message));
    this.send({ t: 'hello', name, avatar: 'owl', token });
  }

  take(message) {
    this.audit(message);
    const copy = structuredClone(message);
    this.inbox.push(copy);
    if (copy.t === 'welcome') Object.assign(this, { id: copy.playerId, token: copy.token });
    if (copy.t === 'room') this.room = copy.room;
    if (copy.t === 'game') this.view = copy.view;
    this.onMessage?.(copy);
  }

  /** Runs on every message in every test: nobody else's cards or token may appear, whatever the message is. */
  audit(message) {
    const text = JSON.stringify(message);
    if (message.t !== 'welcome') assert.ok(!text.includes('token'), text);
    for (const other of clients) if (other.token && other.id !== (this.id ?? message.playerId)) assert.ok(!text.includes(other.token));
    const game = [...manager.rooms.values()].find((r) => r.seats.some((s) => s.id === this.id && s.session))?.game;
    if (!game) return;
    const mentioned = new Set(text.match(/\bc\d{1,3}\b/g));
    for (const { id } of game.players) {
      if (id === this.id) continue;
      for (const card of getView(game, id).hand) assert.ok(!mentioned.has(card.id), `${this.name} was sent ${card.id}, held by ${id}`);
    }
  }

  send(message) { this.connection.receive(message); }
  act(action) { this.send({ t: 'action', action }); }
  close() { this.connection.close(); }
  last(t) { return this.inbox.findLast((m) => m.t === t); }
  /** Sends and returns the error code it caused, if any. */
  try(message) {
    this.inbox.length = 0;
    this.send(message);
    return this.last('error')?.code;
  }
}

/** A table with the given people at it; the first one is the host. */
function table(...names) {
  const [host, ...guests] = names.map((name) => new Client(name));
  host.send({ t: 'create' });
  for (const guest of guests) guest.send({ t: 'join', code: host.room.code });
  return [host, ...guests];
}

const roomOf = (client) => manager.rooms.get(client.room.code);
const current = (people) => people.find((c) => c.id === c.view.currentId);

/** Advances mocked time in small steps, so timers set by timers fire when they should. */
function pass(ms, step = 10) {
  for (let t = 0; t < ms; t += step) mock.timers.tick(step);
}

/** Every person plays like a bot would, by sending messages, until the round ends. */
function playRound(people, limit = 3000) {
  for (let i = 0; i < limit; i++) {
    if (people[0].room.status === 'over') return;
    for (const person of people) {
      const reaction = person.view.currentId !== person.id && botReaction(person.view, 'normal', rng);
      if (reaction) person.act(reaction);
    }
    const mover = current(people);
    if (mover && people[0].room.status === 'playing') mover.act(chooseBotAction(mover.view, 'normal', rng));
    else pass(20);
  }
  assert.fail('the round did not end');
}

const card = (id, suit, kind, value = null) => ({ id, suit, kind, value });

/** Puts chosen cards in play. Card ids start at c900 so they never clash with the real deck. */
function rig(client, { hands, top, currentId }) {
  const { game } = roomOf(client);
  for (const player of game.players) if (hands[player.id]) player.hand = hands[player.id];
  if (top) {
    game.discard.push(top);
    game.suit = top.suit;
  }
  if (currentId) game.current = game.players.findIndex((p) => p.id === currentId);
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  setup();
});
afterEach(() => {
  manager.dispose();
  mock.timers.reset();
  assert.deepEqual(errors, []);
});

describe('lobby', () => {
  it('creates a table and lets others join by code, in any letter case', () => {
    const host = new Client('Ada');
    host.send({ t: 'create' });
    assert.match(host.room.code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
    const guest = new Client('Bo');
    guest.send({ t: 'join', code: ` ${host.room.code.toLowerCase()} ` });
    assert.deepEqual(guest.room, host.room);
    assert.deepEqual(host.room, {
      code: host.room.code,
      hostId: host.id,
      status: 'lobby',
      rules: { stacking: false, jumpIn: false, sevenZero: false, drawUntilPlayable: false },
      turnSeconds: 30,
      maxSeats: 6,
      seats: [host, guest].map((c) => (
        { id: c.id, name: c.name, avatar: 'owl', isBot: false, level: null, connected: true, wins: 0, points: 0 })),
    });
  });

  it('cleans names and avatars', () => {
    const cases = [
      ['  Ada \n Lovelace\t', 'Ada Lovelace'],
      ['\u0000\u0007Zed\u202e\u200b', 'Zed'],
      ['x'.repeat(5000), 'x'.repeat(16)],
      [`${'a'.repeat(15)}\u{1f98a}`, 'a'.repeat(15)],
      ['', 'Player'], ['   ', 'Player'], [42, 'Player'], [null, 'Player'], [{ toString: 'x' }, 'Player'],
    ];
    for (const [raw, expected] of cases) {
      const client = new Client(raw);
      client.send({ t: 'create' });
      assert.equal(client.room.seats[0].name, expected);
    }
    const [host] = table('Ada');
    host.send({ t: 'hello', name: 'Grace', avatar: '__proto__' });
    assert.equal(host.last('welcome').resumed, true);
    assert.equal(host.room.seats[0].name, 'Grace');
    assert.equal(host.room.seats[0].avatar, 'owl');
    host.send({ t: 'hello', avatar: 'frog' });
    assert.deepEqual([host.room.seats[0].name, host.room.seats[0].avatar], ['Grace', 'frog']);
  });

  it('keeps host powers with the host, and out of a running round', () => {
    const [host, guest] = table('Ada', 'Bo');
    const orders = [{ t: 'settings', turnSeconds: 15 }, { t: 'addBot', level: 'easy' }, { t: 'start' }];
    for (const order of [...orders, { t: 'removeSeat', playerId: host.id }]) assert.equal(guest.try(order), 'not_host');
    assert.equal(host.try({ t: 'start' }), undefined);
    for (const order of orders) assert.equal(host.try(order), 'in_progress');
    assert.equal(host.room.seats.length, 2);
  });

  it('lets the host remove a person mid-round, and a bot finishes their hand', () => {
    const [host, stalling, other] = table('Ada', 'Bo', 'Cy');
    host.send({ t: 'addBot', level: 'easy' });
    host.send({ t: 'start' });
    const bot = host.room.seats.find((s) => s.isBot);
    assert.equal(host.try({ t: 'removeSeat', playerId: bot.id }), 'in_progress');
    assert.equal(other.try({ t: 'removeSeat', playerId: stalling.id }), 'not_host');
    assert.equal(host.try({ t: 'removeSeat', playerId: stalling.id }), undefined);
    assert.deepEqual(stalling.last('left'), { t: 'left', reason: 'removed' });
    assert.equal(stalling.try({ t: 'join', code: host.room.code }), 'in_progress');
    playRound([host, other]);
    assert.ok(!host.room.seats.some((s) => s.id === stalling.id));
  });

  it('gives a name to someone whose name would look empty', () => {
    for (const blank of ['\u3164', '\u115f\u115f', '\u2800', '\u200b', ' \t ']) {
      const [host] = table(blank);
      assert.equal(host.room.seats[0].name, 'Player');
    }
  });

  it('validates settings as a whole before applying any of them', () => {
    const [host] = table('Ada');
    host.send({ t: 'settings', rules: { stacking: true, cheat: true }, turnSeconds: 60 });
    assert.equal(host.room.rules.stacking, true);
    assert.ok(!('cheat' in host.room.rules));
    assert.equal(host.room.turnSeconds, 60);
    const bad = [
      { rules: { jumpIn: true, sevenZero: 'yes' } }, { rules: [] }, { rules: null }, { rules: { jumpIn: 1 } },
      { rules: { jumpIn: true }, turnSeconds: 1 }, { turnSeconds: '30' }, { turnSeconds: NaN }, { turnSeconds: null },
    ];
    for (const patch of bad) assert.equal(host.try({ t: 'settings', ...patch }), 'bad_message', JSON.stringify(patch));
    assert.equal(roomOf(host).rules.jumpIn, false);
    assert.equal(roomOf(host).turnSeconds, 60);
  });

  it('adds and removes seats', () => {
    const [host, guest] = table('Ada', 'Bo');
    assert.equal(host.try({ t: 'addBot', level: 'godlike' }), 'bad_message');
    for (const level of ['easy', 'normal', 'sharp', 'easy']) host.send({ t: 'addBot', level });
    assert.equal(host.try({ t: 'addBot', level: 'easy' }), 'room_full');
    assert.equal(new Client('Cy').try({ t: 'join', code: host.room.code }), 'room_full');
    const bots = host.room.seats.filter((s) => s.isBot);
    assert.deepEqual(bots.map((s) => s.level), ['easy', 'normal', 'sharp', 'easy']);
    assert.equal(new Set(host.room.seats.map((s) => s.name)).size, 6);

    host.send({ t: 'removeSeat', playerId: bots[1].id });
    assert.equal(host.room.seats.length, 5);
    host.send({ t: 'removeSeat', playerId: guest.id });
    assert.deepEqual(guest.last('left'), { t: 'left', reason: 'removed' });
    assert.equal(guest.try({ t: 'emote', id: 'wave' }), 'no_room');
    assert.equal(host.try({ t: 'removeSeat', playerId: host.id }), 'bad_message');
    assert.equal(host.try({ t: 'removeSeat', playerId: 'nobody' }), 'bad_message');
    assert.equal(host.room.seats.length, 4);
  });

  it('refuses unknown codes, running rounds, too few players and too many tables', () => {
    manager.dispose();
    setup(1, { maxRooms: 2 });
    const [host, guest] = table('Ada', 'Bo');
    const [alone] = table('Cy');
    assert.equal(alone.try({ t: 'start' }), 'bad_message');
    host.send({ t: 'start' });
    const late = new Client('Di');
    for (const code of ['ZZZZZ', '', null, undefined, 7, {}, '__proto__', 'x'.repeat(4000)]) {
      assert.equal(late.try({ t: 'join', code }), 'no_room');
    }
    assert.equal(late.try({ t: 'join', code: host.room.code }), 'in_progress');
    assert.equal(late.try({ t: 'create' }), 'room_full');
    assert.equal(guest.try({ t: 'join', code: host.room.code }), undefined); // already there: just a refresh
  });

  it('moves a player out of their old table when they create or join another', () => {
    const [host, guest] = table('Ada', 'Bo');
    const [other] = table('Cy');
    guest.send({ t: 'join', code: other.room.code });
    assert.equal(guest.room.code, other.room.code);
    assert.equal(host.room.seats.length, 1);
    const oldCode = host.room.code;
    host.send({ t: 'create' });
    assert.notEqual(host.room.code, oldCode);
    assert.equal(manager.rooms.has(oldCode), false);
    assert.equal(manager.rooms.size, 2);
    // A failed join leaves you where you are.
    assert.equal(guest.try({ t: 'join', code: 'QQQQ' }), 'no_room');
    assert.ok(roomOf(guest).seats.some((s) => s.id === guest.id));
  });

  it('relays emotes to everyone at the table', () => {
    const [host, guest] = table('Ada', 'Bo');
    const [stranger] = table('Cy');
    guest.send({ t: 'emote', id: 'laugh' });
    assert.deepEqual(host.last('emote'), { t: 'emote', playerId: guest.id, id: 'laugh' });
    assert.ok(guest.last('emote'));
    assert.equal(stranger.last('emote'), undefined);
    assert.equal(guest.try({ t: 'emote', id: 'constructor' }), 'bad_message');
  });
});

describe('rounds', () => {
  it('plays full games between people, with every rule on, keeping score and starting left of the winner', () => {
    for (let seed = 1; seed <= 12; seed++) {
      manager.dispose();
      setup(seed);
      const people = table('Ada', 'Bo', 'Cy', 'Di');
      const [host] = people;
      host.send({ t: 'settings', rules: { stacking: true, jumpIn: true, sevenZero: true, drawUntilPlayable: true } });
      const wins = new Map(people.map((p) => [p.id, 0]));
      const points = new Map(wins);
      let expectedFirst = null;
      for (let round = 0; round < 3; round++) {
        host.send({ t: 'start' });
        const start = host.last('game').events[0];
        assert.equal(start.type, 'start');
        if (expectedFirst) assert.equal(start.firstId, expectedFirst);
        playRound(people);
        const { winnerId, points: won } = host.view;
        wins.set(winnerId, wins.get(winnerId) + 1);
        points.set(winnerId, points.get(winnerId) + won);
        for (const person of people) {
          assert.equal(person.view.phase, 'over');
          assert.equal(person.last('game').events.at(-1).type, 'win');
          assert.equal(person.last('game').turnEndsAt, null);
        }
        expectedFirst = people[(people.findIndex((p) => p.id === winnerId) + 1) % people.length].id;
      }
      for (const seat of host.room.seats) assert.deepEqual([seat.wins, seat.points], [wins.get(seat.id), points.get(seat.id)]);
    }
  });

  it('plays full games of one person and five bots, at every level', () => {
    for (let seed = 1; seed <= 6; seed++) {
      manager.dispose();
      setup(seed);
      const [host] = table('Ada');
      host.send({ t: 'settings', rules: { stacking: seed % 2 === 0, jumpIn: true, sevenZero: seed % 3 === 0 }, turnSeconds: 0 });
      for (const level of ['easy', 'normal', 'sharp', 'normal', 'easy']) host.send({ t: 'addBot', level });
      host.send({ t: 'start' });
      playRound([host], 20_000);
      assert.equal(host.room.status, 'over');
      assert.equal(host.room.seats.reduce((sum, s) => sum + s.wins, 0), 1);
    }
  });

  it('tells players who may not move that they may not', () => {
    const people = table('Ada', 'Bo');
    assert.equal(people[0].try({ t: 'action', action: { type: 'draw' } }), 'game_over');
    people[0].send({ t: 'start' });
    const mover = current(people);
    const waiting = people.find((p) => p !== mover);
    assert.equal(waiting.try({ t: 'action', action: { type: 'draw' } }), 'not_your_turn');
    assert.ok(waiting.last('error').message.length > 5);
    assert.equal(mover.try({ t: 'action', action: { type: 'pass' } }), 'bad_action');
    const theirs = waiting.view.hand[0].id;
    assert.equal(mover.try({ t: 'action', action: { type: 'play', cardId: theirs } }), 'illegal_card');
  });

  it('lets people join, leave and change rules between rounds', () => {
    const people = table('Ada', 'Bo');
    const [host] = people;
    host.send({ t: 'start' });
    playRound(people);
    const guest = new Client('Cy');
    guest.send({ t: 'join', code: host.room.code });
    assert.equal(guest.last('game'), undefined);
    host.send({ t: 'settings', rules: { stacking: true } });
    host.send({ t: 'addBot' });
    host.send({ t: 'start' });
    assert.equal(guest.view.players.length, 4);
    assert.equal(guest.view.rules.stacking, true);
    assert.equal(guest.view.hand.length, 7);
  });
});

describe('turn timer', () => {
  function timedTable(seconds = 15) {
    const people = table('Ada', 'Bo');
    people[0].send({ t: 'settings', turnSeconds: seconds });
    people[0].send({ t: 'start' });
    return people;
  }

  it('draws and passes for a player who runs out of time', () => {
    const people = timedTable();
    for (let turn = 0; turn < 20; turn++) {
      const mover = current(people);
      const before = mover.view;
      assert.equal(mover.last('game').turnEndsAt, Date.now() + 15_000);
      assert.equal(mover.last('game').serverNow, Date.now());
      mock.timers.tick(14_999);
      assert.equal(mover.view.currentId, mover.id);
      mock.timers.tick(1);
      assert.notEqual(mover.view.currentId, mover.id);
      assert.equal(mover.view.hand.length, before.hand.length + 1);
      const types = mover.last('game').events.map((e) => e.type);
      assert.equal(types[0], 'draw');
      assert.equal(types.at(-1), 'turn');
    }
  });

  it('restarts the clock for each turn, never within one', () => {
    const people = timedTable();
    const mover = current(people);
    const other = people.find((p) => p !== mover);
    rig(mover, { hands: { [mover.id]: [card('c901', 'tide', 'num', 1), card('c902', 'tide', 'num', 2)] }, top: card('c900', 'tide', 'num', 5) });
    const { turnEndsAt } = mover.last('game');
    mock.timers.tick(5000);
    mover.act({ type: 'call' });
    assert.equal(mover.last('game').turnEndsAt, turnEndsAt);
    mock.timers.tick(5000);
    mover.act({ type: 'play', cardId: 'c901' });
    assert.equal(mover.last('game').turnEndsAt, Date.now() + 15_000);
    const count = other.view.hand.length;
    mock.timers.tick(5001); // when the first player's clock would have run out
    assert.equal(other.view.currentId, other.id);
    assert.equal(other.view.hand.length, count);
  });

  it('takes a waiting stack when time runs out', () => {
    const people = table('Ada', 'Bo');
    people[0].send({ t: 'settings', rules: { stacking: true }, turnSeconds: 15 });
    people[0].send({ t: 'start' });
    const mover = current(people);
    const other = people.find((p) => p !== mover);
    rig(mover, { hands: { [mover.id]: [card('c901', 'tide', 'plus2'), card('c902', 'tide', 'num', 2), card('c903', 'tide', 'num', 3)] }, top: card('c900', 'tide', 'num', 5) });
    mover.act({ type: 'play', cardId: 'c901' });
    assert.equal(other.view.pendingDraw, 2);
    mock.timers.tick(15_000);
    assert.equal(other.view.hand.length, 9);
    assert.equal(other.view.currentId, mover.id);
  });

  it('has no clock when switched off', () => {
    const people = timedTable(0);
    const mover = current(people);
    assert.equal(mover.last('game').turnEndsAt, null);
    mock.timers.tick(3_600_000);
    assert.equal(mover.view.currentId, mover.id);
  });
});

describe('bots', () => {
  it('waits a human-feeling time before moving', () => {
    const [host] = table('Ada');
    host.send({ t: 'addBot', level: 'normal' });
    host.send({ t: 'start' });
    const bot = host.room.seats[1];
    if (host.view.currentId === host.id) host.act({ type: 'draw' });
    if (host.view.currentId === host.id) host.act({ type: 'pass' });
    assert.equal(host.view.currentId, bot.id);
    assert.equal(host.last('game').turnEndsAt, null);
    const messages = host.inbox.length;
    pass(BOT_DELAY[0] - 10);
    assert.equal(host.inbox.length, messages);
    pass(BOT_DELAY[1] * 2 + 20);
    assert.ok(host.inbox.length > messages);
  });

  /** Ada has just gone down to one card without calling; Bo is next and a sharp bot sits third. */
  function forgetful() {
    const people = table('Ada', 'Bo');
    const [host, guest] = people;
    host.send({ t: 'addBot', level: 'sharp' });
    host.send({ t: 'start' });
    rig(host, {
      hands: { [host.id]: [card('c901', 'tide', 'num', 1), card('c902', 'dusk', 'num', 2)] },
      top: card('c900', 'tide', 'num', 5),
      currentId: host.id,
    });
    host.act({ type: 'play', cardId: 'c901' });
    assert.equal(guest.view.currentId, guest.id);
    assert.deepEqual(guest.view.legal.catchable, [host.id]);
    return people;
  }

  it('catches a forgotten call out of turn, but not at once', () => {
    let caught = 0;
    for (let seed = 1; seed <= 10; seed++) {
      manager.dispose();
      setup(seed);
      const [host] = forgetful();
      pass(BOT_DELAY[0]);
      assert.equal(host.view.hand.length, 1);
      pass(BOT_DELAY[1] * 2);
      if (host.view.hand.length === 3) caught += 1;
    }
    assert.ok(caught >= 7, `${caught} of 10`);
  });

  it('drops a planned catch when the player calls first, or when the turn has moved on', () => {
    for (let seed = 1; seed <= 10; seed++) {
      manager.dispose();
      setup(seed);
      const [host] = forgetful();
      pass(BOT_DELAY[0]);
      host.act({ type: 'call' });
      assert.equal(host.last('error'), undefined);
      pass(BOT_DELAY[1] * 3);
      assert.equal(host.view.hand.length, 1);
    }
  });

  it('jumps in with an identical card', () => {
    let jumps = 0;
    for (let seed = 1; seed <= 10; seed++) {
      manager.dispose();
      setup(seed);
      const [host, guest] = table('Ada', 'Bo');
      host.send({ t: 'settings', rules: { jumpIn: true } });
      host.send({ t: 'addBot', level: 'sharp' });
      host.send({ t: 'start' });
      const bot = host.room.seats[2];
      rig(host, {
        hands: {
          [host.id]: [card('c901', 'tide', 'num', 1), card('c902', 'dusk', 'num', 2), card('c903', 'dusk', 'num', 3)],
          [bot.id]: [card('c904', 'tide', 'num', 1), card('c905', 'dusk', 'num', 4), card('c906', 'dusk', 'num', 6)],
        },
        top: card('c900', 'tide', 'num', 5),
        currentId: host.id,
      });
      host.act({ type: 'play', cardId: 'c901' });
      assert.equal(guest.view.currentId, guest.id);
      pass(BOT_DELAY[1] * 2);
      jumps += guest.inbox.some((m) => m.t === 'game' && m.events.some((e) => e.type === 'play' && e.playerId === bot.id && e.jumpIn));
    }
    assert.ok(jumps >= 7, `${jumps} of 10`);
  });
});

describe('leaving and coming back', () => {
  it('hands a disconnected player their seat back when they return with their token', () => {
    const people = table('Ada', 'Bo', 'Cy');
    people[0].send({ t: 'start' });
    const mover = current(people);
    const watcher = people.find((p) => p !== mover);
    mover.close();
    assert.equal(watcher.room.seats.find((s) => s.id === mover.id).connected, false);
    assert.equal(watcher.last('game').turnEndsAt, null);
    pass(TAKEOVER_MS + BOT_DELAY[1] * 2 + 20);
    assert.ok(watcher.last('game').events.length > 0, 'a bot moved for them');

    const back = new Client(mover.name, { token: mover.token });
    assert.deepEqual(back.inbox.map((m) => m.t), ['welcome', 'room', 'game']);
    assert.equal(back.last('welcome').resumed, true);
    assert.equal(back.id, mover.id);
    assert.equal(back.token, mover.token);
    assert.deepEqual(back.last('game').events, []);
    assert.deepEqual(back.view.hand, getView(roomOf(watcher).game, mover.id).hand);
    assert.equal(watcher.room.seats.find((s) => s.id === mover.id).connected, true);
    playRound([back, ...people.filter((p) => p !== mover)]);
  });

  it('does not cost a turn to refresh the page, but leaving for good hands over at once', () => {
    for (const leaves of [false, true]) {
      setup(3);
      const people = table('Ada', 'Bo', 'Cy');
      people[0].send({ t: 'start' });
      const mover = current(people);
      const watcher = people.find((p) => p !== mover);
      const moves = () => watcher.inbox.filter((m) => m.t === 'game' && m.events.some((e) => e.playerId === mover.id && ['play', 'draw', 'pass'].includes(e.type))).length;
      const hand = mover.view.hand;
      if (leaves) mover.send({ t: 'leave' });
      else mover.close();
      pass(TAKEOVER_MS - 50);
      assert.equal(moves() > 0, leaves);
      if (leaves) continue;
      const back = new Client(mover.name, { token: mover.token });
      assert.deepEqual(back.view.hand, hand);
      assert.equal(back.view.currentId, back.id);
      back.close();
      pass(TAKEOVER_MS + BOT_DELAY[1]);
      assert.ok(moves() > 0, 'a bot steps in once the grace period is over');
    }
  });

  it('stops the stand-in bot when the player returns before it moves', () => {
    const people = table('Ada', 'Bo');
    people[0].send({ t: 'start' });
    const mover = current(people);
    mock.timers.tick(29_000);
    mover.close();
    mock.timers.tick(50);
    const back = new Client(mover.name, { token: mover.token });
    assert.equal(back.last('game').turnEndsAt, Date.now() + 8000);
    pass(BOT_DELAY[1] * 3);
    assert.equal(back.view.currentId, back.id);
    // Dropping again cannot stretch the turn any further.
    const { turnEndsAt } = back.last('game');
    back.close();
    const again = new Client(mover.name, { token: mover.token });
    assert.equal(again.last('game').turnEndsAt, turnEndsAt);
  });

  it('lets the newest connection win when the old one is still open', () => {
    const [host, guest] = table('Ada', 'Bo');
    host.send({ t: 'start' });
    const second = new Client('Ada', { token: host.token });
    assert.deepEqual(host.last('left'), { t: 'left', reason: 'closed' });
    assert.equal(second.id, host.id);
    assert.equal(guest.room.seats.length, 2);
    host.inbox.length = 0;
    guest.send({ t: 'emote', id: 'wave' });
    assert.equal(host.inbox.length, 0);
    assert.equal(host.try({ t: 'action', action: { type: 'draw' } }), 'bad_message');
    host.close(); // the old socket closing late must not mark the seat as gone
    assert.equal(guest.room.seats[0].connected, true);
    assert.ok(second.last('room'));
  });

  it('gives a stranger with a wrong token a fresh identity', () => {
    const [host] = table('Ada');
    for (const token of ['nope', '', '__proto__', {}, 7, host.id, `${host.token}x`]) {
      const stranger = new Client('Eve', { token });
      assert.equal(stranger.last('welcome').resumed, false);
      assert.notEqual(stranger.id, host.id);
      assert.match(stranger.token, /^[0-9a-f]{48}$/);
    }
  });

  it('keeps a mid-round leaver at the table until the round ends', () => {
    const [host, guest, third] = table('Ada', 'Bo', 'Cy');
    host.send({ t: 'start' });
    guest.send({ t: 'leave' });
    assert.deepEqual(guest.last('left'), { t: 'left', reason: 'left' });
    const seat = host.room.seats[1];
    assert.deepEqual([seat.id, seat.name, seat.connected], [guest.id, 'Bo', false]);
    assert.equal(guest.try({ t: 'join', code: host.room.code }), 'in_progress');
    playRound([host, third]);
    assert.deepEqual(host.room.seats.map((s) => s.id), [host.id, third.id]);
    // Everyone heard the result while the leaver was still listed.
    const [resultAt, dropAt] = [(m) => m.view?.phase === 'over', (m) => m.room?.status === 'over'].map((f) => host.inbox.findIndex(f));
    assert.ok(resultAt < dropAt);
    guest.send({ t: 'join', code: host.room.code });
    assert.equal(host.room.seats.length, 3);
    host.send({ t: 'start' });
    assert.equal(host.room.status, 'playing');
  });

  it('starts left of a winner who is no longer there', () => {
    const [host, guest, third, fourth] = table('Ada', 'Bo', 'Cy', 'Di');
    host.send({ t: 'start' });
    guest.send({ t: 'leave' });
    third.send({ t: 'leave' });
    rig(host, {
      hands: {
        [host.id]: [card('c901', 'tide', 'num', 1), card('c902', 'tide', 'num', 2), card('c903', 'tide', 'num', 3)],
        [guest.id]: [card('c904', 'tide', 'num', 4)],
      },
      top: card('c900', 'tide', 'num', 5),
      currentId: host.id,
    });
    host.act({ type: 'play', cardId: 'c901' });
    pass(BOT_DELAY[1] * 3);
    assert.equal(host.view.winnerId, guest.id);
    assert.deepEqual(host.room.seats.map((s) => s.id), [host.id, fourth.id]);
    host.send({ t: 'start' });
    assert.equal(host.last('game').events[0].firstId, fourth.id);
  });

  it('drops people who stay away: from the lobby after a while, from a round when it ends', () => {
    const [host, guest, third] = table('Ada', 'Bo', 'Cy');
    guest.close();
    mock.timers.tick(RECONNECT_MS - 1);
    assert.equal(host.room.seats.length, 3);
    mock.timers.tick(1);
    assert.equal(host.room.seats.length, 2);
    assert.equal(new Client('Bo', { token: guest.token }).last('welcome').resumed, false);

    host.send({ t: 'settings', turnSeconds: 0 });
    host.send({ t: 'start' });
    third.close();
    pass(RECONNECT_MS + 100);
    assert.equal(host.room.seats.length, 2);
    const back = new Client('Cy', { token: third.token }); // still their seat while the round runs
    assert.equal(back.last('welcome').resumed, true);
    back.close();
    pass(RECONNECT_MS + 100);
    playRound([host]);
    assert.equal(host.room.seats.length, 1);
    assert.equal(new Client('Cy', { token: third.token }).last('welcome').resumed, false);
  });

  it('passes hosting on: at once when the host leaves, after a grace when they drop', () => {
    const [host, guest, third] = table('Ada', 'Bo', 'Cy');
    host.send({ t: 'leave' });
    assert.equal(guest.room.hostId, guest.id);
    guest.close();
    assert.equal(third.room.hostId, guest.id);
    pass(RECONNECT_MS);
    assert.equal(third.room.hostId, third.id);
    assert.equal(third.try({ t: 'addBot', level: 'easy' }), undefined);
  });

  it('passes hosting on mid-round and skips people who are offline', () => {
    const [host, guest, third] = table('Ada', 'Bo', 'Cy');
    host.send({ t: 'start' });
    guest.close();
    host.send({ t: 'leave' });
    assert.equal(third.room.hostId, third.id);
  });

  it('closes a table once nobody can come back to it', () => {
    const [host, guest] = table('Ada', 'Bo');
    host.send({ t: 'addBot', level: 'easy' });
    host.send({ t: 'leave' });
    assert.equal(manager.rooms.size, 1);
    guest.send({ t: 'leave' });
    assert.equal(manager.rooms.size, 0);
    guest.send({ t: 'leave' });
    assert.equal(guest.last('error'), undefined);
  });

  it('holds the game still while everyone is offline, then closes the table', () => {
    const [host] = table('Ada');
    host.send({ t: 'addBot', level: 'sharp' });
    host.send({ t: 'start' });
    const room = roomOf(host);
    const before = JSON.stringify([room.game.current, room.game.players]);
    host.close();
    pass(RECONNECT_MS - 1000);
    assert.equal(JSON.stringify([room.game.current, room.game.players]), before);
    const back = new Client('Ada', { token: host.token });
    if (back.view.currentId === back.id) assert.ok(back.last('game').turnEndsAt - Date.now() <= 30_000);
    back.close();
    mock.timers.tick(RECONNECT_MS);
    assert.equal(manager.rooms.size, 0);
    const late = new Client('Ada', { token: host.token });
    assert.equal(late.last('welcome').resumed, false);
    assert.notEqual(late.id, host.id);
  });
});

describe('hostile input', () => {
  const junk = [
    undefined, null, 0, 'hello', [], [1], {}, { t: null }, { t: 7 }, { t: '__proto__' }, { t: 'constructor' }, { t: ['create'] },
    { t: 'toString' }, JSON.parse('{"__proto__":{"t":"create"}}'), Object.create({ t: 'create' }),
  ];
  const junkActions = [
    undefined, null, 'draw', [], {}, { type: null }, { type: '__proto__' }, { type: 'win' }, { type: 'play' },
    { type: 'play', cardId: 5 }, { type: 'play', cardId: '__proto__' }, { type: 'play', cardId: 'constructor' }, { type: 'play', cardId: ['c1'] },
    { type: 'play', cardId: 'c1', suit: '__proto__' }, { type: 'play', cardId: 'c1', suit: { ember: 1 } },
    { type: 'play', cardId: 'c1', targetId: '__proto__' }, { type: 'play', cardId: 'c1', targetId: {} },
    { type: 'catch', targetId: 'nobody' }, { type: 'catch', targetId: [] }, Object.create({ type: 'draw' }),
  ];

  it('asks for a hello first', () => {
    const inbox = [];
    const connection = manager.connect((m) => inbox.push(m));
    connection.receive({ t: 'ping' });
    assert.deepEqual(inbox.pop(), { t: 'pong' });
    for (const message of [...junk, { t: 'create' }, { t: 'action', action: { type: 'draw' } }, { t: 'leave' }]) {
      connection.receive(message);
      assert.equal(inbox.pop().code, 'bad_message');
    }
    connection.close();
    connection.close();
    connection.receive({ t: 'hello', name: 'x' });
    assert.equal(inbox.length, 0);
  });

  it('turns junk away without touching the table', () => {
    const people = table('Ada', 'Bo');
    people[0].send({ t: 'start' });
    const mover = current(people);
    const other = people.find((p) => p !== mover);
    const { game } = roomOf(mover);
    const before = JSON.stringify(game);
    other.inbox.length = 0;
    for (const message of junk) assert.equal(mover.try(message), 'bad_message');
    for (const action of junkActions) assert.equal(mover.try({ t: 'action', action }), 'bad_message', JSON.stringify(action));
    assert.equal(mover.try({ t: 'action', action: { type: 'catch' } }), 'bad_action');
    assert.equal(mover.try({ t: 'action', action: { type: 'play', cardId: 'c999' } }), 'illegal_card');
    assert.equal(JSON.stringify(game), before);
    assert.equal(other.inbox.length, 0);
    assert.equal({}.t, undefined);
    playRound(people);
  });

  it('survives random messages from a player in the middle of a game', () => {
    const values = [undefined, null, true, -1, 1e99, '', 'c1', 'tide', '__proto__', [], {}, 'draw', 'play', 'catch', 'call', 'pass'];
    const pick = (list) => list[Math.floor(rng() * list.length)];
    const [host, guest] = table('Ada', 'Bo');
    host.send({ t: 'start' });
    for (let i = 0; i < 3000; i++) {
      const action = { type: pick(values), cardId: pick(values), suit: pick(values), targetId: pick([...values, host.id]) };
      guest.send({ t: pick(['action', 'emote', 'settings', 'join', 'removeSeat', 'addBot', 'start']), action, id: pick(values), code: pick(values), rules: pick(values), level: pick(values), playerId: pick(values) });
    }
    assert.equal(guest.room.code, host.room.code);
    assert.equal(manager.rooms.size, 1);
  });

  it('copes with a client that answers in the middle of a broadcast, or whose connection throws', () => {
    const [host, guest] = table('Ada', 'Bo');
    host.onMessage = (m) => {
      if (m.t === 'room' && m.room.status === 'lobby' && m.room.seats.length < 4) host.send({ t: 'addBot', level: 'easy' });
    };
    host.send({ t: 'settings', turnSeconds: 0 });
    assert.equal(guest.room.seats.length, 4);
    assert.deepEqual(guest.room, host.room);
    host.connection.close();

    const broken = manager.connect(() => { throw new Error('socket is gone'); });
    broken.receive({ t: 'hello', name: 'Cy' });
    broken.receive({ t: 'join', code: guest.room.code });
    assert.equal(guest.room.seats.length, 5);
    assert.ok(errors.splice(0).every((e) => e.message === 'socket is gone'));
  });

  it('does nothing after dispose', () => {
    const [host] = table('Ada');
    host.send({ t: 'addBot', level: 'easy' });
    host.send({ t: 'start' });
    manager.dispose();
    host.inbox.length = 0;
    pass(5000);
    host.send({ t: 'emote', id: 'wave' });
    host.close();
    assert.equal(host.inbox.length, 0);
    assert.equal(manager.rooms.size, 0);
  });
});

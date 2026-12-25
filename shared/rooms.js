// Tables, seats, sessions and turn timing. Knows nothing about sockets: a transport calls connect(send) and
// feeds it message objects, so the same class runs on the server and in the browser for offline practice.
//
// Everything runs through #run(), one task at a time, so a send() that answers synchronously cannot interleave
// with a half-finished broadcast.

import {
  AVATARS, BOT_LEVELS, DEFAULT_RULES, DEFAULT_TURN_SECONDS, EMOTES, MAX_SEATS, MIN_PLAYERS, SUIT_IDS, TURN_SECONDS_CHOICES,
} from './cards.js';
import { RuleError, applyAction, createGame, getView, redactEvent } from './engine.js';
import { BOT_NAMES, botReaction, chooseBotAction } from './bots.js';

const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const NAME_LENGTH = 16;
const TAKEOVER_LEVEL = 'normal';
const HOST_GRACE_MS = 10_000;
const RESUME_GRACE_MS = 8_000;

const MESSAGES = {
  no_room: "We couldn't find that table. Check the code and try again.",
  room_full: 'That table is full.',
  in_progress: 'A round is being played. Wait for it to finish.',
  not_host: 'Only the host can do that.',
  bad_message: "That didn't work. Try again.",
};

/** A request we turn down. Reported to the sender, never thrown out of the manager. */
class Refusal extends Error {
  constructor(code, message = MESSAGES[code]) {
    super(message);
    this.code = code;
  }
}

const secureRandom = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const randomHex = (bytes) =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const field = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);

/** Printable, single-spaced and at most 16 UTF-16 units without cutting an emoji in half. '' if nothing is left. */
function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  // Default_Ignorable and U+2800 look blank without being spaces.
  const text = raw.slice(0, 200).replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').trim();
  let name = '';
  for (const char of text) {
    if (name.length + char.length > NAME_LENGTH) break;
    name += char;
  }
  return name.trim();
}

/** Rebuilds a client action from known-good parts, so the engine never sees an unexpected key or type. */
function cleanAction(raw, room) {
  if (!isObject(raw)) throw new Refusal('bad_message');
  const type = field(raw, 'type');
  const target = () => {
    const id = field(raw, 'targetId');
    if (id === undefined || id === null) return undefined;
    if (!room.seats.some((s) => s.id === id)) throw new Refusal('bad_message');
    return id;
  };
  if (type === 'draw' || type === 'pass' || type === 'call') return { type };
  if (type === 'catch') return { type, targetId: target() };
  if (type !== 'play') throw new Refusal('bad_message');

  const cardId = field(raw, 'cardId');
  const suit = field(raw, 'suit') ?? undefined;
  if (typeof cardId !== 'string' || !/^c\d{1,3}$/.test(cardId)) throw new Refusal('bad_message');
  if (suit !== undefined && !SUIT_IDS.includes(suit)) throw new Refusal('bad_message');
  const action = { type, cardId };
  const targetId = target();
  if (suit) action.suit = suit;
  if (targetId) action.targetId = targetId;
  return action;
}

const playedByBot = (seat) => seat.isBot || !seat.connected;

/** Is this off-turn move open to the viewer at this moment? */
function reactionOpen(view, action) {
  if (view.phase === 'over') return false;
  if (action.type === 'call') return view.legal.canCall;
  if (action.type === 'catch') return view.legal.catchable.includes(action.targetId);
  return action.type === 'play' && view.legal.plays[action.cardId]?.jumpIn === true;
}

function reactionOpenings(view) {
  const me = view.players.find((p) => p.id === view.you);
  const jumps = Object.keys(view.legal.plays).filter((id) => view.legal.plays[id].jumpIn);
  if (view.phase === 'over' || !(me.vulnerable || view.legal.catchable.length || jumps.length)) return '';
  return JSON.stringify([me.vulnerable, view.legal.catchable, jumps]);
}

export class RoomManager {
  #botDelay;
  #rng;
  #reconnectMs;
  #takeoverMs;
  #now;
  #maxRooms;
  #onError;
  #queue = [];
  #running = false;
  #disposed = false;
  #sessions = new Map(); // token -> session

  /** Code -> room. Read-only for callers. */
  rooms = new Map();

  /**
   * @param {{ botDelay?: [number, number], rng?: () => number, reconnectMs?: number, takeoverMs?: number, now?: () => number,
   *   maxRooms?: number, onError?: (err: Error) => void }} [options]
   */
  constructor({
    botDelay = [900, 1900], rng = secureRandom, reconnectMs = 60_000, takeoverMs = 6_000, now = () => Date.now(),
    maxRooms = Infinity, onError = (err) => console.error(err),
  } = {}) {
    this.#botDelay = botDelay;
    this.#rng = rng;
    this.#reconnectMs = reconnectMs;
    this.#takeoverMs = takeoverMs;
    this.#now = now;
    this.#maxRooms = maxRooms;
    this.#onError = onError;
  }

  /** @param {(message: object) => void} send */
  connect(send) {
    const conn = { send, session: null, closed: false, replaced: false };
    return {
      receive: (message) => this.#run(() => this.#receive(conn, message)),
      close: () => this.#run(() => this.#disconnect(conn)),
    };
  }

  dispose() {
    this.#disposed = true;
    for (const room of this.rooms.values()) this.#clearRoomTimers(room);
    this.rooms.clear();
    this.#sessions.clear();
  }

  // --- plumbing ---

  #run(task) {
    this.#queue.push(task);
    if (this.#running) return;
    this.#running = true;
    while (this.#queue.length) {
      const next = this.#queue.shift();
      if (this.#disposed) continue;
      try {
        next();
      } catch (err) {
        this.#onError(err);
      }
    }
    this.#running = false;
  }

  #later(ms, task) {
    return setTimeout(() => this.#run(task), Math.max(0, ms));
  }

  #between(lo, hi) {
    return lo + this.#rng() * (hi - lo);
  }

  #send(conn, message) {
    try {
      conn.send(message);
    } catch (err) {
      this.#onError(err);
    }
  }

  // --- messages in ---

  #receive(conn, message) {
    if (conn.closed) return;
    try {
      if (!isObject(message)) throw new Refusal('bad_message');
      this.#handle(conn, message);
    } catch (err) {
      const known = err instanceof Refusal || err instanceof RuleError;
      if (!known) this.#onError(err);
      const { code, message: text } = known ? err : new Refusal('bad_message');
      this.#send(conn, { t: 'error', code, message: text });
    }
  }

  #handle(conn, message) {
    const type = field(message, 't');
    if (type === 'ping') return this.#send(conn, { t: 'pong' });
    if (type === 'hello') return this.#hello(conn, message);

    const session = conn.session;
    if (!session) {
      throw new Refusal('bad_message', conn.replaced ? 'You opened this game in another tab. Reload to play here.' : undefined);
    }
    switch (type) {
      case 'create': return this.#create(session);
      case 'join': return this.#join(session, field(message, 'code'));
      case 'leave': return session.room ? this.#leave(session, 'left') : this.#send(conn, { t: 'left', reason: 'left' });
      case 'settings': return this.#settings(this.#hostedRoom(session), message);
      case 'addBot': return this.#addBot(this.#hostedRoom(session), field(message, 'level') ?? 'normal');
      case 'removeSeat': return this.#removeSeat(this.#hostedRoom(session, true), field(message, 'playerId'));
      case 'start': return this.#start(this.#hostedRoom(session));
      case 'action': return this.#action(session, field(message, 'action'));
      case 'emote': return this.#emote(session, field(message, 'id'));
      default: throw new Refusal('bad_message');
    }
  }

  #roomOf(session) {
    if (!session.room) throw new Refusal('no_room', "You're not at a table.");
    return session.room;
  }

  /** The room this session hosts, provided it can be changed right now. */
  #hostedRoom(session, evenMidRound = false) {
    const room = this.#roomOf(session);
    if (room.hostId !== session.id) throw new Refusal('not_host');
    if (room.status === 'playing' && !evenMidRound) throw new Refusal('in_progress');
    return room;
  }

  #hello(conn, message) {
    const token = field(message, 'token');
    const name = cleanName(field(message, 'name'));
    const avatar = AVATARS.includes(field(message, 'avatar')) ? message.avatar : null;

    // A socket that already has a session keeps it: a repeat hello only changes the name or avatar.
    let session = conn.session ?? (typeof token === 'string' ? this.#sessions.get(token) : undefined);
    if (!session) {
      session = { id: `p_${randomHex(6)}`, token: randomHex(24), name: 'Player', avatar: AVATARS[0], conn: null, room: null };
      this.#sessions.set(session.token, session);
    }
    if (name) session.name = name;
    if (avatar) session.avatar = avatar;

    const arriving = session.conn !== conn;
    if (arriving) {
      const old = session.conn;
      if (old) {
        old.session = null;
        old.replaced = true;
        this.#send(old, { t: 'left', reason: 'closed' });
      }
      session.conn = conn;
      conn.session = session;
      conn.replaced = false;
    }

    // `resumed` promises that a 'room' message follows.
    const room = session.room;
    this.#send(conn, { t: 'welcome', playerId: session.id, token: session.token, resumed: Boolean(room) });
    if (!room) return;

    const seat = room.seats.find((s) => s.session === session);
    seat.name = session.name;
    seat.avatar = session.avatar;
    if (arriving) {
      this.#clearSeatTimers(seat);
      Object.assign(seat, { connected: true, expired: false, hostLapsed: false });
      this.#unpause(room);
      this.#grantResumeGrace(room, seat);
    }
    this.#settle(room, arriving ? seat : null);
  }

  #disconnect(conn) {
    if (conn.closed) return;
    conn.closed = true;
    const session = conn.session;
    if (!session) return;
    conn.session = null;
    session.conn = null;
    const room = session.room;
    if (!room) {
      this.#sessions.delete(session.token);
      return;
    }
    const seat = room.seats.find((s) => s.session === session);
    seat.connected = false;
    // Refreshing the page should not cost a turn, so the bot holds off for a moment.
    seat.awayUntil = this.#now() + this.#takeoverMs;
    seat.dropTimer = this.#later(this.#reconnectMs, () => {
      if (room.status === 'playing') seat.expired = true; // dropped when the round ends
      else this.#leave(session, 'closed');
    });
    seat.hostTimer = this.#later(Math.min(HOST_GRACE_MS, this.#reconnectMs), () => {
      seat.hostLapsed = true;
      if (room.hostId === session.id) this.#settle(room);
    });
    this.#settle(room);
  }

  // --- seats and rooms ---

  #create(session) {
    if (this.rooms.size >= this.#maxRooms) {
      throw new Refusal('room_full', 'Every table is taken right now. Try again in a few minutes.');
    }
    if (session.room) this.#leave(session, 'left');
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(secureRandom() * CODE_LETTERS.length)]).join('');
    } while (this.rooms.has(code));
    const room = {
      code,
      hostId: session.id,
      status: 'lobby',
      rules: { ...DEFAULT_RULES },
      turnSeconds: DEFAULT_TURN_SECONDS,
      seats: [],
      emptyTimer: null,
      // The round being played, or the last one.
      game: null,
      playerIds: [],
      winnerId: null,
      // Turn clock. turnKey names the decision turnTimer is waiting for; a different key means the timer is stale.
      turn: 0,
      turnKey: null,
      turnTimer: null,
      deadline: null,
      turnEndsAt: null,
      pausedAt: null,
      graceTurn: null,
    };
    this.rooms.set(code, room);
    this.#seatSession(room, session);
  }

  #join(session, rawCode) {
    const code = typeof rawCode === 'string' && rawCode.length <= 16 ? rawCode.trim().toUpperCase() : '';
    const room = this.rooms.get(code);
    if (!room) throw new Refusal('no_room');
    if (room === session.room) return this.#settle(room, room.seats.find((s) => s.session === session));
    if (room.status === 'playing') throw new Refusal('in_progress', 'That table is in the middle of a round. Try again when it ends.');
    if (room.seats.length >= MAX_SEATS) throw new Refusal('room_full');
    if (session.room) this.#leave(session, 'left');
    this.#seatSession(room, session);
  }

  #newSeat(fields) {
    return {
      isBot: false, level: null, connected: true, wins: 0, points: 0, session: null, left: false, expired: false,
      hostLapsed: false, dropTimer: null, hostTimer: null, reactTimer: null, openings: '', ...fields,
    };
  }

  #seatSession(room, session) {
    session.room = room;
    room.seats.push(this.#newSeat({ id: session.id, name: session.name, avatar: session.avatar, session }));
    this.#settle(room);
  }

  /** Takes a person out of their room. Mid-round the seat stays, played by a bot, until the round ends. */
  #leave(session, reason) {
    const room = session.room;
    const seat = room.seats.find((s) => s.session === session);
    session.room = null;
    seat.session = null;
    seat.connected = false;
    this.#clearSeatTimers(seat);
    if (room.status === 'playing') seat.left = true;
    else room.seats = room.seats.filter((s) => s !== seat);
    if (session.conn) this.#send(session.conn, { t: 'left', reason });
    else this.#sessions.delete(session.token);
    this.#settle(room);
  }

  #removeSeat(room, playerId) {
    const seat = room.seats.find((s) => s.id === playerId);
    if (!seat || seat.id === room.hostId) throw new Refusal('bad_message');
    // Mid-round a bot plays on in a removed person's seat; bots themselves stay until the round ends.
    if (seat.session) return this.#leave(seat.session, 'removed');
    if (room.status === 'playing') throw new Refusal('in_progress');
    room.seats = room.seats.filter((s) => s !== seat);
    this.#settle(room);
  }

  #addBot(room, level) {
    if (!BOT_LEVELS.includes(level)) throw new Refusal('bad_message');
    if (room.seats.length >= MAX_SEATS) throw new Refusal('room_full');
    const unused = (all, key) => {
      const free = all.filter((v) => !room.seats.some((s) => s[key] === v));
      const from = free.length ? free : all;
      return from[Math.floor(this.#rng() * from.length)];
    };
    room.seats.push(this.#newSeat({
      id: `b_${randomHex(6)}`, name: unused(BOT_NAMES, 'name'), avatar: unused(AVATARS, 'avatar'), isBot: true, level,
    }));
    this.#settle(room);
  }

  #settings(room, message) {
    const rules = field(message, 'rules');
    const turnSeconds = field(message, 'turnSeconds');
    const next = { ...room.rules };
    if (rules !== undefined) {
      if (!isObject(rules)) throw new Refusal('bad_message');
      for (const key of Object.keys(DEFAULT_RULES)) {
        const value = field(rules, key);
        if (value === undefined) continue;
        if (typeof value !== 'boolean') throw new Refusal('bad_message');
        next[key] = value;
      }
    }
    if (turnSeconds !== undefined && !TURN_SECONDS_CHOICES.includes(turnSeconds)) throw new Refusal('bad_message');
    room.rules = next;
    if (turnSeconds !== undefined) room.turnSeconds = turnSeconds;
    this.#settle(room);
  }

  #emote(session, id) {
    const room = this.#roomOf(session);
    if (!EMOTES.includes(id)) throw new Refusal('bad_message');
    for (const seat of room.seats) {
      if (seat.connected && seat.session) this.#send(seat.session.conn, { t: 'emote', playerId: session.id, id });
    }
  }

  /** Hosting moves on when the host is gone, or has been offline past a short grace while somebody else is here. */
  #fixHost(room) {
    const host = room.seats.findIndex((s) => s.id === room.hostId);
    const seat = room.seats[host];
    if (seat?.connected) return;
    if (seat?.session && !seat.hostLapsed) return;
    const order = [...room.seats.slice(host + 1), ...room.seats.slice(0, host + 1)].filter((s) => s.session);
    room.hostId = (order.find((s) => s.connected) ?? order.find((s) => s === seat) ?? order[0]).id;
  }

  /**
   * Call after any change to who is here or how the room is set up. Closes the room if nobody can come back,
   * otherwise tells everyone and re-plans the turn. `fresh` is a seat that needs the full game state.
   */
  #settle(room, fresh = null) {
    if (!room.seats.some((s) => s.session)) return this.#closeRoom(room);
    if (room.seats.some((s) => s.session && s.connected)) {
      clearTimeout(room.emptyTimer);
      room.emptyTimer = null;
    } else {
      room.emptyTimer ??= this.#later(this.#reconnectMs, () => this.#closeRoom(room));
    }
    this.#fixHost(room);
    this.#sendRoom(room);

    const before = room.turnEndsAt;
    if (room.status === 'playing') this.#plan(room);
    if (room.turnEndsAt !== before) this.#sendGame(room, []);
    else if (fresh) this.#sendGameTo(room, fresh, []);
  }

  #closeRoom(room) {
    this.#clearRoomTimers(room);
    this.rooms.delete(room.code);
    for (const { session } of room.seats) {
      if (!session) continue;
      session.room = null;
      if (session.conn) this.#send(session.conn, { t: 'left', reason: 'closed' });
      else this.#sessions.delete(session.token);
    }
  }

  // --- rounds ---

  #start(room) {
    const { seats } = room;
    if (seats.length < MIN_PLAYERS) {
      throw new Refusal('bad_message', 'You need at least two players. Invite a friend or add a bot.');
    }
    const { state, events } = createGame({
      players: seats.map((s) => ({ id: s.id })),
      rules: { ...room.rules },
      rng: this.#rng,
      firstIndex: this.#firstIndex(room),
    });
    room.game = state;
    room.playerIds = seats.map((s) => s.id);
    room.status = 'playing';
    this.#sendRoom(room);
    this.#newTurn(room);
    this.#plan(room, this.#botDelay[1]); // let the deal finish before a bot moves
    this.#sendGame(room, events);
  }

  /** The seat to the winner's left; if the winner is gone, whoever sat closest after them. Random for a first round. */
  #firstIndex({ seats, playerIds, winnerId }) {
    const winner = seats.findIndex((s) => s.id === winnerId);
    if (winner >= 0) return (winner + 1) % seats.length;
    const from = playerIds.indexOf(winnerId);
    for (let i = 1; from >= 0 && i < playerIds.length; i++) {
      const index = seats.findIndex((s) => s.id === playerIds[(from + i) % playerIds.length]);
      if (index >= 0) return index;
    }
    return Math.floor(this.#rng() * seats.length);
  }

  #action(session, raw) {
    const room = this.#roomOf(session);
    if (room.status !== 'playing') throw new Refusal('game_over', "There's no round being played right now.");
    const action = cleanAction(raw, room);
    this.#advance(room, applyAction(room.game, session.id, action));
  }

  #advance(room, events) {
    const win = events.find((e) => e.type === 'win');
    if (win) return this.#endRound(room, win, events);
    if (events.some((e) => e.type === 'turn')) this.#newTurn(room);
    this.#plan(room);
    this.#sendGame(room, events);
  }

  #endRound(room, win, events) {
    this.#clearPlayTimers(room);
    room.status = 'over';
    room.turnEndsAt = null;
    room.winnerId = win.playerId;
    const winner = room.seats.find((s) => s.id === win.playerId);
    winner.wins += 1;
    winner.points += win.points;
    // The result goes out first, while clients still know the names of the seats about to be dropped.
    this.#sendGame(room, events);
    room.seats = room.seats.filter((seat) => {
      if (seat.expired) {
        seat.session.room = null;
        this.#sessions.delete(seat.session.token);
      }
      return !seat.left && !seat.expired;
    });
    this.#settle(room);
  }

  // --- turn clock and bots ---

  #newTurn(room) {
    room.turn += 1;
    room.deadline = room.turnSeconds ? this.#now() + room.turnSeconds * 1000 : null;
  }

  /** Someone who reconnects on their own turn gets a moment to look, but only once per turn. */
  #grantResumeGrace(room, seat) {
    if (room.status !== 'playing' || !room.deadline || room.graceTurn === room.turn) return;
    if (getView(room.game, seat.id).currentId !== seat.id) return;
    room.graceTurn = room.turn;
    room.deadline = Math.max(room.deadline, this.#now() + Math.min(RESUME_GRACE_MS, room.turnSeconds * 1000));
  }

  /** Gives back the time that passed while nobody was connected. */
  #unpause(room) {
    if (room.pausedAt === null) return;
    if (room.deadline) room.deadline += this.#now() - room.pausedAt;
    room.pausedAt = null;
  }

  /** Makes the timers match the current state. Keeps a timer that is still waiting for the same decision. */
  #plan(room, headStart = 0) {
    if (!room.seats.some((s) => s.session && s.connected)) {
      // Nobody is watching: hold the game where it is until someone returns or the room closes.
      this.#clearPlayTimers(room);
      room.pausedAt ??= this.#now();
      return;
    }
    this.#unpause(room);

    const view = getView(room.game, room.seats[0].id);
    const seat = room.seats.find((s) => s.id === view.currentId);
    const byBot = playedByBot(seat);
    const endsAt = byBot ? null : room.deadline;
    const key = `${room.turn}/${view.phase}/${byBot ? 'bot' : endsAt}`;
    if (room.turnKey !== key || room.turnTimer === null) {
      clearTimeout(room.turnTimer);
      room.turnKey = key;
      room.turnTimer = null;
      if (byBot) {
        // A bot may also catch on its turn, so it waits a little longer while somebody still has a call to make.
        const mercy = view.players.some((p) => p.vulnerable) ? this.#botDelay[0] * 0.6 : 0;
        const delay = headStart + mercy + this.#between(...this.#botDelay);
        room.turnTimer = this.#later(Math.max(delay, this.#untilTakeover(seat)), () => this.#botTurn(room, seat));
      }
      else if (endsAt) room.turnTimer = this.#later(endsAt - this.#now(), () => this.#timeOut(room, seat));
    }
    room.turnEndsAt = endsAt;
    for (const s of room.seats) this.#planReaction(room, s, playedByBot(s) && s !== seat, headStart);
  }

  /** How long until a bot may act for someone who just dropped out. Zero for real bots and people who left. */
  #untilTakeover(seat) {
    return seat.isBot || seat.left ? 0 : Math.max(0, (seat.awayUntil ?? 0) - this.#now());
  }

  #botTurn(room, seat) {
    room.turnTimer = null;
    const view = getView(room.game, seat.id);
    let events;
    try {
      events = applyAction(room.game, seat.id, chooseBotAction(view, seat.level ?? TAKEOVER_LEVEL, this.#rng));
    } catch (err) {
      this.#onError(err);
      events = applyAction(room.game, seat.id, { type: view.phase === 'drawn' ? 'pass' : 'draw' });
    }
    this.#advance(room, events);
  }

  #timeOut(room, seat) {
    room.turnTimer = null;
    const events = [];
    if (getView(room.game, seat.id).phase === 'play') events.push(...applyAction(room.game, seat.id, { type: 'draw' }));
    if (!events.some((e) => e.type === 'turn')) events.push(...applyAction(room.game, seat.id, { type: 'pass' }));
    this.#advance(room, events);
  }

  /** Off-turn bot moves. A bot decides once per set of openings, then acts later if the opening is still there. */
  #planReaction(room, seat, mayReact, headStart) {
    const view = mayReact ? getView(room.game, seat.id) : null;
    const openings = view ? reactionOpenings(view) : '';
    if (openings === seat.openings) return;
    clearTimeout(seat.reactTimer);
    seat.reactTimer = null;
    seat.openings = openings;
    if (!openings) return;
    const action = botReaction(view, seat.level ?? TAKEOVER_LEVEL, this.#rng);
    if (!action || !reactionOpen(view, action)) return;

    const [lo, hi] = this.#botDelay;
    // Slowest at catching, so people have a fair chance to call first.
    const range = { call: [lo * 0.5, hi], catch: [lo * 1.6, hi * 1.8], play: [lo * 0.5, hi * 0.9] }[action.type];
    seat.reactTimer = this.#later(Math.max(headStart + this.#between(...range), this.#untilTakeover(seat)), () => {
      seat.reactTimer = null;
      if (reactionOpen(getView(room.game, seat.id), action)) this.#advance(room, applyAction(room.game, seat.id, action));
    });
  }

  #clearPlayTimers(room) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnKey = null;
    for (const seat of room.seats) {
      clearTimeout(seat.reactTimer);
      seat.reactTimer = null;
      seat.openings = '';
    }
  }

  #clearSeatTimers(seat) {
    clearTimeout(seat.dropTimer);
    clearTimeout(seat.hostTimer);
  }

  #clearRoomTimers(room) {
    this.#clearPlayTimers(room);
    clearTimeout(room.emptyTimer);
    for (const seat of room.seats) this.#clearSeatTimers(seat);
  }

  // --- messages out ---

  #sendRoom(room) {
    const { code, hostId, status, turnSeconds } = room;
    const seats = room.seats.map(({ id, name, avatar, isBot, level, connected, wins, points }) => (
      { id, name, avatar, isBot, level, connected, wins, points }));
    const message = { t: 'room', room: { code, hostId, status, rules: { ...room.rules }, turnSeconds, maxSeats: MAX_SEATS, seats } };
    for (const seat of room.seats) if (seat.session?.conn) this.#send(seat.session.conn, message);
  }

  #sendGame(room, events) {
    for (const seat of room.seats) this.#sendGameTo(room, seat, events);
  }

  #sendGameTo(room, seat, events) {
    // Someone who joined between rounds has no hand in the last one.
    if (!seat.session?.conn || !room.playerIds.includes(seat.id)) return;
    this.#send(seat.session.conn, {
      t: 'game',
      view: getView(room.game, seat.id),
      events: events.map((e) => redactEvent(e, seat.id)).filter(Boolean),
      turnEndsAt: room.turnEndsAt,
      serverNow: this.#now(),
    });
  }
}

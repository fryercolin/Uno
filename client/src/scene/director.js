// Plays game events as animation, one update at a time. Each event handler is a generator that starts
// flights and yields how many seconds to wait before the next event may begin.
import { Vector3 } from 'three';
import { SUITS, SUIT_IDS, isPrism } from '@shared/cards.js';
import { BACK, faceIndex } from './atlas.js';
import { CardBody } from './motion.js';
import { FAN_LIMIT } from './layout.js';
import { sortHand } from './handOrder.js';

const MAX_BACKLOG = 3;
const RETURNING_LIMIT = 14;
const PENALTIES = new Set(['effect', 'stack', 'caught']);
const spot = new Vector3();

export class Director {
  constructor({ board, layout, indicators, effects, seats, rig, cue }) {
    Object.assign(this, { board, layout, indicators, effects, seats, rig, cue });
    this.reduced = false;
    this.stop();
  }

  stop() {
    this.queue = [];
    this.script = null;
    this.view = null;
    this.current = null;
    this.wait = 0;
  }

  get busy() { return Boolean(this.script) || this.queue.length > 0; }

  sync(view, events) {
    this.queue.push({ view, events });
    if (this.queue.length <= MAX_BACKLOG) return;
    // Too far behind to be worth watching: settle on the second to last update and animate only the newest.
    const newest = this.queue.pop();
    this.snapToLatest();
    this.queue = [newest];
  }

  /** Jumps straight to the newest view. */
  snapToLatest() {
    const skipped = [...(this.script ? [this.current] : []), ...this.queue];
    const view = skipped.at(-1)?.view ?? this.view;
    this.queue = [];
    this.script = null;
    this.wait = 0;
    if (!view) return;
    for (const { events } of skipped) this.#stackSkippedPlays(events);
    this.#settle(view);
    this.board.snap();
  }

  /** Views only name the top card, so the cards under it come from the events nobody saw. */
  #stackSkippedPlays(events) {
    const { board } = this;
    for (const event of events) {
      const card = event.type === 'start' ? event.top : event.card;
      if (event.type === 'start') board.discard = [];
      if (event.type === 'reshuffle') board.discard = board.discard.slice(-1);
      if (!card || board.discard.some((body) => body.id === card.id)) continue;
      board.discard.push(new CardBody({ id: card.id, face: faceIndex(card) }));
    }
  }

  /** Runs the script and returns the time step the cards should use (faster when behind). */
  update(dt) {
    const step = dt * (1 + this.queue.length * 0.8);
    this.wait -= step;
    while (this.wait <= 0 && this.busy) {
      this.script ??= this.#play(this.queue.shift());
      const { value, done } = this.script.next();
      if (done) this.script = null;
      else this.wait += value * this.pace;
    }
    if (!this.busy) this.wait = 0;
    return step;
  }

  get pace() { return this.reduced ? 0.55 : 1; }

  *#play(update) {
    this.current = update;
    const { view, events } = update;
    for (const event of events) {
      const handler = this[`on_${event.type}`];
      if (handler) yield* handler.call(this, event, view);
    }
    this.#settle(view);
    yield 0.05;
  }

  #settle(view) {
    this.view = view;
    this.board.reconcile(view);
    this.indicators.sync(view);
    this.seats.setActive(view.phase === 'over' ? null : view.currentId);
  }

  // ---------------------------------------------------------------- helpers

  isYou(id) { return id === this.layout.youId; }

  /** Flight options with flourishes removed for reduced motion. */
  flight(options) {
    if (!this.reduced) return options;
    return { ...options, duration: options.duration * 0.5, delay: (options.delay ?? 0) * 0.4, arc: 0.15, spin: 0 };
  }

  /** Just above a player's cards, where popups appear. */
  above(id, target = spot) {
    if (this.isYou(id)) {
      const { layout } = this;
      return target.set(0, 1, layout.ringRadius + 0.35);
    }
    const head = this.seats.headOf(id, target);
    if (head) return head.lerp(this.layout.camera.position, 0.12).setY(head.y + 0.1);
    return target.set(0, 1, 0);
  }

  handSpot(id) {
    if (this.isYou(id)) return spot.set(0, 0.5, this.layout.ringRadius + 1);
    const seat = this.layout.seatOf(id);
    return seat ? this.layout.seatPosition(seat.angle, spot).multiplyScalar(0.76).setY(0.7) : spot.set(0, 0.5, 0);
  }

  // ---------------------------------------------------------------- events

  *on_start(event, view) {
    const { board, layout, indicators } = this;
    board.reset();
    board.empty = false;
    indicators.reset();
    this.effects.clear();
    const seats = view.players.map((p) => p.id);
    const total = event.handSize * seats.length;
    board.deckCount = view.drawCount + total + 1;
    board.arrangeDeck();
    board.deck.snap();
    yield this.reduced ? 0.05 : 0.25;

    const yours = view.hand.map((data) => new CardBody({ id: data.id, face: faceIndex(data) }));
    board.hand = yours.slice();
    board.setHandOrder(view.hand);
    for (const id of seats) {
      if (this.isYou(id)) continue;
      board.fan(id).cards = Array.from({ length: Math.min(FAN_LIMIT, event.handSize) }, () => new CardBody());
      board.fan(id).count = event.handSize;
    }
    board.arrange();

    const stagger = Math.min(0.05, 1.25 / total);
    let order = 0;
    for (let round = 0; round < event.handSize; round++) {
      for (const id of seats) {
        const card = this.isYou(id) ? yours[round] : board.fan(id).cards[round];
        if (!card) continue;
        board.liftFromDeck(card);
        card.fly(this.flight({
          duration: 0.4, delay: order * stagger, arc: 0.9, waiting: true,
          onStart: () => {
            board.deckCount -= 1;
            board.arrangeDeck();
            this.cue('deal');
          },
        }));
        order += 1;
      }
    }
    yield total * stagger + 0.3;

    board.top = event.top;
    const starter = board.liftFromDeck(new CardBody({ id: event.top.id, face: faceIndex(event.top) }));
    board.deckCount -= 1;
    board.arrangeDeck();
    board.addToDiscard(starter);
    starter.fly(this.flight({ duration: 0.42, arc: 1.3, onLand: () => this.#land(event.top) }));
    yield 0.38;
    indicators.show();
    indicators.setSuit(view.suit);
  }

  *on_play(event) {
    const { board, indicators } = this;
    const { card, playerId } = event;
    const you = this.isYou(playerId);
    const body = you ? this.#takeFromHand(card.id) : this.#takeFromFan(playerId);
    body.id = card.id;
    body.face = faceIndex(card);
    board.top = card;
    board.suit = event.suit;
    board.legal = null;
    board.yourTurn = false;
    board.drawnCardId = null;
    board.addToDiscard(body);
    board.arrange();
    body.fly(this.flight({
      duration: event.jumpIn ? 0.3 : 0.36, arc: you ? 0.55 : 1, spin: event.jumpIn ? 1 : 0,
      onLand: () => {
        this.#land(card, event.suit);
        indicators.setSuit(event.suit);
      },
    }));
    this.cue('play');
    yield 0.3;
  }

  #takeFromHand(cardId) {
    const { board } = this;
    const i = board.hand.findIndex((c) => c.id === cardId);
    if (i >= 0) return board.hand.splice(i, 1)[0];
    const body = new CardBody();
    board.layout.handPose(body, board.layout.handSlots(1)[0]);
    return body;
  }

  #takeFromFan(id) {
    const fan = this.board.fan(id);
    fan.count = Math.max(0, fan.count - 1);
    const body = fan.cards.splice(Math.floor(fan.cards.length / 2), 1)[0] ?? new CardBody();
    if (!body.scale || body.position.lengthSq() === 0) body.position.copy(this.handSpot(id));
    if (fan.count >= FAN_LIMIT) this.board.fitFan(id, fan.count);
    return body;
  }

  #land(card, suit = card.suit) {
    const { effects, layout } = this;
    this.cue('land');
    const at = spot.set(layout.pileGap, 0.12, 0);
    const color = SUITS[suit]?.color ?? '#ffffff';
    effects.ripple(at, color, layout.pileScale * 1.15, 0.42);
    if (isPrism(card)) effects.burst(at, { count: 44, speed: 3.6, lift: 3.4, spread: 0.4, colors: SUIT_IDS.map((id) => SUITS[id].color) });
    else if (card.kind !== 'num') effects.burst(at, { count: 14, colors: [color, SUITS[suit].light] });
    if (card.kind === 'prism4') this.rig.kick(0.7);
  }

  *on_draw(event) {
    const { board, effects } = this;
    const you = this.isYou(event.playerId);
    const penalty = PENALTIES.has(event.reason);
    const { count } = event;
    const stagger = Math.min(0.085, 0.7 / count);
    const bodies = [];

    if (you && event.cards) {
      for (const data of event.cards) bodies.push(new CardBody({ id: data.id, face: faceIndex(data) }));
      const known = this.current.view.hand;
      board.hand.push(...bodies);
      board.setHandOrder([...known, ...event.cards.filter((c) => !known.some((k) => k.id === c.id))]);
      board.legal = null;
      board.arrangeHand();
    } else {
      const fan = board.fan(event.playerId);
      fan.count += count;
      for (let i = 0; i < Math.min(count, FAN_LIMIT); i++) bodies.push(new CardBody());
      fan.cards = [...fan.cards, ...bodies].slice(-FAN_LIMIT);
      board.arrangeFan(event.playerId);
    }

    bodies.forEach((body, i) => {
      board.liftFromDeck(body);
      body.fly(this.flight({
        duration: 0.36, delay: i * stagger, arc: you ? 0.35 : 0.9, waiting: true,
        onStart: () => {
          board.deckCount = Math.max(0, board.deckCount - 1);
          board.arrangeDeck();
          this.cue('draw');
        },
        onLand: penalty && i === 0 ? () => {
          this.rig.kick(Math.min(1, 0.35 + count * 0.09));
          effects.burst(this.handSpot(event.playerId), { count: Math.min(50, 10 + count * 6), lift: 3 });
          if (!you) this.seats.react(event.playerId, 'gasp');
        } : undefined,
      }));
    });
    if (penalty) this.indicators.setPending(0);
    yield (bodies.length - 1) * stagger + (event.reason === 'turn' ? 0.24 : 0.3);
  }

  *on_skip(event) {
    this.effects.popup('skip', this.above(event.playerId), 1.25 * Math.max(1, this.layout.fanScale * 1.3));
    yield 0.16;
  }

  *on_flip(event) {
    const { effects, indicators, layout } = this;
    indicators.setDirection(event.direction, true);
    effects.ripple(spot.set(0, 0.05, 0), SUITS[this.board.suit]?.color ?? '#ffffff', layout.ringRadius * 1.5, 0.6);
    effects.popup('flip', spot.set(0, 1.1, 0), layout.pileScale * 1.1);
    yield 0.18;
  }

  *on_stack(event) {
    this.indicators.setPending(event.amount);
    this.rig.kick(Math.min(0.8, 0.2 + event.amount * 0.06));
    yield 0.16;
  }

  *on_swap(event, view) {
    yield* this.#moveHands(new Map([[event.a, event.b], [event.b, event.a]]), view);
  }

  *on_rotate(event, view) {
    const ids = view.players.map((p) => p.id);
    const next = (i) => ids[(i + event.direction + ids.length) % ids.length];
    yield* this.#moveHands(new Map(ids.map((id, i) => [id, next(i)])), view);
  }

  /** Whole hands change owner. Cards coming to you turn face up on the way; yours turn into backs. */
  *#moveHands(moves, view) {
    const { board } = this;
    const held = new Map([...moves.keys()].map((id) => [id, this.isYou(id) ? board.hand : board.fan(id).cards]));
    const flights = [];
    for (const [from, to] of moves) {
      let cards = [...held.get(from)];
      const source = cards[0] ?? new CardBody();
      if (this.isYou(to)) {
        cards = sortHand(view.hand).map((data, i) => {
          const body = cards[i] ?? new CardBody().copy(source);
          body.id = data.id;
          body.face = faceIndex(data);
          return body;
        });
        board.hand = cards;
        board.legal = null;
      } else {
        const count = view.players.find((p) => p.id === to).count;
        cards = cards.slice(0, Math.min(count, FAN_LIMIT));
        while (cards.length < Math.min(count, FAN_LIMIT)) cards.push(new CardBody().copy(source));
        Object.assign(board.fan(to), { count, cards });
      }
      flights.push({ cards, hide: !this.isYou(to) });
    }
    board.arrange();
    this.cue('swap');
    for (const { cards, hide } of flights) {
      cards.forEach((body, i) => body.fly(this.flight({
        duration: 0.52, delay: i * 0.014, arc: 1.5, spin: 0,
        onLand: hide ? () => { body.face = BACK; body.id = null; } : undefined,
      })));
    }
    yield 0.58;
  }

  *on_call(event) {
    const at = this.handSpot(event.playerId);
    this.effects.burst(at, { count: 22, lift: 3.6 });
    this.effects.ripple(at, '#ffffff', 1.5, 0.6);
    this.seats.react(event.playerId, 'laugh');
    yield 0.12;
  }

  *on_catch(event) {
    this.effects.ripple(this.handSpot(event.playerId), '#ffffff', 1.1, 0.35);
    this.effects.ripple(this.handSpot(event.targetId), '#ff4d6d', 1.9, 0.6);
    this.seats.react(event.playerId, 'clap');
    this.seats.react(event.targetId, 'gasp');
    yield 0.2;
  }

  *on_pass(event) {
    this.effects.ripple(this.handSpot(event.playerId), '#9aa4bd', 1, 0.35);
    yield 0.05;
  }

  *on_reshuffle() {
    const { board, layout } = this;
    const moved = Math.max(0, board.discardCount - 1);
    const top = board.discard.pop();
    const buried = board.discardCount - 1 - board.discard.length;
    const loose = [...board.discard];
    while (loose.length < Math.min(RETURNING_LIMIT, moved)) {
      const body = new CardBody();
      layout.discardPose(body, 0, Math.max(0, buried - loose.length), `r${loose.length}`, false);
      loose.unshift(body);
    }
    board.discard = top ? [top] : [];
    board.discardCount = board.discard.length;
    board.arrangeDiscard();
    const each = moved / Math.max(1, loose.length);
    let landed = board.deckCount;
    const stagger = 0.022;
    loose.reverse().forEach((body, i) => {
      layout.deckCardPose(body.rest, board.deckCount + moved * ((i + 1) / loose.length), `b${i}`);
      body.fly(this.flight({
        duration: 0.34, delay: i * stagger, arc: 1.1, spin: i % 2 ? 1 : 0,
        onStart: () => { if (i % 3 === 0) this.cue('shuffle'); },
        onLand: () => {
          landed += each;
          board.deckCount = Math.round(landed);
          board.arrangeDeck();
        },
      }));
    });
    board.returning = loose;
    yield loose.length * stagger + 0.36;
  }

  *on_turn(event) {
    this.indicators.setTurn(event.playerId);
    this.seats.setActive(event.playerId);
    yield 0.08;
  }

  *on_win(event, view) {
    const { effects, seats, indicators, rig } = this;
    indicators.setTurn(null);
    indicators.setPending(0);
    effects.celebrate(this.handSpot(event.playerId));
    rig.celebrate();
    for (const { id } of view.players) seats.react(id, id === event.playerId ? 'laugh' : 'clap');
    yield 0.6;
  }
}

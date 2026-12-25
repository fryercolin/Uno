// The cards on the table: which exist, where they belong, and how they look. The director moves them
// around; reconcile() makes them match a view exactly.
import { Color } from 'three';
import { SUITS } from '@shared/cards.js';
import { BACK, faceIndex } from './atlas.js';
import { CardBody, Pose } from './motion.js';
import { DISCARD_LIMIT, FAN_LIMIT } from './layout.js';
import { sortHand } from './handOrder.js';

const FOCUS = new Color('#ffffff');
const DRAW_ME = new Color('#ffcf3f').multiplyScalar(1.5);
const TOP_PRISM_GLOW = 0.95;

export class Board {
  constructor(layout) {
    this.layout = layout;
    this.deck = new CardBody();
    this.buried = new CardBody();
    this.probe = new Pose(); // scratch pose for hit tests
    this.playableColor = new Color('#ffffff'); // set by the skin
    this.reset();
  }

  reset() {
    /** @type {CardBody[]} your hand, left to right */
    this.hand = [];
    /** @type {Map<string, { count: number, cards: CardBody[] }>} */
    this.fans = new Map();
    /** @type {CardBody[]} the visible top of the discard pile, last is the top */
    this.discard = [];
    /** @type {CardBody[]} cards on their way back into the draw pile; they vanish on landing */
    this.returning = [];
    this.deckCount = 0;
    this.discardCount = 0;
    this.suit = null;
    this.legal = null;
    this.yourTurn = false;
    this.drawnCardId = null;
    this.hoverId = null;
    this.empty = true;
  }

  fan(id) {
    if (!this.fans.has(id)) this.fans.set(id, { count: 0, cards: [] });
    return this.fans.get(id);
  }

  *bodies() {
    yield* this.hand;
    for (const { cards } of this.fans.values()) yield* cards;
    yield* this.discard;
    yield* this.returning;
  }

  // ---------------------------------------------------------------- rest poses

  arrange() {
    this.arrangeHand();
    for (const seat of this.layout.seats) this.arrangeFan(seat.id);
    this.arrangeDiscard();
    this.arrangeDeck();
  }

  arrangeHand() {
    this.slots = this.layout.handSlots(this.hand.length);
    this.hand.forEach((card, i) => this.poseHandCard(card, this.slots[i]));
    /** Where the raised cards of your hand begin, in CSS pixels from the top. */
    this.handTop = Math.min(this.layout.height, ...this.slots.map((slot) => slot.y - slot.cardH * 0.6));
  }

  poseHandCard(card, slot) {
    const playable = Boolean(this.legal?.plays[card.id]);
    const hovered = card.id === this.hoverId;
    const drawn = card.id === this.drawnCardId;
    this.layout.handPose(card.rest, slot, { raise: hovered ? 1 : 0, lift: playable || drawn ? 1 : 0 });
    card.restHeld = true;
    // Unplayable cards dim on your turn; while you wait the whole hand rests at a calm middle level.
    card.restBright = hovered ? 1 : playable ? 1 : this.yourTurn ? 0.64 : 0.92;
    card.restGlow = hovered ? 1 : playable ? 0.9 : 0;
    card.glowColor.copy(hovered ? FOCUS : this.playableColor);
  }

  arrangeFan(id) {
    const seat = this.layout.seatOf(id);
    const fan = this.fans.get(id);
    if (!seat || !fan) return;
    fan.cards.forEach((card, i) => {
      this.layout.seatCardPose(card.rest, seat.angle, i, fan.cards.length);
      card.restHeld = false;
      card.restBright = 1;
      card.restGlow = 0;
    });
  }

  arrangeDiscard() {
    const { discard, layout } = this;
    const buried = Math.max(0, this.discardCount - discard.length);
    discard.forEach((card, i) => {
      const isTop = i === discard.length - 1;
      layout.discardPose(card.rest, i, buried, card.id, isTop);
      card.restHeld = false;
      card.restBright = isTop ? 1 : 0.72;
      card.restGlow = 0;
      if (isTop && this.topIsPrism && this.suit) {
        card.restGlow = TOP_PRISM_GLOW;
        card.glowColor.set(SUITS[this.suit].color);
      }
    });
    layout.buriedPose(this.buried.rest, buried);
    this.buried.layers = Math.max(2, layout.pileLayers(buried));
    this.buried.visible = buried > 0;
  }

  arrangeDeck() {
    this.layout.deckPose(this.deck.rest, this.deckCount);
    this.deck.layers = this.layout.pileLayers(this.deckCount);
    this.deck.restGlow = this.legal?.canDraw && !Object.keys(this.legal.plays).length ? 1 : 0;
    this.deck.glowColor.copy(DRAW_ME);
    this.deck.restBright = 1;
  }

  // ---------------------------------------------------------------- moving cards between places

  /** Adds a face-down card on top of the draw pile, ready to fly somewhere. */
  liftFromDeck(card = new CardBody()) {
    this.layout.deckCardPose(card, this.deckCount, card.id ?? 'back');
    return card;
  }

  setHandOrder(cards) {
    const order = new Map(sortHand(cards).map((card, i) => [card.id, i]));
    this.hand.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  }

  addToDiscard(card) {
    this.discard.push(card);
    this.discardCount += 1;
    this.trimDiscard();
    this.arrangeDiscard();
  }

  trimDiscard() {
    const limit = Math.min(DISCARD_LIMIT, this.discardCount);
    while (this.discard.length > limit) this.discard.shift();
  }

  /** Makes a fan hold min(count, FAN_LIMIT) cards, quietly adding or removing at the end. */
  fitFan(id, count) {
    const fan = this.fan(id);
    fan.count = count;
    const shown = Math.min(count, FAN_LIMIT);
    fan.cards.length = Math.min(fan.cards.length, shown);
    const fresh = [];
    while (fan.cards.length < shown) {
      const card = new CardBody();
      fan.cards.push(card);
      fresh.push(card);
    }
    this.arrangeFan(id);
    for (const card of fresh) card.snap();
    // Cards that came from your hand show a face until they land; after that nobody's fan has one.
    for (const card of fan.cards) if (!card.flight) [card.face, card.id] = [BACK, null];
  }

  get topIsPrism() {
    return this.top?.kind === 'prism' || this.top?.kind === 'prism4';
  }

  // ---------------------------------------------------------------- the view is the truth

  /**
   * Makes the board equal `view`. Cards already where they belong keep moving there; anything the events did
   * not explain is corrected in place.
   */
  reconcile(view) {
    this.empty = false;
    this.suit = view.suit;
    this.top = view.top;
    this.legal = view.legal;
    this.yourTurn = view.currentId === view.you && view.phase !== 'over';
    this.drawnCardId = view.drawnCardId;

    const known = new Map(this.hand.map((card) => [card.id, card]));
    const fresh = [];
    this.hand = sortHand(view.hand).map((data) => {
      const card = known.get(data.id) ?? new CardBody({ id: data.id });
      if (!known.has(data.id)) fresh.push(card);
      card.face = faceIndex(data);
      return card;
    });

    for (const id of this.fans.keys()) if (!this.layout.seatOf(id)) this.fans.delete(id);
    for (const player of view.players) if (player.id !== view.you) this.fitFan(player.id, player.count);

    this.deckCount = view.drawCount;
    this.discardCount = view.discardCount;
    if (this.discard.at(-1)?.id !== view.top.id) {
      this.discard = this.discard.filter((card) => card.id !== view.top.id);
      const card = new CardBody({ id: view.top.id, face: faceIndex(view.top) });
      this.discard.push(card);
      fresh.push(card);
    }
    this.trimDiscard();
    this.arrange();
    for (const card of fresh) card.snap();
  }

  snap() {
    this.returning = [];
    for (const card of this.bodies()) card.snap();
    for (const [id, { count }] of this.fans) this.fitFan(id, count);
    this.deck.snap();
    this.buried.snap();
  }

  /** True when nothing is moving any more. */
  get settled() {
    if (this.returning.length) return false;
    for (const card of this.bodies()) if (!card.settled) return false;
    return this.deck.settled;
  }

  update(dt) {
    for (const card of this.bodies()) card.update(dt);
    this.deck.update(dt);
    this.buried.update(dt);
    this.returning = this.returning.filter((card) => card.flight);
  }

  draw(renderer) {
    if (this.empty) return;
    if (this.deckCount > 0) renderer.draw(this.deck);
    if (this.buried.visible) renderer.draw(this.buried);
    for (const card of this.bodies()) if (!card.waiting) renderer.draw(card);
  }

  /** What is actually on screen, for tests. */
  snapshot() {
    return {
      hand: this.hand.map((card) => ({ id: card.id, face: card.face })),
      counts: Object.fromEntries([...this.fans].map(([id, fan]) => [id, { count: fan.count, shown: fan.cards.length, faces: fan.cards.filter((c) => c.face !== BACK).length }])),
      topId: this.discard.at(-1)?.id ?? null,
      topFace: this.discard.at(-1)?.face ?? null,
      discardShown: this.discard.length,
      discardCount: this.discardCount,
      deckCount: this.deckCount,
    };
  }
}

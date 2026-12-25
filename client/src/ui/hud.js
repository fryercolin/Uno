// Everything on screen while a round is being played.
import { CATCH_PENALTY, EMOTES, SUITS, SUIT_IDS, cardName } from '@shared/cards.js';
import { h, icon, refill, setText } from './dom.js';
import { handArea } from './handArea.js';
import { EMOTE_ART, UI } from './icons.js';
import { createPlates, showBubble } from './plates.js';
import { avatarTile, matchText, miniCard, suitMark } from './widgets.js';

const LOG_LIMIT = 40;
const DOUBLE_TAP_MS = 400;
const SUIT_KEYS = Object.fromEntries(SUIT_IDS.map((id) => [id[0], id])); // e, t, d, v
const RING = 2 * Math.PI * 21;
const RING_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" class="ring-track"/><circle cx="24" cy="24" r="21" class="ring-fill" stroke-dasharray="${RING}"/></svg>`;

export function createHud({ state, on, toast, announce, openOptions, askLeave }) {
  const { nameOf, seatOf } = state;
  const isYou = (id) => id === state.youId;
  const who = (id) => (isYou(id) ? 'You' : nameOf(id));

  // ---- tools, log and emotes ----
  const toolButton = (label, art, onclick, extra) => h('button.icon-btn.tool', { 'aria-label': label, title: label, onclick, ...extra }, icon(art));
  const logButton = toolButton('Game log', UI.log, () => toggleLog(), { 'aria-expanded': false, 'aria-controls': 'game-log' });
  const emoteButton = toolButton('Reactions', UI.smile, () => toggleEmotes(), { 'aria-expanded': false });
  const tools = h('div.tools', null, toolButton('Leave table', UI.leave, () => askLeave()), toolButton('Options', UI.sliders, () => openOptions()), logButton, emoteButton);
  const logList = h('ol.log-list');
  const log = h('section.log.panel', { id: 'game-log', 'aria-label': 'Game log', hidden: true }, h('h3', null, 'Game log'), logList);
  const latest = h('p.latest', { 'aria-hidden': 'true' });
  const emotes = h('div.emotes.panel', { role: 'group', 'aria-label': 'Reactions', hidden: true }, EMOTES.map((id) =>
    h('button.emote-btn', { 'aria-label': EMOTE_ART[id].name, title: EMOTE_ART[id].name, onclick: () => { toggleEmotes(false); on.emote(id); } }, icon(EMOTE_ART[id].art, 'emote-art'))));
  const corner = h('div.corner', null, tools, h('div.corner-drop', null, emotes, log, latest));

  function toggleLog(open = log.hidden) {
    if (open) toggleEmotes(false);
    log.hidden = !open;
    latest.hidden = open;
    logButton.setAttribute('aria-expanded', open);
    logList.scrollTop = logList.scrollHeight;
    measure();
  }
  function toggleEmotes(open = emotes.hidden) {
    if (open) toggleLog(false);
    emotes.hidden = !open;
    emoteButton.setAttribute('aria-expanded', open);
    if (open) emotes.querySelector('button').focus({ focusVisible: false });
    measure();
  }

  let latestTimer;
  function addLog(line, suit) {
    logList.append(h('li', null, suit && suitMark(suit), h('span', null, line)));
    while (logList.childElementCount > LOG_LIMIT) logList.firstElementChild.remove();
    logList.scrollTop = logList.scrollHeight;
    setText(latest, line);
    latest.classList.add('show');
    clearTimeout(latestTimer);
    latestTimer = setTimeout(() => latest.classList.remove('show'), 4500);
  }

  // ---- active suit ----
  const suitTile = h('span.match-suit');
  const suitName = h('span.match-name');
  const stackTile = h('div.stack-tile', { hidden: true });
  const match = h('div.match', null, stackTile,
    h('div.match-token', { role: 'group', 'aria-label': 'Suit to match' }, suitTile, h('span.match-text', null, h('span.match-label', null, 'Match'), suitName)));

  // ---- turn banner ----
  const ring = icon(RING_SVG, 'ring');
  const ringFill = ring.querySelector('.ring-fill');
  const bannerAvatar = h('span.banner-avatar');
  const seconds = h('span.seconds', { hidden: true });
  const bannerName = h('span.banner-name');
  const bannerRest = h('span');
  const bannerYou = h('span.banner-you', null, 'You'); // stands in for "Your turn" where only a word fits
  const bannerTitle = h('span.banner-title', null, bannerYou, bannerName, bannerRest);
  const bannerHint = h('span.banner-hint');
  const myBubble = h('span.emote-bubble', { hidden: true });
  const banner = h('div.banner', null, h('span.banner-face', null, ring, bannerAvatar, seconds), h('span.banner-text', null, bannerTitle, bannerHint), myBubble);

  // ---- actions ----
  const callBtn = h('button.btn.call', { hidden: true, 'aria-keyshortcuts': 'L', onclick: () => act({ type: 'call' }) }, 'Last card!');
  const drawText = h('span', null, 'Draw');
  const drawBtn = h('button.btn.draw', { hidden: true, 'aria-keyshortcuts': 'D', onclick: () => tryDraw() }, icon(UI.deckCards), drawText);
  const passBtn = h('button.btn.pass', { hidden: true, 'aria-keyshortcuts': 'P', onclick: () => act({ type: 'pass' }) }, 'Pass');
  const dock = h('div.dock', null, callBtn, h('div.dock-row', null, drawBtn, passBtn));

  // ---- pickers ----
  const picker = h('div.picker.panel', { hidden: true, role: 'dialog' });
  let picking = null; // { cardId, kind: 'suit'|'target' }

  // ---- keyboard hand ----
  const handList = h('ul.hand-list', { 'aria-label': 'Your hand' });
  const cardTip = h('div.card-tip', { hidden: true, 'aria-hidden': 'true' });
  let focusIndex = -1;

  const callouts = h('div.callouts', { 'aria-hidden': 'true' });
  const plates = createPlates({
    state,
    onCatch: (id) => act({ type: 'catch', targetId: id }),
    onPick: (id) => pickSeat(id),
    // On a small screen an open drawer simply covers the plates; there is nowhere left to push them.
    getObstacles: () => [tools, match, banner, drawBtn, passBtn, callBtn, picker, ...(innerWidth > 1000 && innerHeight > 600 ? [emotes, log] : [])],
  });
  const bottom = h('div.bottom', null, banner, dock);
  const el = h('main.screen.hud', { 'aria-label': 'Table' }, plates.el, corner, match, handList, bottom, cardTip, picker, callouts);

  function measure() {
    if (!el.isConnected) return;
    fitHand();
    plates.measure();
  }

  /** Lifts the turn banner and buttons above the hand when the fan reaches the corners they sit in. */
  function fitHand() {
    const { clientWidth: width, clientHeight: height } = el;
    const hand = handArea(state.view?.hand.length ?? 0, width, height);
    const short = height <= 500 && width > height;
    const crowded = hand.left < 236;
    el.style.setProperty('--hand-h', `${Math.ceil(hand.height)}px`);
    el.style.setProperty('--corner', `${Math.floor(hand.left) - 20}px`);
    el.classList.toggle('lifted', crowded && !short);
    el.classList.toggle('compact', short && hand.left < 214);
    el.classList.toggle('tight', short && hand.left < 150); // no room for words beside the avatar
  }

  // ---- sending moves ----
  let sent = null;
  let sentTimer;
  let movedAt = -Infinity;
  /**
   * A double tap must not turn into a second move. The reply can beat the second tap, and by then Pass may sit where
   * Draw was, so any move this soon after another one is taken for the same tap. Choices made in a picker are `sure`.
   */
  function act(action, sure = false) {
    const key = JSON.stringify(action);
    if (sent === key) return;
    if (['play', 'draw', 'pass'].includes(action.type)) {
      if (!sure && performance.now() - movedAt < DOUBLE_TAP_MS) return;
      movedAt = performance.now();
    }
    sent = key;
    clearTimeout(sentTimer);
    sentTimer = setTimeout(() => { sent = null; }, 1500);
    on.action(action);
  }

  function whyNot(card) {
    const { view } = state;
    if (view.currentId !== state.youId) return "It's not your turn yet.";
    if (view.phase === 'drawn') return 'You can only play the card you just drew, or pass.';
    if (view.pendingDraw) return `Answer with a draw card or take ${view.pendingDraw}.`;
    return `${cardName(card)} doesn't fit. Match ${matchText(view)}.`;
  }

  function tryPlay(cardId) {
    const { view } = state;
    if (!view || view.phase === 'over') return;
    const card = view.hand.find((c) => c.id === cardId);
    if (!card) return;
    const option = view.legal.plays[cardId];
    if (!option) {
      closePicker();
      toast(whyNot(card), 'hint');
      return;
    }
    if (picking?.cardId === cardId) return closePicker();
    if (option.needsSuit) return pickSuit(card);
    if (option.needsTarget) return pickTarget(card);
    closePicker();
    act({ type: 'play', cardId });
  }

  function tryDraw() {
    const { view } = state;
    if (!view || view.phase === 'over') return;
    if (view.legal.canDraw) {
      closePicker();
      act({ type: 'draw' });
    } else {
      toast(view.currentId !== state.youId ? "It's not your turn yet." : 'You already drew. Play that card or pass.', 'hint');
    }
  }

  function openPicker(kind, card, title, body) {
    if (picking) closePicker();
    picking = { kind, cardId: card.id, returnTo: document.activeElement };
    toggleEmotes(false);
    picker.setAttribute('aria-label', title);
    picker.dataset.kind = kind;
    picker.replaceChildren(
      h('div.picker-head', null, h('h2', null, title), h('button.icon-btn', { 'aria-label': 'Cancel', onclick: () => closePicker() }, icon(UI.close))), body);
    picker.hidden = false;
    el.classList.add('picking');
    picker.querySelector('.pick').focus({ focusVisible: false });
    measure();
  }

  function closePicker() {
    if (!picking) return false;
    const { kind, returnTo } = picking;
    picking = null;
    picker.hidden = true;
    picker.replaceChildren();
    el.classList.remove('picking');
    if (kind === 'target') {
      state.targeting = null;
      on.targeting(null);
      plates.update();
    }
    if (returnTo?.isConnected && handList.contains(returnTo)) returnTo.focus({ preventScroll: true });
    measure();
    return true;
  }

  function pickSuit(card) {
    const holding = (suit) => state.view.hand.filter((c) => c.suit === suit).length;
    openPicker('suit', card, 'Choose a suit', h('div.suit-grid', null, SUIT_IDS.map((id) => {
      const n = holding(id);
      return h('button.pick.suit-pick', { 'data-suit': id, onclick: () => { closePicker(); act({ type: 'play', cardId: card.id, suit: id }, true); } },
        suitMark(id), h('span.suit-pick-name', null, SUITS[id].name), h('span.suit-pick-count', null, `You hold ${n}`));
    })));
  }

  function pickTarget(card) {
    const ids = state.view.players.filter((p) => !isYou(p.id)).map((p) => p.id);
    openPicker('target', card, 'Swap hands with', h('div.target-list', null, ids.map((id) => {
      const { count } = state.view.players.find((p) => p.id === id);
      return h('button.pick.target-pick', { onclick: () => pickSeat(id) }, avatarTile(seatOf(id)?.avatar),
        h('span.seat-label', null, nameOf(id)), h('span.seat-note', null, `${count} ${count === 1 ? 'card' : 'cards'}`));
    })));
    state.targeting = ids;
    on.targeting(ids);
    plates.update();
  }

  function pickSeat(id) {
    const { view } = state;
    if (!view) return;
    if (picking?.kind === 'target' && state.targeting?.includes(id)) {
      const { cardId } = picking;
      closePicker();
      act({ type: 'play', cardId, targetId: id }, true);
    } else if (view.legal.catchable.includes(id)) {
      act({ type: 'catch', targetId: id });
    }
  }

  // ---- hand, for keys and screen readers ----
  function drawHand() {
    const { view } = state;
    const cards = state.handOrder(view);
    const hadFocus = handList.contains(document.activeElement);
    const key = cards.map((c) => `${c.id}${view.legal.plays[c.id] ? '+' : ''}`).join();
    if (handList.dataset.key === key) return;
    handList.dataset.key = key;
    refill(handList, cards.map((card, i) => {
      const playable = Boolean(view.legal.plays[card.id]);
      return h('li', null, h('button', {
        'data-key': card.id, tabindex: i === Math.max(0, Math.min(focusIndex, cards.length - 1)) ? 0 : -1,
        'aria-label': `${cardName(card)}${playable ? ', playable' : ''}`,
        onclick: () => tryPlay(card.id),
        onfocus: () => focusCard(card, i),
        onblur: () => blurCard(),
      }));
    }));
    // The focused card was played: stay at the same place in the hand.
    if (hadFocus && !handList.contains(document.activeElement)) focusHand(Math.min(focusIndex, cards.length - 1));
  }

  function focusHand(index) {
    const buttons = handList.querySelectorAll('button');
    if (!buttons.length) return;
    const at = (index + buttons.length) % buttons.length;
    buttons.forEach((b, i) => { b.tabIndex = i === at ? 0 : -1; });
    buttons[at].focus({ preventScroll: true });
  }

  function focusCard(card, index) {
    focusIndex = index;
    on.focusCard(card.id);
    const playable = Boolean(state.view?.legal.plays[card.id]);
    cardTip.replaceChildren(miniCard(card), h('span', null, h('strong', null, cardName(card)),
      h('span', null, playable ? 'Press Enter to play' : state.view?.currentId === state.youId ? "Doesn't fit right now" : 'Not your turn yet')));
    cardTip.hidden = false;
  }

  function blurCard() {
    on.focusCard(null);
    cardTip.hidden = true;
  }

  /** @returns {boolean} true when the key was used */
  function onKey(event) {
    const { view } = state;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      if (closePicker()) return true;
      if (!emotes.hidden) { toggleEmotes(false); emoteButton.focus(); return true; }
      if (!log.hidden) { toggleLog(false); return true; }
      return false;
    }
    if (!view || view.phase === 'over') return false;
    const step = { arrowright: 1, arrowdown: 1, arrowleft: -1, arrowup: -1 }[key];
    if (step) {
      const group = [picker, emotes].find((g) => !g.hidden);
      if (group) {
        const items = [...group.querySelectorAll('.pick, .emote-btn')];
        const at = items.indexOf(document.activeElement);
        items[(at + step + items.length) % items.length].focus();
      } else if (handList.contains(document.activeElement)) focusHand(focusIndex + step);
      else focusHand(focusIndex < 0 ? (step > 0 ? 0 : -1) : Math.min(focusIndex, view.hand.length - 1));
      return true;
    }
    if (picking?.kind === 'suit' && /^[1-4]$/.test(key)) { picker.querySelectorAll('.pick')[key - 1].click(); return true; }
    if (picking?.kind === 'suit' && SUIT_KEYS[key]) { picker.querySelector(`[data-suit=${SUIT_KEYS[key]}]`).click(); return true; }
    if (picking) return false; // these keys would close the picker and make some other move
    if (key === 'd') { tryDraw(); return true; }
    if (key === 'p' && view.legal.canPass) { passBtn.click(); return true; }
    if (key === 'l' && view.legal.canCall) { callBtn.click(); return true; }
    if (key === 'c' && view.legal.catchable.length) { act({ type: 'catch', targetId: view.legal.catchable[0] }); return true; }
    return false;
  }

  // ---- drawing the current state ----
  function hint(view) {
    if (view.currentId !== state.youId) {
      if (Object.keys(view.legal.plays).length) return 'You hold the same card. Jump in!';
      const seats = view.players;
      const at = seats.findIndex((p) => p.id === view.currentId);
      const next = seats[(at + view.direction + seats.length) % seats.length].id;
      return isYou(next) ? "You're next" : `Then ${nameOf(next)}`;
    }
    const canPlay = Object.keys(view.legal.plays).length > 0;
    if (view.phase === 'drawn') {
      const card = view.hand.find((c) => c.id === view.drawnCardId);
      return card ? `You drew ${cardName(card)}. Play it or pass.` : 'Play the card you drew, or pass.';
    }
    if (view.pendingDraw) return canPlay ? `Add a draw card or take ${view.pendingDraw}` : `Take ${view.pendingDraw} cards`;
    return canPlay ? `Match ${matchText(view)}` : 'Nothing fits. Draw a card.';
  }

  function update() {
    const { view, room } = state;
    const over = view?.phase === 'over';
    const live = Boolean(view && !over);
    el.classList.toggle('live', live);
    match.hidden = banner.hidden = dock.hidden = !live;
    if (!live) {
      closePicker();
      if (cardTip.contains(document.activeElement) || !cardTip.hidden) blurCard();
      handList.replaceChildren();
      delete handList.dataset.key;
      plates.update();
      measure();
      return;
    }
    const { legal } = view;
    const mine = view.currentId === state.youId;
    if (picking && !legal.plays[picking.cardId]) closePicker();

    if (match.dataset.suit !== view.suit) {
      match.dataset.suit = view.suit;
      suitTile.replaceChildren(suitMark(view.suit));
      setText(suitName, SUITS[view.suit].name);
      restart(match, 'changed');
    }
    stackTile.hidden = !view.pendingDraw;
    if (view.pendingDraw && stackTile.textContent !== `+${view.pendingDraw}`) {
      setText(stackTile, `+${view.pendingDraw}`);
      restart(stackTile, 'changed');
    }

    const seat = seatOf(view.currentId);
    if (bannerAvatar.dataset.avatar !== seat?.avatar) {
      bannerAvatar.dataset.avatar = seat?.avatar;
      bannerAvatar.replaceChildren(avatarTile(seat?.avatar));
    }
    if (mine && !banner.classList.contains('mine')) restart(banner, 'changed');
    banner.classList.toggle('mine', mine);
    setText(bannerName, mine ? 'Your' : nameOf(view.currentId));
    setText(bannerRest, mine ? ' turn' : "'s turn");
    setText(bannerHint, hint(view));

    const canPlay = Object.keys(legal.plays).length > 0;
    drawBtn.hidden = !legal.canDraw;
    drawBtn.classList.toggle('primary', !canPlay);
    setText(drawText, view.pendingDraw ? `Take ${view.pendingDraw}` : 'Draw');
    passBtn.hidden = !legal.canPass;
    callBtn.hidden = !legal.canCall;
    el.classList.toggle('calling', Boolean(legal.canCall));
    callBtn.classList.toggle('urgent', Boolean(view.players.find((p) => isYou(p.id))?.vulnerable));
    el.dataset.actions = [drawBtn, passBtn].filter((b) => !b.hidden).length;

    drawHand();
    plates.update();
    measure();
    tick();
    if (room) banner.dataset.timer = state.turnEndsAt ? 'on' : 'off';
  }

  // ---- timer ----
  let lastTick = null;
  function tick() {
    const { view, turnEndsAt, clockOffset, room } = state;
    const on_ = Boolean(turnEndsAt && view && view.phase !== 'over');
    seconds.hidden = true;
    banner.classList.remove('hurry');
    if (!on_) return;
    const total = (room?.turnSeconds || 30) * 1000;
    const left = Math.max(0, turnEndsAt - (Date.now() + (clockOffset ?? 0)));
    ringFill.style.strokeDashoffset = RING * (1 - Math.min(1, left / total));
    const s = Math.ceil(left / 1000);
    const mine = view.currentId === state.youId;
    if (s <= 10) {
      seconds.hidden = false;
      setText(seconds, String(s));
    }
    banner.classList.toggle('hurry', s <= 5);
    const mark = `${turnEndsAt}:${s}`;
    if (mine && s <= 5 && s > 0 && lastTick !== mark) {
      lastTick = mark;
      on.sound('tick');
      if (s === 5) announce('5 seconds left.');
    }
  }
  setInterval(() => { if (state.turnEndsAt && el.isConnected && !document.hidden) tick(); }, 200);

  // ---- what just happened ----
  function describe(event) {
    const you = isYou(event.playerId);
    switch (event.type) {
      case 'start': return ['New round', event.top.suit, `New round. The first card is ${cardName(event.top)}.`];
      case 'play': {
        const verb = event.jumpIn ? 'jumped in with' : 'played';
        const chose = event.card.suit ? '' : ` and chose ${SUITS[event.suit].name}`;
        return [`${who(event.playerId)} ${verb} ${cardName(event.card)}${chose}`, event.suit];
      }
      case 'draw': {
        if (event.reason === 'caught') return null;
        const what = you && event.cards?.length === 1 ? cardName(event.cards[0]) : event.count === 1 ? 'a card' : `${event.count} cards`;
        return [`${who(event.playerId)} drew ${what}`];
      }
      case 'skip': return [`${who(event.playerId)} lost a turn`];
      case 'flip': return ['Play changed direction'];
      case 'stack': return [`The stack is now +${event.amount}`];
      case 'swap': return [`${who(event.a)} swapped hands with ${isYou(event.b) ? 'you' : nameOf(event.b)}`];
      case 'rotate': return ['Every hand moved one seat'];
      case 'call': return [`${who(event.playerId)} called “Last card!”`];
      case 'catch': return [`${who(event.playerId)} caught ${isYou(event.targetId) ? 'you' : nameOf(event.targetId)}: draw ${CATCH_PENALTY}`];
      case 'pass': return [`${who(event.playerId)} passed`];
      case 'reshuffle': return ['The discards were shuffled back in'];
      case 'win': return [`${who(event.playerId)} won the round with ${event.points} ${event.points === 1 ? 'point' : 'points'}`];
      default: return null;
    }
  }

  /** The one or two moments of a batch worth shouting about, biggest first. */
  function calloutsFor(events) {
    const has = (type) => events.find((e) => e.type === type);
    const list = [];
    const caught = has('catch');
    const call = has('call');
    const play = has('play');
    const stack = has('stack');
    const taken = events.find((e) => e.type === 'draw' && (e.reason === 'effect' || e.reason === 'stack'));
    const skip = has('skip');
    const swap = has('swap');
    if (has('win')) return [];
    if (caught) list.push(['Caught!', isYou(caught.targetId) ? `You draw ${CATCH_PENALTY}` : `${nameOf(caught.targetId)} draws ${CATCH_PENALTY}`, 'ember']);
    if (call) list.push(['Last card!', who(call.playerId), 'volt']);
    if (play?.jumpIn) list.push(['Jump in!', who(play.playerId), 'tide']);
    if (stack) list.push([`+${stack.amount} stack`, '', 'ember']);
    else if (taken) list.push([`+${taken.count}`, isYou(taken.playerId) ? 'You draw' : `${nameOf(taken.playerId)} draws`, 'ember']);
    else if (has('flip')) list.push(['Flipped!', skip ? (isYou(play?.playerId) ? 'Go again' : `${nameOf(play?.playerId)} goes again`) : '', 'dusk']);
    else if (skip) list.push(['Skipped!', isYou(skip.playerId) ? 'You lose a turn' : nameOf(skip.playerId), 'dusk']);
    if (swap) list.push(['Hands swapped', `${who(swap.a)} and ${isYou(swap.b) ? 'you' : nameOf(swap.b)}`, 'tide']);
    if (has('rotate')) list.push(['Pass it on!', 'Every hand moves one seat', 'tide']);
    return list.slice(0, 2);
  }

  const queue = [];
  let showing = false;
  function nextCallout() {
    if (showing || !queue.length) return;
    // Bots can be quicker than the eye; drop the backlog rather than lag behind the table.
    if (queue.length > 3) queue.splice(0, queue.length - 3);
    const [text, note, suit] = queue.shift();
    showing = true;
    callouts.replaceChildren(h('div.callout', { 'data-suit': suit }, h('span.callout-text', null, text), note && h('span.callout-note', null, note)));
    setTimeout(() => {
      showing = false;
      if (queue.length) nextCallout();
      else callouts.replaceChildren();
    }, queue.length ? 800 : 1350);
  }

  function events(list, view) {
    const spoken = [];
    for (const event of list) {
      if (event.type === 'start') logList.replaceChildren();
      const line = describe(event);
      if (!line) continue;
      const [text, suit, long] = line;
      addLog(text, suit);
      spoken.push(`${long ?? text}.`.replace(/([.!?]”?)\.$/, '$1'));
    }
    queue.push(...calloutsFor(list));
    nextCallout();
    if (view && view.phase !== 'over' && view.currentId === state.youId && list.some((e) => e.type === 'turn')) spoken.push(`Your turn. ${hint(view)}.`.replace('..', '.'));
    if (spoken.length) announce(spoken.join(' '));
  }

  addEventListener('resize', measure);
  document.addEventListener('pointerdown', (event) => {
    if (!emotes.hidden && !emotes.contains(event.target) && !emoteButton.contains(event.target)) toggleEmotes(false);
  });

  return {
    el,
    update,
    events,
    onKey,
    tryPlay,
    tryDraw,
    pickSeat,
    measure,
    unlockAction: () => { sent = null; },
    setLayout: plates.setLayout,
    emote(id, emoteId) {
      if (isYou(id)) showBubble(myBubble, emoteId);
      else plates.emote(id, emoteId);
      announce(`${who(id)} reacted: ${EMOTE_ART[emoteId]?.name.toLowerCase() ?? emoteId}.`);
    },
    reset() {
      closePicker();
      toggleEmotes(false);
      toggleLog(false);
      logList.replaceChildren();
      latest.classList.remove('show');
      queue.length = 0;
      callouts.replaceChildren();
      focusIndex = -1;
    },
  };
}

function restart(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

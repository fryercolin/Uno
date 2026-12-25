// The interface: one root, three screens (menu, lobby, table) and a layer of dialogs. See docs/CONTRACT.md.
import { sortHand } from '../scene/handOrder.js';
import { h, icon, setText } from './dom.js';
import { createHud } from './hud.js';
import { UI } from './icons.js';
import { createLobby, createRulesPanel, createSeatPanel } from './lobby.js';
import { createMenu } from './menu.js';
import { createHelpBody, createOptionsBody, createRoundOver } from './panels.js';
import { createSheets } from './sheets.js';

const ROUND_OVER_DELAY = 1700; // lets the winning card land before the scores cover the table
const OVERLAY_DELAY = 600;

export function createUI({ root, options, practiceOnly = false, on: handlers }) {
  const noop = () => {};
  const on = { sound: noop, ...handlers };
  const local = { ...options };
  on.options = (patch) => {
    Object.assign(local, patch);
    applyOptions();
    handlers.options(patch);
  };

  const state = {
    room: null, youId: null, view: null, turnEndsAt: null, clockOffset: 0, targeting: null, practice: false, status: 'connecting',
    /** Everyone seen at this table. Someone who leaves mid-round loses their seat, but a bot may have just won in it. */
    known: new Map(),
    seatOf: (id) => state.room?.seats.find((s) => s.id === id) ?? state.known.get(id),
    nameOf: (id) => state.seatOf(id)?.name ?? 'Someone',
    // The order cards sit in on screen, so arrow keys move the way the eye does.
    handOrder: (view) => sortHand(view.hand),
  };

  // ---- layers ----
  const stage = h('div.stage');
  const toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
  const live = h('div.sr-only', { 'aria-live': 'polite', 'aria-atomic': 'true' });
  root.classList.add('ui');
  root.replaceChildren(stage);
  const sheets = createSheets(root, () => [stage]);

  const overlayTitle = h('h2', null, 'Reconnecting…');
  const overlayText = h('p');
  const overlay = h('div.overlay', { hidden: true }, h('div.panel.overlay-card', { role: 'alertdialog', 'aria-label': 'Connection lost' },
    h('div.shuffle', { 'aria-hidden': 'true' }, h('span'), h('span'), h('span')), overlayTitle,
    overlayText,
    h('button.btn', { onclick: () => on.leave() }, 'Leave table')));
  root.append(overlay, toasts, live);

  // ---- messages ----
  let announceTimer;
  let pending = [];
  /** Lines that arrive close together are read as one, so none is cut off. */
  function announce(text) {
    pending.push(text);
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { live.textContent = pending.slice(-6).join(' '); pending = []; }, 120);
  }

  function toast(message, kind = 'info') {
    const same = [...toasts.children].find((t) => t.dataset.message === message);
    same?.remove();
    const el = h(`div.toast.${kind}`, { 'data-message': message }, kind === 'error' && icon(UI.alert), h('span', null, message));
    toasts.append(el);
    while (toasts.childElementCount > 2) toasts.firstElementChild.remove();
    setTimeout(() => el.classList.add('leaving'), kind === 'error' ? 5200 : 2800);
    setTimeout(() => el.remove(), kind === 'error' ? 5500 : 3100);
  }

  // ---- dialogs ----
  let optionsBody = null;
  function openOptions() {
    optionsBody = createOptionsBody({ options: local, on });
    // Mid-round this is how a host reaches the player list, for example to remove someone who stopped playing.
    const hosting = state.view && !state.practice && state.room?.hostId === state.youId;
    const table = hosting && h('button.btn', { onclick: () => openTable() }, 'Players and rules');
    sheets.open({ title: 'Options', body: [table, optionsBody.el], className: 'sheet-side', onClose: () => { optionsBody = null; } });
  }
  const openHelp = () => sheets.open({ title: 'How to play', body: createHelpBody(), className: 'sheet-help' });

  function askLeave() {
    const midRound = state.view && state.view.phase !== 'over';
    const stay = h('button.btn', { onclick: () => sheets.close() }, 'Stay');
    sheets.open({
      title: 'Leave the table?',
      body: h('p', null, state.practice ? 'This practice game will end.' : midRound ? 'A bot will play your cards until the round ends.' : 'You can come back with the room code.'),
      className: 'sheet-small',
      actions: [stay, h('button.btn.danger', { onclick: () => { sheets.close(); on.leave(); } }, 'Leave')],
      focus: stay,
    });
  }

  let tableSheet = null;
  function openTable() {
    const seats = createSeatPanel({ state, on, toast });
    const rules = createRulesPanel({ state, on });
    tableSheet = () => { seats.update(); rules.update(); };
    tableSheet();
    sheets.open({
      title: 'Rules and seats', body: h('div.table-settings', null, seats.el, rules.el), className: 'sheet-wide',
      onClose: () => { tableSheet = null; },
    });
  }

  // ---- screens ----
  const menu = createMenu({
    options: local, practiceOnly, on, sheets, toast, openOptions, openHelp, setPractice: (value) => { state.practice = value; },
  });
  const lobby = createLobby({ state, on, toast });
  const hud = createHud({ state, on, toast, announce, openOptions, askLeave });
  const roundOver = createRoundOver({ state, on, openTable, leave: askLeave });
  hud.el.append(roundOver.el);

  let screen = null;
  function draw() {
    const { room } = state;
    // Someone who joins between rounds has no table to look at yet, so they wait in the lobby.
    const next = !room ? menu : room.status !== 'playing' && !state.view ? lobby : hud;
    if (next !== screen) {
      const first = screen === null;
      screen = next;
      if (!first) sheets.close({ silent: true });
      stage.replaceChildren(next.el);
      root.dataset.screen = next === menu ? 'menu' : next === lobby ? 'lobby' : 'table';
      if (next === menu) menu.home();
      if (next === lobby) announce(state.practice ? 'Practice table.' : `You're in room ${room.code.split('').join(' ')}.`);
      if (next === hud) hud.measure();
    }
    if (next === lobby) lobby.update();
    if (next === hud) hud.update();
    roundOver.update();
    tableSheet?.();
  }

  // The panel waits for the last card, except when joining a table whose round has already ended.
  let overTimer;
  function showRoundOver(delay) {
    clearTimeout(overTimer);
    overTimer = setTimeout(() => {
      if (state.view?.phase !== 'over' || !state.room) return;
      roundOver.update();
      roundOver.el.hidden = false;
      hud.el.classList.add('round-ended');
      if (!sheets.isOpen) roundOver.focus();
    }, delay);
  }
  function hideRoundOver() {
    clearTimeout(overTimer);
    roundOver.el.hidden = true;
    hud.el.classList.remove('round-ended');
  }

  // ---- connection ----
  let overlayTimer;
  function drawConnection() {
    const lost = Boolean(state.room) && !state.practice && !practiceOnly && state.status !== 'online';
    if (!lost) {
      clearTimeout(overlayTimer);
      overlayTimer = null;
      overlay.hidden = true;
      if (!sheets.isOpen) stage.inert = false;
      return;
    }
    setText(overlayTitle, state.status === 'offline' ? 'Connection lost' : 'Reconnecting…');
    setText(overlayText, state.room.status === 'playing'
      ? "A bot is playing your cards. You'll get your seat back as soon as you're online."
      : "We're keeping your seat. You'll be back as soon as you're online.");
    overlayTimer ??= setTimeout(() => {
      sheets.close({ silent: true });
      stage.inert = true;
      overlay.hidden = false;
      overlay.querySelector('button').focus({ focusVisible: false });
    }, OVERLAY_DELAY);
  }

  // ---- options that change the interface itself ----
  function applyOptions() {
    root.classList.toggle('calm', Boolean(local.reducedMotion));
  }

  // ---- input ----
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button && !button.closest('.hand-list')) on.sound('click');
  });

  addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (!overlay.hidden) return;
    if (sheets.isOpen) {
      if (event.key === 'Escape') { event.preventDefault(); sheets.close(); }
      return;
    }
    if (event.target.closest?.('input, textarea, select, [role="radiogroup"]')) {
      if (event.key === 'Escape') { event.target.blur(); if (screen === menu) menu.back(); }
      return;
    }
    const used = screen === hud ? hud.onKey(event) : event.key === 'Escape' && screen === menu && menu.back();
    if (used) event.preventDefault();
  });

  applyOptions();
  draw();

  return {
    setStatus(status) {
      if (practiceOnly) return;
      state.status = status;
      menu.setStatus(status);
      drawConnection();
    },
    setRoom(room, youId) {
      state.room = room;
      state.youId = youId;
      if (!room) {
        state.known.clear();
        state.practice = false;
        state.view = null;
        state.turnEndsAt = null;
        hud.reset();
        hideRoundOver();
      } else {
        for (const seat of room.seats) state.known.set(seat.id, seat);
        menu.stopWaiting();
      }
      draw();
      drawConnection();
    },
    setView(view, { turnEndsAt = null, clockOffset = 0 } = {}) {
      const before = state.view;
      state.view = view;
      state.turnEndsAt = turnEndsAt;
      state.clockOffset = clockOffset;
      hud.unlockAction();
      if (!view || view.phase !== 'over') hideRoundOver();
      else if (before?.phase !== 'over') showRoundOver(before ? ROUND_OVER_DELAY : 0);
      if (!view) hud.reset();
      draw();
    },
    events: (events, view) => hud.events(events, view),
    setLayout: (map) => hud.setLayout(map),
    tryPlay: (cardId) => { if (!sheets.isOpen) hud.tryPlay(cardId); },
    tryDraw: () => { if (!sheets.isOpen) hud.tryDraw(); },
    pickSeat: (playerId) => { if (!sheets.isOpen) hud.pickSeat(playerId); },
    emote: (playerId, id) => hud.emote(playerId, id),
    error({ message }) {
      menu.stopWaiting();
      hud.unlockAction();
      toast(message || 'Something went wrong. Try again.', 'error');
    },
    setOptions(next) {
      Object.assign(local, next);
      applyOptions();
      menu.refresh();
      optionsBody?.update();
    },
    setJoinCode: (code) => menu.setJoinCode(code),
  };
}

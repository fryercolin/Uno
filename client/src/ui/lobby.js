// The room before a round: code, seats, rules. The same two panels are reused between rounds.
import { BOT_LEVELS, MIN_PLAYERS, RULES, SUIT_IDS, TURN_SECONDS_CHOICES } from '@shared/cards.js';
import { copyText, h, icon, refill, segmented, setText } from './dom.js';
import { UI } from './icons.js';
import { LEVEL_NAMES } from './menu.js';
import { avatarTile } from './widgets.js';

export const inviteLink = (code) => {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.href;
};

function copyButton(label, uiIcon, getText, toast) {
  const text = h('span', null, label);
  const slot = h('span.btn-icon', null, icon(uiIcon));
  let timer;
  return h('button.btn', {
    onclick: async () => {
      if (!await copyText(getText())) return toast(`Couldn't copy. Share this: ${getText()}`, 'error');
      slot.replaceChildren(icon(UI.check));
      setText(text, 'Copied');
      clearTimeout(timer);
      timer = setTimeout(() => { slot.replaceChildren(icon(uiIcon)); setText(text, label); }, 1800);
    },
  }, slot, text);
}

export function createSeatPanel({ state, on, toast, onLeave }) {
  const codeRow = h('div.room-code', null);
  const share = h('div.share', null,
    copyButton('Copy code', UI.copy, () => state.room.code, toast),
    copyButton('Copy invite link', UI.link, () => inviteLink(state.room.code), toast));
  const codeBlock = h('div.code-block', null, h('p.field-label', null, 'Room code'), codeRow, share);
  const title = h('h2');
  const count = h('span.seat-count');
  const list = h('ul.seats');
  let botLevel = 'normal';
  const levelPick = segmented({
    label: 'Level for new bots', value: botLevel, onPick: (id) => { botLevel = id; },
    choices: BOT_LEVELS.map((id) => ({ id, label: LEVEL_NAMES[id] })), className: 'small',
  });
  const addBot = h('button.btn', { onclick: () => on.addBot(botLevel) }, icon(UI.plus), 'Add bot');
  const botRow = h('div.bot-row', null, levelPick.el, addBot);
  const el = h('section.panel.seat-panel', { 'aria-label': 'Players' },
    onLeave && h('div.view-head', null,
      h('button.icon-btn', { 'aria-label': 'Leave room', onclick: onLeave }, icon(UI.back)), title),
    codeBlock,
    h('div.seat-head', null, h('h3', null, 'Players'), count), list, botRow);

  let drawn = '';
  let drawnCode = '';
  return {
    el,
    update() {
      const { room, youId, practice } = state;
      if (!room) return;
      const host = room.hostId === youId;
      codeBlock.hidden = practice;
      setText(title, practice ? 'Practice table' : host ? 'Your table' : `${state.nameOf(room.hostId)}'s table`);
      if (drawnCode !== room.code) {
        drawnCode = room.code;
        codeRow.replaceChildren(h('span.sr-only', null, [...room.code].join(' ')),
          ...[...room.code].map((ch, i) => h('span.code-card', { 'aria-hidden': 'true', 'data-suit': SUIT_IDS[i % 4] }, ch)));
      }
      setText(count, `${room.seats.length} of ${room.maxSeats}`);
      const live = room.status === 'playing';
      botRow.hidden = !host || live || room.seats.length >= room.maxSeats;
      const key = JSON.stringify([room.seats, room.hostId, youId, live]);
      if (key === drawn) return;
      drawn = key;
      refill(list, room.seats.map((seat) => {
        const notes = [
          seat.id === room.hostId && !seat.isBot && 'Host',
          seat.isBot && `${LEVEL_NAMES[seat.level] ?? ''} bot`.trim(),
          !seat.isBot && !seat.connected && 'Away',
        ].filter(Boolean).join(', ');
        return h('li.seat', { class: seat.connected || seat.isBot ? '' : 'away' }, avatarTile(seat.avatar),
          h('span.seat-name', null, h('span.seat-label', null, seat.name), seat.id === youId && h('span.you-tag', null, 'You')),
          notes && h('span.seat-note', null, notes),
          host && seat.id !== youId && !(live && seat.isBot) && h('button.icon-btn.small', {
            'aria-label': `Remove ${seat.name}`, 'data-key': `rm-${seat.id}`, onclick: () => on.removeSeat(seat.id),
          }, icon(UI.close)));
      }), Array.from({ length: Math.max(0, room.maxSeats - room.seats.length) }, () =>
        h('li.seat.empty', { 'aria-hidden': 'true' }, h('span.avatar.vacant'), h('span', null, 'Open seat'))));
    },
  };
}

export function createRulesPanel({ state, on, footer }) {
  const note = h('p.hint');
  const toggles = Object.entries(RULES).map(([id, rule]) => {
    const button = h('button.rule', {
      role: 'switch', 'aria-checked': false,
      onclick: () => { if (isHost()) on.settings({ rules: { [id]: !state.room.rules[id] } }); },
    }, h('span.rule-text', null, h('span.rule-name', null, rule.name), h('span.rule-blurb', null, rule.blurb)), h('span.switch', { 'aria-hidden': 'true' }));
    return { id, button };
  });
  const timer = segmented({
    label: 'Turn timer', value: 30, onPick: (turnSeconds) => on.settings({ turnSeconds }),
    choices: TURN_SECONDS_CHOICES.map((s) => ({ id: s, label: s ? `${s}s` : 'Off', aria: s ? `${s} seconds` : 'No timer' })),
  });
  const isHost = () => state.room?.hostId === state.youId && state.room.status !== 'playing';
  const el = h('section.panel.rules-panel', { 'aria-label': 'Rules' },
    h('div.panel-scroll', null, h('h3', null, 'Optional rules'), note, h('div.rules', null, toggles.map((t) => t.button)),
      h('div.field', null, h('span.field-label', null, 'Turn timer'), timer.el)),
    footer);
  return {
    el,
    update() {
      const { room } = state;
      if (!room) return;
      const host = room.hostId === state.youId;
      const live = room.status === 'playing';
      const locked = !host || live;
      note.hidden = !locked;
      setText(note, live ? 'Rules can change between rounds.' : `${state.nameOf(room.hostId)} picks the rules.`);
      for (const { id, button } of toggles) {
        button.setAttribute('aria-checked', Boolean(room.rules[id]));
        button.setAttribute('aria-disabled', locked);
      }
      timer.set(room.turnSeconds);
      timer.setDisabled(locked);
    },
  };
}

export function createLobby({ state, on, toast }) {
  const start = h('button.btn.primary.big', { onclick: () => { if (canStart()) on.start(); } });
  const status = h('p.start-note', { role: 'status' });
  const seats = createSeatPanel({ state, on, toast, onLeave: () => on.leave() });
  const rules = createRulesPanel({ state, on, footer: h('div.start-bar', null, status, start) });
  const canStart = () => state.room?.hostId === state.youId && state.room.seats.length >= MIN_PLAYERS;
  const el = h('main.screen.lobby', { 'aria-label': 'Room' }, seats.el, rules.el);
  return {
    el,
    update() {
      const { room, youId, practice } = state;
      if (!room) return;
      seats.update();
      rules.update();
      const host = room.hostId === youId;
      start.hidden = !host;
      start.disabled = !canStart();
      setText(start, room.status === 'over' ? 'Next round' : 'Start game');
      setText(status, host
        ? (canStart() ? '' : practice ? 'Add a bot to start.' : 'Invite a friend or add a bot to start.')
        : `Waiting for ${state.nameOf(room.hostId)} to start.`);
      status.hidden = !status.textContent;
    },
  };
}

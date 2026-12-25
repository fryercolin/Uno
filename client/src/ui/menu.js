// Main menu: who you are, then create, join or practice.
import { BOT_LEVELS } from '@shared/cards.js';
import { h, icon, segmented, setText } from './dom.js';
import { AVATAR_ART, UI } from './icons.js';
import { avatarPicker, avatarTile, wordmark } from './widgets.js';

export const LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', sharp: 'Sharp' };
const BUSY_MS = 12_000;

export function createMenu({ options, practiceOnly, on, sheets, toast, openOptions, openHelp, setPractice }) {
  let view = 'home';
  let invited = null;
  let status = 'connecting';
  let busy = null; // 'create' | 'join' while waiting for the server
  let busyTimer;

  // ---- name tag ----
  const nameInput = h('input.name-input', {
    id: 'player-name', maxlength: 16, autocomplete: 'nickname', spellcheck: 'false', enterkeyhint: 'done', value: options.name,
    onchange: commitName,
    onkeydown: (event) => { if (event.key === 'Enter') nameInput.blur(); },
  });
  const avatarSlot = h('button.avatar-button', { onclick: openAvatars });
  const nameTag = h('div.name-tag', null, avatarSlot,
    h('div.name-field', null, h('label', { for: 'player-name' }, 'Your name'), nameInput));

  function drawAvatar() {
    const art = AVATAR_ART[options.avatar];
    avatarSlot.replaceChildren(avatarTile(options.avatar), h('span.avatar-edit', null, icon(UI.pencil)));
    avatarSlot.setAttribute('aria-label', `Avatar: ${art.name}. Change avatar`);
    nameInput.placeholder = art.name;
  }

  function commitName() {
    const name = nameInput.value.trim().replace(/\s+/g, ' ');
    nameInput.value = name;
    if (name !== options.name) on.options({ name });
  }

  /** Nobody should be stopped by an empty name field: the avatar's name stands in. */
  function readyName() {
    if (!nameInput.value.trim()) nameInput.value = AVATAR_ART[options.avatar].name;
    commitName();
  }

  function openAvatars() {
    const picker = avatarPicker({
      value: options.avatar,
      onPick: (avatar) => { on.options({ avatar }); drawAvatar(); },
    });
    sheets.open({ title: 'Pick your avatar', body: picker.el, className: 'sheet-small', actions: [h('button.btn.primary', { onclick: () => sheets.close() }, 'Done')] });
  }

  // ---- views ----
  const slab = (cls, art, title, note, onclick) =>
    h(`button.slab.${cls}`, { onclick, 'data-key': cls }, h('span.slab-icon', null, icon(art)),
      h('span.slab-text', null, h('span.slab-title', null, title), h('span.slab-note', null, note)));

  const createSlab = slab('slab-create', UI.plus, 'Create a room', 'Get a code to share with friends', () => {
    readyName();
    setPractice(false);
    wait('create');
    on.create();
  });
  const joinSlab = slab('slab-join', UI.enter, 'Join a room', 'Enter a 4-letter code', () => show('join'));
  const practiceSlab = slab('slab-practice', UI.bot, 'Practice', 'Play against bots', () => show('practice'));
  const home = h('div.menu-view.home', null, practiceOnly
    ? [practiceSlab, h('p.menu-line', null, 'Online rooms need the full version.')]
    : [createSlab, joinSlab, practiceSlab]);
  if (practiceOnly) practiceSlab.classList.add('slab-main');

  const codeInput = h('input.code-input', {
    id: 'room-code', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'go',
    'aria-describedby': 'code-hint',
    oninput: () => setCode(codeInput.value),
    onpaste: (event) => {
      const text = event.clipboardData?.getData('text') ?? '';
      const code = text.match(/[?&]room=([a-z]{4})\b/i)?.[1];
      if (code) { event.preventDefault(); setCode(code); }
    },
  });
  const codeTiles = [0, 1, 2, 3].map(() => h('span.code-tile'));
  const joinGo = h('button.btn.primary.big', { type: 'submit' }, 'Join room');
  joinGo.type = 'submit';
  const joinForm = h('form.menu-view.panel', {
    novalidate: true,
    onsubmit: (event) => { event.preventDefault(); join(codeInput.value); },
  }, viewHead('Join a room'),
  h('div.code-entry', null, h('label', { for: 'room-code' }, 'Room code'),
    h('div.code-box', null, codeInput, h('div.code-tiles', { 'aria-hidden': 'true' }, codeTiles))),
  h('p.hint', { id: 'code-hint' }, 'The host can see the code in their lobby.'), joinGo);

  function setCode(value) {
    const code = value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    codeInput.value = code;
    codeTiles.forEach((tile, i) => {
      setText(tile, code[i] ?? '');
      tile.classList.toggle('next', i === code.length);
    });
    joinGo.disabled = code.length < 4;
  }

  function join(code) {
    if (code.length < 4 || busy) return;
    readyName();
    setPractice(false);
    wait('join');
    on.join(code);
  }

  let bots = 3;
  let level = 'normal';
  const botPick = segmented({
    label: 'Number of bots', value: bots, onPick: (n) => { bots = n; },
    choices: [1, 2, 3, 4, 5].map((n) => ({ id: n, label: String(n), aria: `${n} ${n === 1 ? 'bot' : 'bots'}` })),
  });
  const levelPick = segmented({
    label: 'Bot level', value: level, onPick: (id) => { level = id; },
    choices: BOT_LEVELS.map((id) => ({ id, label: LEVEL_NAMES[id] })),
  });
  const practice = h('div.menu-view.panel', null, viewHead('Practice'),
    h('div.field', null, h('span.field-label', null, 'Bots'), botPick.el),
    h('div.field', null, h('span.field-label', null, 'Level'), levelPick.el),
    h('button.btn.primary.big', {
      onclick: () => { readyName(); setPractice(true); on.practice(bots, level); },
    }, 'Set up table'));

  const inviteCode = h('span.invite-code');
  const inviteGo = h('button.btn.primary.big', { onclick: () => join(invited) }, 'Join');
  const invite = h('div.menu-view.panel.invite', null,
    h('h2', null, "You're invited to room ", inviteCode), inviteGo,
    h('button.text-button', { onclick: () => { invited = null; show('home'); } }, 'Go to the main menu'));

  function viewHead(title) {
    return h('div.view-head', null,
      h('button.icon-btn', { 'aria-label': 'Back', onclick: () => { stopWaiting(); show('home'); } }, icon(UI.back)), h('h2', null, title));
  }

  const views = { home, join: joinForm, practice, invite };
  const slot = h('div.menu-slot');
  const statusLine = h('p.menu-status', { role: 'status' });
  const el = h('main.screen.menu', { 'aria-label': 'Main menu' },
    wordmark(),
    h('div.menu-stack', null, nameTag, slot,
      h('div.menu-foot', null,
        h('button.btn.quiet', { onclick: openOptions }, icon(UI.sliders), 'Options'),
        h('button.btn.quiet', { onclick: openHelp }, icon(UI.help), 'How to play')),
      !practiceOnly && statusLine));

  function show(next) {
    const moved = view !== next;
    view = next;
    slot.replaceChildren(views[next]);
    if (!moved || !el.isConnected) return;
    if (next === 'join') codeInput.focus();
    else if (next === 'home') home.querySelector('button').focus({ focusVisible: false });
    else views[next].querySelector('[aria-checked="true"], .btn')?.focus({ focusVisible: false });
  }

  // ---- waiting for the server ----
  function wait(kind) {
    busy = kind;
    clearTimeout(busyTimer);
    busyTimer = setTimeout(() => {
      stopWaiting();
      toast("The server isn't answering. Try again in a moment.", 'error');
    }, BUSY_MS);
    drawBusy();
  }
  function stopWaiting() {
    busy = null;
    clearTimeout(busyTimer);
    drawBusy();
  }
  function drawBusy() {
    createSlab.setAttribute('aria-busy', busy === 'create');
    setText(createSlab.querySelector('.slab-title'), busy === 'create' ? 'Creating a room…' : 'Create a room');
    setText(joinGo, busy === 'join' ? 'Joining…' : 'Join room');
    setText(inviteGo, busy === 'join' ? 'Joining…' : 'Join');
  }

  function setStatus(next) {
    status = next;
    const text = { connecting: 'Connecting…', offline: "Can't reach the server right now. You can still practice." }[status] ?? '';
    setText(statusLine, text);
    statusLine.dataset.status = status;
    if (status === 'offline' && busy) {
      stopWaiting();
      toast("Can't reach the server. We'll keep trying.", 'error');
    }
  }

  setCode('');
  drawAvatar();
  show('home');

  return {
    el,
    setStatus,
    stopWaiting,
    home: () => { stopWaiting(); show('home'); },
    /** Esc steps back to the first view. */
    back: () => { if (view === 'home' || view === 'invite') return false; stopWaiting(); show('home'); return true; },
    setJoinCode(code) {
      invited = String(code ?? '').toUpperCase().slice(0, 4);
      if (practiceOnly || invited.length < 4) return;
      setText(inviteCode, invited);
      setCode(invited);
      show('invite');
    },
    refresh: () => { nameInput.value = options.name; drawAvatar(); },
  };
}

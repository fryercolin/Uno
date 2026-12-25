import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource-variable/figtree';
import './styles.css';
import { AVATARS, THEME_IDS } from '@shared/cards.js';
import { connectOnline, connectPractice, forgetSession } from './net.js';
import { createScene } from './scene/index.js';
import { createUI } from './ui/index.js';
import { createAudio } from './audio/index.js';

// The demo build has no server behind it, so only practice is offered.
const PRACTICE_ONLY = import.meta.env.VITE_PRACTICE_ONLY === '1';
const OPTIONS_KEY = 'tumbledeck.options';

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function loadOptions() {
  const phone = matchMedia('(pointer: coarse)').matches;
  const defaults = {
    theme: 'island',
    quality: phone ? 'medium' : 'high',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    music: 0.4,
    sfx: 0.7,
    name: '',
    avatar: pick(AVATARS),
  };
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY)) ?? {};
    const merged = { ...defaults, ...saved };
    if (!THEME_IDS.includes(merged.theme)) merged.theme = defaults.theme;
    if (!AVATARS.includes(merged.avatar)) merged.avatar = defaults.avatar;
    return merged;
  } catch {
    return defaults;
  }
}

const options = loadOptions();
document.documentElement.dataset.theme = options.theme;

let net = null;
let room = null;
let view = null;
let youId = null;
let mode = null; // 'online' | 'practice'

const profile = () => ({ name: options.name || 'Player', avatar: options.avatar });
const send = (message) => net?.send(message);

const audio = createAudio({ music: options.music, sfx: options.sfx });
audio.setTheme(options.theme);
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => audio.unlock(), { capture: true });

const ui = createUI({
  root: document.getElementById('ui'),
  options,
  practiceOnly: PRACTICE_ONLY,
  on: {
    options: applyOptions,
    create: () => { goOnline(); send({ t: 'create' }); },
    join: (code) => { goOnline(); send({ t: 'join', code }); },
    practice: startPractice,
    leave,
    settings: (patch) => send({ t: 'settings', ...patch }),
    addBot: (level) => send({ t: 'addBot', level }),
    removeSeat: (playerId) => send({ t: 'removeSeat', playerId }),
    start: () => send({ t: 'start' }),
    action: (action) => send({ t: 'action', action }),
    emote: (id) => send({ t: 'emote', id }),
    focusCard: (id) => scene.setFocusCard(id),
    targeting: (ids) => scene.setTargeting(ids),
    sound: (name) => audio.play(name),
  },
});

const scene = openScene({
  canvas: document.getElementById('scene'),
  themeId: options.theme,
  quality: options.quality,
  reducedMotion: options.reducedMotion,
  onCard: (id) => ui.tryPlay(id),
  onDeck: () => ui.tryDraw(),
  onSeat: (id) => ui.pickSeat(id),
});
scene.setMode('menu');
scene.onLayout((map) => ui.setLayout(map));
scene.onCue((name) => audio.play(name));

/** Without WebGL there is no table to play on, so say so instead of leaving a menu that leads nowhere. */
function openScene(settings) {
  try {
    return createScene(settings);
  } catch (error) {
    const notice = document.createElement('p');
    notice.className = 'no-webgl';
    notice.setAttribute('role', 'alert');
    notice.textContent = "Tumbledeck can't draw its 3D table here. Turn on hardware acceleration in your browser settings, or try another browser or device.";
    document.getElementById('ui').replaceChildren(notice);
    throw error;
  }
}

function applyOptions(patch) {
  Object.assign(options, patch);
  try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(options)); } catch { /* not saved, still applied */ }
  if ('theme' in patch) {
    document.documentElement.dataset.theme = options.theme;
    scene.setTheme(options.theme);
    audio.setTheme(options.theme);
  }
  if ('quality' in patch) scene.setQuality(options.quality);
  if ('reducedMotion' in patch) scene.setReducedMotion(options.reducedMotion);
  if ('music' in patch || 'sfx' in patch) audio.setVolumes({ music: options.music, sfx: options.sfx });
  if ('name' in patch || 'avatar' in patch) send({ t: 'hello', ...profile() });
}

const handlers = (which) => ({
  profile,
  onMessage: (message) => { if (mode === which) receive(message); },
  onStatus: (status) => { if (mode === which) ui.setStatus(status); },
});

function goOnline() {
  if (PRACTICE_ONLY || mode === 'online') return;
  net?.close();
  mode = 'online';
  net = connectOnline(handlers('online'));
}

/** Reconnects as a new player. The old seat, if any, is played by a bot until the server drops it. */
function startOver() {
  forgetSession();
  net.close();
  mode = null;
  goOnline();
}

function leave() {
  if (net?.ready) return send({ t: 'leave' });
  // Offline the server can't hear us, so walk away from the seat instead of waiting to reconnect.
  backToMenu();
  startOver();
}

function startPractice(botCount, level) {
  net?.close();
  mode = 'practice';
  net = connectPractice(handlers('practice'));
  send({ t: 'create' });
  for (let i = 0; i < botCount; i++) send({ t: 'addBot', level });
}

function backToMenu() {
  room = null;
  view = null;
  scene.clear();
  scene.setSeats([], null);
  scene.setMode('menu');
  ui.setRoom(null, youId);
  ui.setView(null, {});
  setUrlRoom(null);
  if (mode === 'practice') {
    net.close();
    net = null;
    mode = null;
    if (!PRACTICE_ONLY) goOnline();
  }
}

function setUrlRoom(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  try { history.replaceState(null, '', url); } catch { /* sandboxed frames can refuse */ }
}

function receive(message) {
  switch (message.t) {
    case 'welcome':
      youId = message.playerId;
      // The server forgot this session (it restarted or the seat expired), so the old table is gone.
      if (!message.resumed && room) {
        backToMenu();
        ui.error({ code: 'no_room', message: 'That room has closed. Start a new one or join another.' });
      }
      break;
    case 'room':
      if (!room) scene.setMode('table');
      room = message.room;
      if (room.status === 'lobby' && view) {
        view = null;
        scene.clear();
        ui.setView(null, {});
      }
      scene.setSeats(room.seats, youId);
      ui.setRoom(room, youId);
      setUrlRoom(mode === 'online' ? room.code : null);
      break;
    case 'game':
      view = message.view;
      scene.sync(view, message.events);
      ui.setView(view, { turnEndsAt: message.turnEndsAt, clockOffset: message.serverNow - Date.now() });
      ui.events(message.events, view);
      playEventSounds(message.events);
      break;
    case 'emote':
      scene.emote(message.playerId, message.id);
      ui.emote(message.playerId, message.id);
      audio.play('emote');
      break;
    case 'left':
      backToMenu();
      if (message.reason === 'removed') ui.error({ code: 'removed', message: 'The host removed you from the room.' });
      // A live connection only hears 'closed' when another tab resumed the same seat (duplicating a tab copies its
      // session). Start over as a new player, or the two tabs would keep taking the seat from each other.
      if (message.reason === 'closed' && mode === 'online') {
        startOver();
        ui.error({ code: 'closed', message: 'Your seat is now open in another tab.' });
      }
      break;
    case 'error':
      ui.error(message);
      audio.play('error');
      break;
  }
}

/** Card movement sounds come from scene cues; these are the ones tied to rules rather than to motion. */
function playEventSounds(events) {
  for (const event of events) {
    if (['skip', 'flip', 'stack', 'call', 'catch'].includes(event.type)) audio.play(event.type);
    if (event.type === 'turn' && event.playerId === youId) audio.play('yourTurn');
    if (event.type === 'win') audio.play(event.playerId === youId ? 'win' : 'lose');
  }
}

const invite = new URL(location.href).searchParams.get('room');
if (invite && /^[a-z]{4}$/i.test(invite)) ui.setJoinCode(invite.toUpperCase());
goOnline();
if (PRACTICE_ONLY) ui.setStatus('offline');

if (import.meta.env.DEV) window.__td = { scene, ui, audio, get view() { return view; }, get room() { return room; }, get youId() { return youId; }, send };

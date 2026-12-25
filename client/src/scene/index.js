// The 3D table. Everything the rest of the client needs is the SceneApi returned by createScene().
import { AVATARS } from '@shared/cards.js';
import { buildAtlas } from './atlas.js';
import { Board } from './board.js';
import { CameraRig } from './cameraRig.js';
import { CardRenderer } from './cardRenderer.js';
import { Director } from './director.js';
import { Effects } from './effects.js';
import { Indicators } from './indicators.js';
import { TableLayout } from './layout.js';
import { MenuCards } from './menu.js';
import { Picker } from './picking.js';
import { Seats } from './seats.js';
import { Stage } from './stage.js';
import { NUMERAL_FONT } from './symbols.js';

const MAX_STEP = 0.1;
const FONT_PATIENCE_MS = 2500;
const MENU_GUESTS = AVATARS.slice(0, 5).map((avatar) => ({ id: `guest-${avatar}`, avatar }));

const numeralsReady = () => document.fonts.load(`48px ${NUMERAL_FONT}`, '0123456789+');

/**
 * @param {{ canvas: HTMLCanvasElement, themeId: string, quality: 'low'|'medium'|'high', reducedMotion: boolean,
 *   onCard?: (cardId: string) => void, onDeck?: () => void, onSeat?: (playerId: string) => void }} options
 */
export function createScene({ canvas, themeId, quality, reducedMotion, onCard, onDeck, onSeat }) {
  const layout = new TableLayout();
  const rig = new CameraRig(layout);
  const stage = new Stage({ canvas, camera: rig.camera, quality });
  const { scene } = stage;
  const cards = new CardRenderer(scene);
  const board = new Board(layout);
  const seats = new Seats(scene, layout);
  const effects = new Effects(scene);
  const indicators = new Indicators(scene, layout);
  const menu = new MenuCards();
  const director = new Director({ board, layout, indicators, effects, seats, rig, cue });

  const state = { mode: 'menu', reduced: false, room: [], youId: null, hoverId: null, focusId: null, targets: null };
  const cueListeners = new Set();
  const layoutListeners = new Set();
  let anchors = new Map();
  let time = 0;
  let lastFrame = 0;
  let frameRequest = 0;
  let frames = 0;
  let disposed = false;
  let contextLost = false;
  let frozen = false; // tests stop the clock to look at one moment

  const picker = new Picker({
    canvas, camera: rig.camera, board, seats, layout,
    on: {
      hover(id) {
        if (id === state.hoverId) return;
        state.hoverId = id;
        applyHighlight();
      },
      interactive: (target) => target.type !== 'seat' || !state.targets || state.targets.includes(target.id),
      tap(target) {
        if (target.type === 'card') onCard?.(target.id);
        else if (target.type === 'deck') onDeck?.();
        else onSeat?.(target.id);
      },
    },
  });

  function cue(name) {
    for (const listener of cueListeners) listener(name);
  }

  function applyHighlight() {
    const id = state.hoverId ?? state.focusId;
    if (board.hoverId === id) return;
    board.hoverId = id;
    if (board.hand.length) board.arrangeHand();
  }

  // ---------------------------------------------------------------- look: theme, quality, card art

  let atlas = null;
  let lookVersion = 0;
  let fontFallback = false;
  let shownTheme = null;

  async function drawAtlas(skinId, cancelled) {
    const late = new Promise((resolve) => setTimeout(resolve, FONT_PATIENCE_MS, 'late'));
    fontFallback = (await Promise.race([numeralsReady().catch(() => {}), late])) === 'late';
    if (cancelled()) return null;
    const { capabilities } = stage.renderer;
    return buildAtlas({
      skinId, quality: stage.quality, cancelled,
      maxSize: capabilities.maxTextureSize, anisotropy: Math.min(8, capabilities.getMaxAnisotropy()),
    });
  }

  function useAtlas(next) {
    cards.setAtlas(next);
    board.playableColor.set(next.skin.playable);
    if (board.hand.length) board.arrangeHand();
    atlas?.dispose();
    atlas = next;
  }

  /** Prepares the new look off screen, then swaps everything in one frame behind a cross-fade. */
  async function changeLook(nextTheme, nextQuality) {
    const version = ++lookVersion;
    const cancelled = () => disposed || version !== lookVersion;
    state.themeId = nextTheme;
    if (nextQuality !== stage.quality) stage.setQuality(nextQuality);
    const nextAtlas = await drawAtlas(nextTheme, cancelled);
    if (!nextAtlas) return;
    const theme = stage.buildTheme(nextTheme);
    await stage.warm(theme);
    if (cancelled()) {
      nextAtlas.dispose();
      theme.dispose();
      return;
    }
    stage.renderer.initTexture(nextAtlas.map);
    stage.renderer.initTexture(nextAtlas.fxMap);
    if (!contextLost) stage.holdFrame();
    stage.useTheme(theme);
    useAtlas(nextAtlas);
    applyPalette(theme, nextTheme);
  }

  function applyPalette(theme, id) {
    shownTheme = id;
    cards.setTheme(theme);
    const white = 0.9 * Math.min(1, theme.bloom?.threshold ?? 1);
    effects.setTheme(id, white);
    indicators.setTheme(theme.palette, white);
  }

  async function firstLook() {
    const version = ++lookVersion;
    const cancelled = () => disposed || version !== lookVersion;
    state.themeId = themeId;
    const theme = stage.buildTheme(themeId);
    stage.useTheme(theme);
    applyPalette(theme, themeId);
    const first = await drawAtlas(themeId, cancelled);
    if (first) useAtlas(first);
    if (!fontFallback) return;
    // The numerals' font turned up late: draw the cards again with it.
    numeralsReady().then((loaded) => {
      if (loaded.length && !disposed) changeLook(state.themeId, stage.quality);
    }, () => {});
  }

  // ---------------------------------------------------------------- frame loop

  function resize() {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    if (width === stage.width && height === stage.height) return;
    stage.resize(width, height);
    layout.resize(width, height);
    if (!board.empty) {
      board.arrange();
      for (const card of board.bodies()) if (!card.flight) card.snap();
      board.deck.snap();
      board.buried.snap();
    }
  }

  function step(dt) {
    time += dt;
    const options = { reduced: state.reduced, camera: rig.camera, handTop: board.handTop };
    const cardStep = director.update(dt);
    board.update(cardStep);
    rig.update(dt, time, options);
    menu.update(dt, time, options);
    seats.update(dt, time, options);
    indicators.update(dt, time, options);
    effects.update(dt);
    stage.theme?.update(state.reduced ? dt * 0.35 : dt, time);

    cards.lockHand(layout.camera, rig.camera);
    cards.begin(state.reduced ? 0 : time);
    if (state.mode === 'table') board.draw(cards);
    menu.draw(cards);
    cards.end();
    picker.enabled = state.mode === 'table' && !rig.travelling;
    if (frames++ % 4 === 0) picker.refresh();
    reportLayout();
  }

  function tick(now) {
    frameRequest = requestAnimationFrame(tick);
    const dt = Math.min(MAX_STEP, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    if (contextLost) return;
    if (!frozen) step(dt);
    stage.render(frozen ? 0 : dt);
  }

  function reportLayout() {
    const next = new Map();
    if (state.mode === 'table') {
      for (const id of seats.seats.keys()) {
        const point = seats.headOf(id);
        point.y += 0.12;
        const { x, y, inFront } = layout.toScreen(point, rig.camera);
        next.set(id, { x, y, visible: inFront && !rig.travelling && x > -40 && y > -40 && x < layout.width + 40 && y < layout.height + 40 });
      }
      if (state.youId) next.set(state.youId, { x: layout.width / 2, y: layout.height, visible: false });
    }
    let changed = next.size !== anchors.size;
    for (const [id, at] of next) {
      const last = anchors.get(id);
      changed ||= !last || last.visible !== at.visible || Math.abs(last.x - at.x) > 0.3 || Math.abs(last.y - at.y) > 0.3;
    }
    if (!changed) return;
    anchors = next;
    for (const listener of layoutListeners) listener(next);
  }

  function start() {
    if (frameRequest || disposed || document.hidden) return;
    lastFrame = performance.now();
    frameRequest = requestAnimationFrame(tick);
  }

  function stop() {
    cancelAnimationFrame(frameRequest);
    frameRequest = 0;
  }

  const listeners = [
    [window, 'resize', resize],
    [document, 'visibilitychange', () => {
      if (document.hidden) return stop();
      // Nobody watched what happened meanwhile, so show where things stand now.
      director.snapToLatest();
      start();
    }],
    [canvas, 'webglcontextlost', (event) => {
      event.preventDefault();
      contextLost = true;
      stage.suspend();
      atlas?.dispose();
    }],
    [canvas, 'webglcontextrestored', () => {
      contextLost = false;
      stage.restore();
    }],
  ];
  for (const [target, type, listener] of listeners) target.addEventListener(type, listener);
  const sizeWatcher = new ResizeObserver(resize);
  sizeWatcher.observe(canvas);

  function seatEveryone() {
    const atTable = state.mode === 'table';
    const list = atTable ? state.room : MENU_GUESTS;
    layout.setSeats(list.map((seat) => seat.id), atTable ? state.youId : null, !atTable);
    seats.set(list.filter((seat) => !atTable || seat.id !== state.youId));
    for (const id of board.fans.keys()) if (!layout.seatOf(id)) board.fans.delete(id);
    if (!board.empty) board.arrange();
  }

  function setReducedMotion(on) {
    state.reduced = director.reduced = effects.reduced = Boolean(on);
  }

  setReducedMotion(reducedMotion);
  resize();
  seatEveryone();
  menu.shown = true;
  firstLook();
  start();

  return {
    setTheme(id) { if (id !== state.themeId) changeLook(id, stage.quality); },
    setQuality(next) { if (next !== stage.quality) changeLook(state.themeId, next); },
    setReducedMotion,

    setMode(mode) {
      if (mode === state.mode) return;
      state.mode = mode;
      menu.shown = mode === 'menu';
      rig.setMode(mode, state.reduced);
      if (mode === 'menu') indicators.reset();
      seatEveryone();
    },

    setSeats(list, youId) {
      state.room = list.map(({ id, avatar }) => ({ id, avatar }));
      state.youId = youId;
      seatEveryone();
    },

    sync(view, events = []) {
      const resuming = board.empty && !events.some((event) => event.type === 'start');
      director.sync(view, resuming ? [] : events);
      if (resuming || document.hidden) director.snapToLatest();
    },

    setTargeting(ids) {
      state.targets = ids;
      seats.setTargets(ids);
    },

    setFocusCard(id) {
      state.focusId = id;
      applyHighlight();
    },

    emote(playerId, id) { seats.react(playerId, id); },
    onLayout(callback) {
      layoutListeners.add(callback);
      if (anchors.size) callback(anchors);
      return () => layoutListeners.delete(callback);
    },
    onCue(callback) {
      cueListeners.add(callback);
      return () => cueListeners.delete(callback);
    },

    clear() {
      director.stop();
      board.reset();
      indicators.reset();
      effects.clear();
      seats.setActive(null);
      seats.setTargets(state.targets = null);
      state.hoverId = state.focusId = null;
    },

    dispose() {
      disposed = true;
      stop();
      for (const [target, type, listener] of listeners) target.removeEventListener(type, listener);
      sizeWatcher.disconnect();
      picker.dispose();
      seats.dispose();
      indicators.dispose();
      effects.dispose();
      cards.dispose();
      atlas?.dispose();
      stage.dispose();
    },

    /** Test hooks: what is on screen right now, and manual stepping. */
    debug: {
      get idle() { return !director.busy && board.settled; },
      get ready() { return cards.ready; },
      get themeId() { return shownTheme; },
      snapshot: () => ({
        ...board.snapshot(), suit: indicators.suit, direction: indicators.direction, turnId: indicators.turnId, pending: indicators.amount,
      }),
      step(seconds) {
        for (let left = seconds; left > 1e-6; left -= 1 / 60) step(Math.min(left, 1 / 60));
      },
      freeze(on) { frozen = on; },
      board, layout, stage, rig, picker, director,
    },
  };
}

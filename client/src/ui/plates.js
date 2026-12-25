// Name plates that follow the 3D avatars. Positions arrive every frame, so sizes are cached and only transforms change.
import { h, icon, setText } from './dom.js';
import { EMOTE_ART, UI } from './icons.js';

const GAP = 6;
const PASSES = 6;

export function createPlates({ state, onCatch, onPick, getObstacles }) {
  const el = h('div.plates');
  /** @type {Map<string, any>} */
  const plates = new Map();
  let anchors = new Map();
  let bounds = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  let obstacles = [];

  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const plate = plates.get(target.dataset.id);
      if (plate) { plate.w = target.offsetWidth; plate.h = target.offsetHeight; }
    }
    place();
  });

  function make(id) {
    const name = h('span.plate-name');
    const marks = h('span.plate-marks');
    const count = h('span.plate-count-n');
    const countBox = h('span.plate-count', null, icon(UI.card), count);
    const badge = h('span.plate-badge', { hidden: true }, 'Last card');
    const catchBtn = h('button.btn.catch', { hidden: true, onclick: () => onCatch(id) }, 'Catch!');
    const pick = h('button.plate-pick', { hidden: true, onclick: () => onPick(id) });
    const bubble = h('span.emote-bubble', { hidden: true });
    const tag = h('div.plate-tag', null, countBox, h('span.plate-main', null, name, badge), marks, pick);
    const root = h('div.plate', { 'data-id': id }, catchBtn, tag, bubble);
    const plate = { id, root, name, marks, count, countBox, badge, catchBtn, pick, bubble, w: 110, h: 40, x: null, y: null };
    plates.set(id, plate);
    el.append(root);
    sizes.observe(root);
    return plate;
  }

  function update() {
    const { room, view, youId, targeting } = state;
    const others = room ? room.seats.filter((s) => s.id !== youId) : [];
    for (const [id, plate] of plates) {
      if (others.some((s) => s.id === id)) continue;
      sizes.unobserve(plate.root);
      plate.root.remove();
      plates.delete(id);
    }
    for (const seat of others) {
      const plate = plates.get(seat.id) ?? make(seat.id);
      const info = view?.players.find((p) => p.id === seat.id);
      const turn = Boolean(view && view.phase !== 'over' && view.currentId === seat.id);
      const away = !seat.isBot && !seat.connected;
      const catchable = Boolean(view?.legal.catchable.includes(seat.id));
      const lastCard = Boolean(info && info.count === 1 && !catchable);
      setText(plate.name, seat.name);
      plate.countBox.hidden = !info;
      if (info) setText(plate.count, String(info.count));
      plate.root.classList.toggle('turn', turn);
      plate.root.classList.toggle('away', away);
      plate.root.classList.toggle('catchable', catchable);
      plate.badge.hidden = !lastCard;
      plate.catchBtn.hidden = !catchable;
      plate.catchBtn.setAttribute('aria-label', `Catch ${seat.name}`);
      plate.pick.hidden = !targeting?.includes(seat.id);
      plate.pick.setAttribute('aria-label', `Swap hands with ${seat.name}`);
      plate.root.classList.toggle('pickable', !plate.pick.hidden);
      const mark = away ? 'away' : seat.isBot ? 'bot' : '';
      if (plate.marks.dataset.mark !== mark) {
        plate.marks.dataset.mark = mark;
        plate.marks.replaceChildren(...(mark ? [icon(mark === 'away' ? UI.unplugged : UI.bot), h('span.sr-only', null, mark === 'away' ? 'Disconnected, a bot is playing' : 'Bot')] : []));
      }
    }
    place();
  }

  /** Reads the DOM once per resize or HUD change, never per frame. */
  function measure() {
    const box = el.getBoundingClientRect();
    bounds = { left: 6, top: 6, right: box.width - 6, bottom: box.height - 6 };
    obstacles = getObstacles().filter((n) => n && n.offsetParent && !n.hidden).map((n) => {
      const r = n.getBoundingClientRect();
      return { left: r.left - box.left - GAP, top: r.top - box.top - GAP, right: r.right - box.left + GAP, bottom: r.bottom - box.top + GAP };
    }).filter((r) => r.right - r.left > GAP * 2);
    place();
  }

  function place() {
    const active = [];
    for (const plate of plates.values()) {
      const at = anchors.get(plate.id);
      plate.root.classList.toggle('placed', Boolean(at));
      if (!at) continue;
      plate.cx = at.x;
      plate.cy = at.y - plate.h / 2 - 4;
      active.push(plate);
    }
    active.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    for (let pass = 0; pass < PASSES; pass++) {
      for (let i = 0; i < active.length; i++) for (let j = i + 1; j < active.length; j++) separate(active[i], active[j]);
      for (const plate of active) {
        for (const box of obstacles) avoid(plate, box);
        plate.cx = Math.min(bounds.right - plate.w / 2, Math.max(bounds.left + plate.w / 2, plate.cx));
        plate.cy = Math.min(bounds.bottom - plate.h / 2, Math.max(bounds.top + plate.h / 2, plate.cy));
      }
    }
    for (const plate of active) {
      const x = Math.round(plate.cx - plate.w / 2);
      const y = Math.round(plate.cy - plate.h / 2);
      if (x === plate.x && y === plate.y) continue;
      plate.x = x;
      plate.y = y;
      plate.root.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
  }

  function separate(a, b) {
    const dx = (a.w + b.w) / 2 + GAP - Math.abs(a.cx - b.cx);
    const dy = (a.h + b.h) / 2 + GAP - Math.abs(a.cy - b.cy);
    if (dx <= 0 || dy <= 0) return;
    if (dx < dy) {
      const push = (dx / 2) * (a.cx <= b.cx ? 1 : -1);
      a.cx -= push;
      b.cx += push;
    } else {
      const push = (dy / 2) * (a.cy <= b.cy ? 1 : -1);
      a.cy -= push;
      b.cy += push;
    }
  }

  function avoid(plate, box) {
    const left = plate.cx + plate.w / 2 - box.left;
    const right = box.right - (plate.cx - plate.w / 2);
    const top = plate.cy + plate.h / 2 - box.top;
    const bottom = box.bottom - (plate.cy - plate.h / 2);
    if (left <= 0 || right <= 0 || top <= 0 || bottom <= 0) return;
    // Only escape towards the inside of the screen, or clamping would push it straight back.
    const ways = [
      box.left - plate.w > bounds.left && { by: left, go: () => { plate.cx -= left; } },
      box.right + plate.w < bounds.right && { by: right, go: () => { plate.cx += right; } },
      box.top - plate.h > bounds.top && { by: top, go: () => { plate.cy -= top; } },
      box.bottom + plate.h < bounds.bottom && { by: bottom, go: () => { plate.cy += bottom; } },
    ].filter(Boolean).sort((a, b) => a.by - b.by);
    ways[0]?.go();
  }

  return {
    el,
    update,
    measure,
    setLayout(map) {
      anchors = map;
      place();
    },
    emote(id, emoteId) {
      const plate = plates.get(id);
      if (plate) showBubble(plate.bubble, emoteId);
    },
  };
}

const timers = new WeakMap();
export function showBubble(bubble, emoteId) {
  const art = EMOTE_ART[emoteId];
  if (!art) return;
  bubble.replaceChildren(icon(art.art, 'emote-art'));
  bubble.hidden = false;
  bubble.classList.remove('pop');
  void bubble.offsetWidth; // restart the animation when the same person reacts twice
  bubble.classList.add('pop');
  clearTimeout(timers.get(bubble));
  timers.set(bubble, setTimeout(() => { bubble.hidden = true; }, 2400));
}

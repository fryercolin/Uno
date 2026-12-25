// Options, how to play, and the end-of-round panel.
import { RULES, THEME_IDS } from '@shared/cards.js';
import { h, icon, segmented, setText } from './dom.js';
import { UI } from './icons.js';
import { avatarTile, miniCard, suitMark } from './widgets.js';

const art = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 104" preserveAspectRatio="xMidYMid slice">${body}</svg>`;
const cards = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-15" y="-3" width="9" height="6" rx="1.4" fill="#ff6238" transform="rotate(-14)"/><rect x="-4.5" y="-3.5" width="9" height="6" rx="1.4" fill="#fff8ea"/><rect x="6" y="-3" width="9" height="6" rx="1.4" fill="#10b3b0" transform="rotate(12)"/></g>`;

const THEMES = {
  island: {
    name: 'Sky island', blurb: 'Bright morning, soft clouds',
    art: art(`<rect width="160" height="104" fill="#8fd3f2"/><path d="M0 62h160v42H0Z" fill="#b9e6f7"/><circle cx="126" cy="24" r="13" fill="#fff0b0"/>
      <path d="M8 34c0-6 7-8 11-5 3-7 14-6 15 1 6-1 9 7 3 9H12c-3 0-4-2-4-5ZM112 52c0-5 6-6 9-4 3-5 11-5 12 1 5 0 7 6 2 8h-19c-3 0-4-2-4-5Z" fill="#fff"/>
      <path d="M24 66c0-6 25-11 56-11s56 5 56 11c0 4-9 8-22 10-5 9-14 11-17 19-3 5-9 5-12 0-4-7-9-5-14-9-6-4-7-8-13-10-20-2-34-6-34-10Z" fill="#a9744a"/>
      <path d="M52 77c8 1 18 2 28 2 13 0 25-1 34-3-5 9-14 11-17 19-3 5-9 5-12 0-4-7-9-5-14-9-6-4-13-6-19-9Z" fill="#85552f"/>
      <ellipse cx="80" cy="64" rx="56" ry="10" fill="#7cc257"/><ellipse cx="80" cy="61.5" rx="50" ry="7.5" fill="#95d56c"/>
      <path d="M118 62c1-9 0-16-3-22" stroke="#8a5b37" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M115 40c-9-6-17-3-20 3 7-2 13-2 20-3Zm0 0c2-10 11-13 18-9-5 3-11 5-18 9Zm0 0c9-2 16 3 17 10-6-4-10-7-17-10Zm0 0c-7 2-11 8-9 14 3-6 6-9 9-14Z" fill="#3e9b55"/>
      <path d="M70 60h14l2 7H68Z" fill="#a8703d"/><ellipse cx="77" cy="58" rx="28" ry="7.5" fill="#b57f49"/><ellipse cx="77" cy="55.5" rx="28" ry="7.5" fill="#e2b47c"/>${cards(77, 55, 1)}`),
  },
  lounge: {
    name: 'Night lounge', blurb: 'Lamplight and rain on the glass',
    art: art(`<rect width="160" height="104" fill="#3a2124"/><path d="M0 78h160v26H0Z" fill="#5d3826"/><path d="M0 78h160v3H0Z" fill="#2a1518"/>
      <rect x="14" y="12" width="58" height="46" rx="4" fill="#1a1014"/><rect x="18" y="16" width="50" height="38" rx="2" fill="#24405a"/>
      <path d="M18 44h7V34h8v10h5V30h9v14h6v-7h7v7h8v10H18Z" fill="#152839"/><path d="M28 37h2M41 34h2M41 39h2M56 41h2M22 47h2" stroke="#ffcf7a" stroke-width="2.2"/>
      <path d="m26 20-3 8M37 19l-4 11M49 21l-3 8M60 19l-4 11" stroke="#86b4cf" stroke-width="1.4" stroke-linecap="round"/><path d="M43 16v38" stroke="#1a1014" stroke-width="3"/>
      <path d="M128 34 104 88h56V60Z" fill="#ffb35c" opacity=".28"/><path d="M129 38v46" stroke="#1a1014" stroke-width="3"/><path d="M118 20h22l7 18h-36Z" fill="#ffc470"/><path d="M111 38h36l-1.5-4h-33Z" fill="#f09a3e"/><path d="M121 84h16" stroke="#1a1014" stroke-width="4" stroke-linecap="round"/>
      <path d="M72 82h16l3 14H69Z" fill="#33151f"/><ellipse cx="80" cy="80" rx="37" ry="9.5" fill="#4d1c2d"/><ellipse cx="80" cy="76.5" rx="37" ry="9.5" fill="#8c3750"/><ellipse cx="80" cy="76.5" rx="31" ry="7" fill="#a34a60"/>${cards(80, 76, 1.2)}`),
  },
  station: {
    name: 'Space station', blurb: 'Open deck above a ringed giant',
    art: art(`<rect width="160" height="104" fill="#111a3d"/><g fill="#dfe9ff"><circle cx="16" cy="16" r="1.2"/><circle cx="36" cy="34" r=".9"/><circle cx="58" cy="12" r="1.3"/><circle cx="150" cy="52" r="1.2"/><circle cx="144" cy="12" r=".9"/><circle cx="22" cy="54" r="1.2"/><circle cx="74" cy="30" r=".9"/></g>
      <circle cx="112" cy="36" r="24" fill="#e39a63"/><path d="M89 30c14 4 32 3 45-3l1.6 4c-14 7-33 8-47.3 4ZM89 43c14 4 32 3 46-3l-1.5 5c-13 5-29 6-42 3Z" fill="#c67446"/><path d="M112 12a24 24 0 0 1 0 48c10-5 15-14 15-24s-5-19-15-24Z" fill="#8a4334" opacity=".45"/>
      <path d="M86 45c-8 6-11 10-9 12 4 5 27-2 49-15 20-12 29-22 25-26-2-2-8-1-16 2 6-1 9-1 10 0 2 3-8 11-23 20-17 10-34 16-37 13-1-1 0-3 1-6Z" fill="#f6d9a8"/>
      <path d="M0 88h160v16H0Z" fill="#232f5c"/><path d="M0 88h160v3H0Z" fill="#54c9ea"/><path d="M12 91v13M44 91v13M116 91v13M148 91v13" stroke="#17204a" stroke-width="2"/>
      <path d="M66 82h12l3 11H63Z" fill="#2f3e73"/><ellipse cx="72" cy="80" rx="37" ry="9.5" fill="#1a2450"/><ellipse cx="72" cy="77" rx="37" ry="9.5" fill="#61d6f3"/><ellipse cx="72" cy="76.5" rx="34" ry="8" fill="#38477f"/>${cards(72, 76, 1.2)}`),
  },
};

export function createOptionsBody({ options, on }) {
  const tiles = THEME_IDS.map((id) => h('button.world', {
    role: 'radio', onclick: () => { pick(id); on.options({ theme: id }); },
  }, h('span.world-art', null, icon(THEMES[id].art, 'world-svg')), h('span.world-name', null, THEMES[id].name),
  h('span.world-blurb', null, THEMES[id].blurb), h('span.world-check', null, icon(UI.check))));
  const pick = (id) => tiles.forEach((tile, i) => {
    tile.setAttribute('aria-checked', THEME_IDS[i] === id);
    tile.tabIndex = THEME_IDS[i] === id ? 0 : -1;
  });
  const worlds = h('div.worlds', { role: 'radiogroup', 'aria-label': 'Theme' }, tiles);
  worlds.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const at = tiles.indexOf(document.activeElement);
    if (!step || at < 0) return;
    event.preventDefault();
    const next = tiles[(at + step + tiles.length) % tiles.length];
    next.focus();
    next.click();
  });

  const quality = segmented({
    label: 'Graphics', value: options.quality, onPick: (q) => on.options({ quality: q }),
    choices: [{ id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }],
  });
  const motion = h('button.rule.plain', {
    role: 'switch', onclick: () => on.options({ reducedMotion: !options.reducedMotion }),
  }, h('span.rule-text', null, h('span.rule-name', null, 'Reduced motion'), h('span.rule-blurb', null, 'Calmer camera and shorter animations.')),
  h('span.switch', { 'aria-hidden': 'true' }));

  const slider = (key, label, art) => {
    const input = h('input.slider', { type: 'range', min: 0, max: 100, step: 5, id: `opt-${key}` });
    const show = () => {
      input.style.setProperty('--fill', `${input.value}%`);
      setText(out, input.value === '0' ? 'Off' : `${input.value}%`);
    };
    const out = h('span.slider-value', { 'aria-hidden': 'true' });
    input.addEventListener('input', () => { show(); on.options({ [key]: Number(input.value) / 100 }); });
    // A sample at the new level, only once the thumb is let go.
    if (key === 'sfx') input.addEventListener('change', () => on.sound('play'));
    return {
      el: h('div.slider-row', null, icon(art), h('label', { for: `opt-${key}` }, label), input, out),
      set: (v) => { input.value = Math.round(v * 100); show(); },
    };
  };
  const music = slider('music', 'Music', UI.music);
  const sfx = slider('sfx', 'Effects', UI.sound);

  const update = () => {
    pick(options.theme);
    quality.set(options.quality);
    motion.setAttribute('aria-checked', options.reducedMotion);
    music.set(options.music);
    sfx.set(options.sfx);
  };
  update();
  return {
    el: h('div.options', null, h('h3', null, 'Theme'), worlds, h('h3', null, 'Sound'), music.el, sfx.el,
      h('h3', null, 'Display'), h('div.field', null, h('span.field-label', null, 'Graphics'), quality.el), motion),
    update,
    focus: () => tiles.find((t) => t.tabIndex === 0),
  };
}

export function createHelpBody() {
  const row = (card, name, text) => h('li.help-card', null, miniCard(card), h('span', null, h('strong', null, name), h('span', null, text)));
  const key = (keys, text) => h('li', null, h('span.keys', null, keys.map((k) => h('kbd', null, k))), h('span', null, text));
  return h('div.help', null,
    h('p.lead', null, 'Be the first to empty your hand.'),
    h('ol.steps', null,
      h('li', null, 'On your turn, play a card that matches the pile by suit, number or symbol.'),
      h('li', null, "No match? Draw a card. If it fits, you can play it or pass."),
      h('li', null, 'Press “Last card!” before you play down to one card. If you forget and someone catches you, you draw 2.')),
    h('h3', null, 'Suits'),
    h('ul.suit-row', null, [['ember', 'Ember'], ['tide', 'Tide'], ['dusk', 'Dusk'], ['volt', 'Volt']].map(([id, name]) => h('li', null, suitMark(id), name))),
    h('h3', null, 'Special cards'),
    h('ul.help-cards', null,
      row({ suit: 'dusk', kind: 'skip' }, 'Skip', 'The next player loses a turn.'),
      row({ suit: 'tide', kind: 'flip' }, 'Flip', 'Play goes the other way. With two players, you go again.'),
      row({ suit: 'ember', kind: 'plus2' }, 'Plus Two', 'The next player draws 2 and loses a turn.'),
      row({ suit: null, kind: 'prism' }, 'Prism', 'Play it on anything, then choose the suit.'),
      row({ suit: null, kind: 'prism4' }, 'Prism Plus Four', 'Choose the suit. The next player draws 4 and loses a turn.')),
    h('h3', null, 'Points'),
    h('p', null, 'The winner scores what everyone else is holding: numbers at face value, Skip, Flip and Plus Two 20 each, Prisms 50 each.'),
    h('h3', null, 'Optional rules'),
    h('dl.rule-list', null, Object.values(RULES).map((r) => [h('dt', null, r.name), h('dd', null, r.blurb)])),
    h('div.help-keys', null, h('h3', null, 'Keyboard'),
      h('ul', null, key(['←', '→'], 'Move through your hand'), key(['Enter'], 'Play the card'), key(['D'], 'Draw'), key(['P'], 'Pass'),
        key(['L'], 'Call last card'), key(['C'], 'Catch a player'), key(['Esc'], 'Close or cancel'))));
}

export function createRoundOver({ state, on, openTable, leave }) {
  const badge = h('div.winner-avatar');
  const title = h('h2.winner-title', { tabindex: -1 });
  const points = h('p.winner-points');
  const board = h('ol.scores', { 'aria-label': 'Scores' });
  const next = h('button.btn.primary.big', { onclick: () => on.start() }, 'Next round');
  const table = h('button.btn', { onclick: openTable }, 'Rules and seats');
  const wait = h('p.hint');
  const el = h('section.round-over.panel', { 'aria-label': 'Round over', hidden: true },
    h('div.winner', null, badge, h('div', null, title, points)), board, wait,
    h('div.round-actions', null, next, table, h('button.btn.quiet', { onclick: leave }, 'Leave')));
  return {
    el,
    update() {
      const { room, view, youId } = state;
      if (!room || view?.phase !== 'over') return;
      const host = room.hostId === youId;
      badge.replaceChildren(avatarTile(state.seatOf(view.winnerId)?.avatar));
      setText(title, view.winnerId === youId ? 'You win the round!' : `${state.nameOf(view.winnerId)} wins the round`);
      setText(points, `${view.points} ${view.points === 1 ? 'point' : 'points'}`);
      board.replaceChildren(...[...room.seats].sort((a, b) => b.points - a.points || b.wins - a.wins).map((seat) =>
        h('li', { class: seat.id === view.winnerId ? 'won' : '' }, avatarTile(seat.avatar),
          h('span.seat-name', null, h('span.seat-label', null, seat.name), seat.id === youId && h('span.you-tag', null, 'You')),
          h('span.score-wins', null, `${seat.wins} ${seat.wins === 1 ? 'win' : 'wins'}`), h('span.score-points', null, String(seat.points)))));
      next.hidden = table.hidden = !host;
      next.disabled = room.status !== 'over' || room.seats.length < 2;
      wait.hidden = host;
      setText(wait, `Waiting for ${state.nameOf(room.hostId)} to start the next round.`);
    },
    focus: () => (next.hidden || next.disabled ? title : next).focus({ focusVisible: false, preventScroll: true }),
  };
}

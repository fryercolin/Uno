// Pieces shared by several screens.
import { AVATARS, KINDS, SUITS, SUIT_IDS, isPrism } from '@shared/cards.js';
import { h, icon } from './dom.js';
import { AVATAR_ART, SHAPE_PATHS, avatarIcon, suitIcon } from './icons.js';

/** Letters of "Tumble" fall onto a row of four squared-up cards that spell "deck". */
export function wordmark(tag = 'h1') {
  const tilt = [[-9, 0], [7, .05], [-5, -.02], [9, .06], [-7, .01], [6, .07]];
  return h(`${tag}.wordmark`, { 'aria-label': 'Tumbledeck' },
    h('span.wm-tumble', { 'aria-hidden': 'true' }, [...'Tumble'].map((ch, i) =>
      h('span', { style: `--r:${tilt[i][0]}deg;--y:${tilt[i][1]}em;--i:${i}` }, ch))),
    h('span.wm-deck', { 'aria-hidden': 'true' }, [...'deck'].map((ch, i) =>
      h('span', { 'data-suit': SUIT_IDS[i], style: `--i:${i + 6}` }, ch))));
}

export function avatarTile(id, tag = 'span.avatar') {
  const art = AVATAR_ART[id] ?? AVATAR_ART.fox;
  return h(tag, { style: `--tile:${art.tile}` }, icon(avatarIcon(id), 'avatar-art'));
}

export const suitMark = (suit, className = 'suit-mark') => {
  const el = icon(suitIcon(suit), className);
  el.dataset.suit = suit;
  return el;
};

const FLIP_ARROW = '<path d="M41.5 45.5A12 12 0 0 1 22.4 51.3" fill="none"/><path d="M15.9 43.2 27.9 49.1 18.2 56.4Z" stroke-width="3"/>';
const GLYPHS = {
  skip: '<path d="M16.4 47A12.6 15.6 0 0 1 39.8 39.5" fill="none"/><path d="M42.5 50.5 35.5 42 46.5 40.5Z" stroke-width="3"/><circle cx="29" cy="45" r="3" stroke-width="2"/><path d="M23.5 57a5.5 6 0 0 1 11 0Z" stroke-width="2"/>',
  flip: `${FLIP_ARROW}<g transform="rotate(180 30 42)">${FLIP_ARROW}</g><circle cx="30" cy="42" r="2" stroke-width="2"/>`,
};
const GEM = `<path d="M30 21 45.6 31.2V51L30 63 14.4 51V31.2Z" fill="#241a33" stroke="#241a33" stroke-width="7" stroke-linejoin="round"/>
  <path d="M30 41 14.4 31.2 30 21Z" fill="${SUITS.ember.color}"/><path d="M30 41V21L45.6 31.2V51Z" fill="${SUITS.tide.color}"/><path d="M30 41 45.6 51 30 63Z" fill="${SUITS.dusk.color}"/><path d="M30 41V63L14.4 51V31.2Z" fill="${SUITS.volt.color}"/>`;

/** Small flat picture of a card, for the rules and the turn hint. */
export function miniCard(card) {
  const suit = card.suit && SUITS[card.suit];
  const text = card.kind === 'num' ? String(card.value) : { plus2: '+2', prism4: '+4' }[card.kind];
  const symbol = GLYPHS[card.kind]
    ? [['#2a1a24', 10], ['#fff8ea', 4.5]].map(([ink, w]) => `<g fill="${ink}" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" class="${w > 5 ? 'mc-back' : ''}">${GLYPHS[card.kind]}</g>`).join('')
    : '';
  const face = suit
    ? `<rect x="4.5" y="4.5" width="51" height="75" rx="9" fill="${suit.color}"/><path transform="translate(4.8 16.8) scale(2.1)" d="${SHAPE_PATHS[suit.shape]}" fill="${suit.dark}" opacity=".5"/>`
    : `<rect x="4.5" y="4.5" width="51" height="75" rx="9" fill="#46395c"/>${GEM}`;
  const el = h('span.mini-card', null, icon(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 84"><rect width="60" height="84" rx="13" fill="#fff8ea"/>${face}${symbol}</svg>`, 'mini-card-art'));
  if (text) el.append(h('span.mini-card-text', null, text));
  return el;
}

/** "Tide or a 7": what the next card has to match. */
export function matchText(view) {
  const { top, suit } = view;
  const name = SUITS[suit].name;
  if (isPrism(top)) return name;
  if (top.kind === 'num') return `${name} or ${top.value === 8 ? 'an' : 'a'} ${top.value}`;
  return `${name} or a ${KINDS[top.kind].name}`;
}

export function avatarPicker({ value, onPick }) {
  const buttons = AVATARS.map((id) => {
    const button = avatarTile(id, 'button.avatar.avatar-choice');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-label', AVATAR_ART[id].name);
    button.addEventListener('click', () => { set(id); onPick(id); });
    return button;
  });
  const set = (id) => buttons.forEach((b, i) => {
    b.setAttribute('aria-checked', AVATARS[i] === id);
    b.tabIndex = AVATARS[i] === id ? 0 : -1;
  });
  const el = h('div.avatar-grid', { role: 'radiogroup', 'aria-label': 'Avatar' }, buttons);
  el.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 4, ArrowLeft: -1, ArrowUp: -4 }[event.key];
    const at = buttons.indexOf(document.activeElement);
    if (!step || at < 0) return;
    event.preventDefault();
    const next = buttons[(at + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  });
  set(value);
  return { el, set };
}

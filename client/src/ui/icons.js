// Every icon in the interface, drawn for Tumbledeck. Static markup only.
import { SUITS } from '@shared/cards.js';
import { OUTLINES, svgPath } from '../scene/outlines.js';

const svg = (box, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" ${extra}>${body}</svg>`;
const line = (body) => svg(24, body, 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"');

/** The card emblems, scaled to a 24 unit box. */
export const SHAPE_PATHS = Object.fromEntries(Object.keys(OUTLINES).map((name) => [name, svgPath(name, 12, 10)]));

export const suitIcon = (suit) => svg(24, `<path d="${SHAPE_PATHS[SUITS[suit].shape]}" fill="currentColor"/>`);

export const UI = {
  copy: line('<rect x="8.5" y="8.5" width="12" height="12" rx="3"/><path d="M15.5 5V4.5a1.8 1.8 0 0 0-1.8-1.8H5.3a2 2 0 0 0-2 2v8.2a2 2 0 0 0 2 2h.2"/>'),
  link: line('<path d="M10 14.2a4.2 4.2 0 0 0 6 0l3.3-3.3a4.2 4.2 0 0 0-6-6L12 6.2"/><path d="M14 9.8a4.2 4.2 0 0 0-6 0l-3.3 3.3a4.2 4.2 0 0 0 6 6L12 17.8"/>'),
  check: line('<path d="m4.5 12.8 5 5L19.5 7"/>'),
  close: line('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: line('<path d="M14.5 5.5 8 12l6.5 6.5"/>'),
  sliders: line('<path d="M4 7.5h8.5M18.5 7.5H20M4 16.5h1.5M11.5 16.5H20"/><circle cx="15.5" cy="7.5" r="2.8"/><circle cx="8.5" cy="16.5" r="2.8"/>'),
  help: line('<path d="M8 8.6C8.2 5.9 10 4.5 12.2 4.5c2.3 0 4 1.5 4 3.6 0 3-4.1 3.3-4.1 6.4"/><path d="M12.1 19.3v.1" stroke-width="3.6"/>'),
  log: line('<path d="M4.5 6h15M4.5 12h15M4.5 18h9"/>'),
  leave: line('<path d="M13.5 3.5H6.8a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h6.7"/><path d="M10.5 12h10M17 8.3l3.7 3.7-3.7 3.7"/>'),
  smile: line('<rect x="3" y="3.5" width="18" height="17" rx="7"/><path d="M8.5 13.5c1.8 2.6 5.2 2.6 7 0"/><path d="M9 9.2v.1M15 9.2v.1" stroke-width="3.2"/>'),
  bot: line('<rect x="4" y="8" width="16" height="11.5" rx="4"/><path d="M12 8V4.5M12 4v.1M9.2 13.2v1M14.8 13.2v1"/>'),
  unplugged: line('<path d="M3 3l18 18M5.3 12.3a9.5 9.5 0 0 1 4-2.5M14.5 9.8c1.6.5 3 1.3 4.2 2.5M8.8 15.9a4.7 4.7 0 0 1 4.7-1M12 19.5v.1"/><path d="M2 8.7C3.4 7.5 5 6.5 6.7 5.9M11.3 4.9c4-.2 7.9 1.2 10.7 3.8"/>'),
  plus: line('<path d="M12 5v14M5 12h14"/>'),
  music: line('<path d="M9 17.5V5.3l10-1.8v11.9"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.4" r="2.5"/>'),
  sound: line('<path d="M4 9.5v5h3.5l5 4v-13l-5 4Z"/><path d="M16.2 9.2a4 4 0 0 1 0 5.6M18.9 6.5a7.8 7.8 0 0 1 0 11"/>'),
  alert: line('<path d="M12 4.5v9"/><path d="M12 18.8v.1" stroke-width="3.6"/>'),
  deckCards: svg(24, '<path d="M8.7 3.2 4 4.5a2 2 0 0 0-1.4 2.5l2.6 9.4c.1.5.4.9.8 1.1L6 6.5a3.3 3.3 0 0 1 2.7-3.3Z" fill="currentColor" opacity=".55"/><rect x="8" y="3.8" width="13" height="17.4" rx="2.8" fill="currentColor"/>'),
  card: svg(24, '<rect x="5.5" y="2.8" width="13" height="18.4" rx="3" fill="currentColor"/>'),
  enter: line('<path d="M12.5 3.5h5a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5h-5"/><path d="M3.5 12h10.5M10 7.7l4.3 4.3-4.3 4.3"/>'),
  pencil: line('<path d="M4.5 19.5l.9-4.2L16 4.7a2.2 2.2 0 0 1 3.2 3.2L8.7 18.6Z"/>'),
};

const eyes = (x1, x2, y, r = 3.2, fill = '#24171a') =>
  `<circle cx="${x1}" cy="${y}" r="${r}" fill="${fill}"/><circle cx="${x2}" cy="${y}" r="${r}" fill="${fill}"/><circle cx="${x1 + 1.1}" cy="${y - 1.2}" r="1.1" fill="#fff"/><circle cx="${x2 + 1.1}" cy="${y - 1.2}" r="1.1" fill="#fff"/>`;

/** Heads on a coloured tile. `tile` doubles as the player's colour in lists. */
export const AVATAR_ART = {
  fox: { name: 'Fox', tile: '#ffd9b0', body: `
    <path d="M9 9.5c0-2 2-3 3.6-1.8L26 18 10.5 31Z" fill="#c9511f"/><path d="M55 9.5c0-2-2-3-3.6-1.8L38 18l15.5 13Z" fill="#c9511f"/>
    <path d="M13.5 13.5 21 19.5l-7.5 5.5ZM50.5 13.5 43 19.5l7.5 5.5Z" fill="#5a2411"/>
    <path d="M32 15c13 0 22.5 6 22.5 16.5C54.5 43 41 56 32 56S9.5 43 9.5 31.5C9.5 21 19 15 32 15Z" fill="#ec7434"/>
    <path d="M9.6 33c8.5-1.5 17 3 22.4 13C37.4 36 45.9 31.5 54.4 33 53 44 40.5 56 32 56S11 44 9.6 33Z" fill="#fff3e2"/>
    ${eyes(22.5, 41.5, 31)}<path d="M27.5 45.5h9c1.2 0 1.8 1.4 1 2.3l-3.8 4.2a2.3 2.3 0 0 1-3.4 0l-3.8-4.2c-.8-.9-.2-2.3 1-2.3Z" fill="#3a1a12"/>` },
  owl: { name: 'Owl', tile: '#ffe3a1', body: `
    <path d="M10 8c5 1.5 9 4 12 7h20c3-3 7-5.5 12-7 .8 6-.6 10-1.5 13.5C54 25 55 29 55 33c0 14-10 24-23 24S9 47 9 33c0-4 1-8 2.5-11.5C10.6 18 9.2 14 10 8Z" fill="#5b38b8"/>
    <path d="M32 24c4-7 11-9 17-7 3 9 2 20-5 26-4 3-8 3.5-12 1-4 2.5-8 2-12-1-7-6-8-17-5-26 6-2 13 0 17 7Z" fill="#8a68e0"/>
    <circle cx="22" cy="30" r="10" fill="#fff8ea"/><circle cx="42" cy="30" r="10" fill="#fff8ea"/><circle cx="22" cy="30" r="7.6" fill="#ffc638"/><circle cx="42" cy="30" r="7.6" fill="#ffc638"/>${eyes(23, 41, 30, 4.4)}
    <path d="M32 33.5c2.6 0 4.2 1.6 3.7 3.6L32 44l-3.7-6.9c-.5-2 1.1-3.6 3.7-3.6Z" fill="#f07f2c"/><path d="M20 50c2 1.5 4 1.5 6 0M29 51.5c2 1.5 4 1.5 6 0M38 50c2 1.5 4 1.5 6 0" stroke="#8a68e0" stroke-width="2.4" stroke-linecap="round" fill="none"/>` },
  cat: { name: 'Cat', tile: '#f7cbd0', body: `
    <path d="M10.5 9.5c0-2 2.2-2.9 3.7-1.6L26 18 11 33Z" fill="#454c5e"/><path d="M53.5 9.5c0-2-2.2-2.9-3.7-1.6L38 18l15 15Z" fill="#454c5e"/>
    <path d="M14.5 14 22 20l-7 6ZM49.5 14 42 20l7 6Z" fill="#f08da0"/>
    <path d="M32 16c14 0 23 7.5 23 20S45 56.5 32 56.5 9 48.5 9 36s9-20 23-20Z" fill="#565f75"/>
    <path d="M28 16.3h8L34.5 25h-5ZM20 18l5-1.2.4 6.2ZM44 18l-5-1.2-.4 6.2Z" fill="#3a4152"/>
    <path d="M32 40c6.5 0 11.5 3 11.5 8 0 5-5 7.5-11.5 7.5S20.5 53 20.5 48c0-5 5-8 11.5-8Z" fill="#fff6ee"/>
    <ellipse cx="21.5" cy="34" rx="5" ry="5.6" fill="#cfe86a"/><ellipse cx="42.5" cy="34" rx="5" ry="5.6" fill="#cfe86a"/><ellipse cx="22" cy="34" rx="2" ry="4.6" fill="#1c1f29"/><ellipse cx="42" cy="34" rx="2" ry="4.6" fill="#1c1f29"/>
    <path d="M29.3 41.5h5.4c1 0 1.4 1.1.7 1.8L32 46.5l-3.4-3.2c-.7-.7-.3-1.8.7-1.8Z" fill="#f08da0"/><path d="M27.5 49.5c1.5 1.3 3.5 1.2 4.5-.5 1 1.7 3 1.8 4.5.5" stroke="#3a4152" stroke-width="2" fill="none" stroke-linecap="round"/>` },
  frog: { name: 'Frog', tile: '#f5e6a8', body: `
    <circle cx="19" cy="18" r="10.5" fill="#4fa64a"/><circle cx="45" cy="18" r="10.5" fill="#4fa64a"/>
    <path d="M32 18c15 0 25 7.5 25 19S46.5 56.5 32 56.5 7 48.5 7 37s10-19 25-19Z" fill="#5dbb55"/>
    <path d="M12 43c5 8.5 12 12 20 12s15-3.5 20-12c-3 9.5-10 13.5-20 13.5S15 52.5 12 43Z" fill="#d9f0a6"/>
    <circle cx="19" cy="18" r="7" fill="#fffbe9"/><circle cx="45" cy="18" r="7" fill="#fffbe9"/>${eyes(20, 44, 18.5, 3.9)}
    <path d="M17 38c4.5 7 25.5 7 30 0" stroke="#235a2b" stroke-width="3" stroke-linecap="round" fill="none"/><circle cx="29" cy="31" r="1.2" fill="#235a2b"/><circle cx="35" cy="31" r="1.2" fill="#235a2b"/><circle cx="13.5" cy="36" r="3" fill="#f39a86"/><circle cx="50.5" cy="36" r="3" fill="#f39a86"/>` },
  bear: { name: 'Bear', tile: '#bfe0ec', body: `
    <circle cx="15" cy="18" r="9" fill="#8a5a34"/><circle cx="49" cy="18" r="9" fill="#8a5a34"/><circle cx="15" cy="18" r="4.5" fill="#d9a273"/><circle cx="49" cy="18" r="4.5" fill="#d9a273"/>
    <path d="M32 12c15 0 24 9 24 22.5S46 57 32 57 8 48 8 34.5 17 12 32 12Z" fill="#a46c3f"/>
    <path d="M32 35c8 0 13 4.2 13 10.5S40 56 32 56s-13-4.2-13-10.5S24 35 32 35Z" fill="#f0cfa2"/>${eyes(21.5, 42.5, 30.5, 3.4)}
    <path d="M32 37.5c3.7 0 6 1.5 6 3.6S35 45.5 32 45.5s-6-2.3-6-4.4 2.3-3.6 6-3.6Z" fill="#3b2216"/><path d="M32 45v3.5M27 50c2 1.8 8 1.8 10 0" stroke="#3b2216" stroke-width="2.2" stroke-linecap="round" fill="none"/>` },
  robot: { name: 'Robot', tile: '#ffc9b5', body: `
    <path d="M32 14V7" stroke="#4b6473" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="6.5" r="4.5" fill="#ff6a4d"/>
    <rect x="3.5" y="28" width="8" height="15" rx="4" fill="#4b6473"/><rect x="52.5" y="28" width="8" height="15" rx="4" fill="#4b6473"/>
    <rect x="8.5" y="14" width="47" height="42" rx="13" fill="#9fb9c6"/><path d="M8.5 43h47v0a13 13 0 0 1-13 13h-21a13 13 0 0 1-13-13Z" fill="#7f9cab"/>
    <rect x="14" y="21" width="36" height="18" rx="9" fill="#1d2f3a"/><circle cx="24" cy="30" r="4.3" fill="#7df0d8"/><circle cx="40" cy="30" r="4.3" fill="#7df0d8"/>
    <path d="M23 47.5h18" stroke="#33505f" stroke-width="5" stroke-linecap="round"/><path d="M28.5 45.5v4M35.5 45.5v4" stroke="#9fb9c6" stroke-width="1.8"/>` },
  ghost: { name: 'Ghost', tile: '#b9c2ee', body: `
    <path d="M32 7c14 0 22 10 22 24v22.5c0 3-3.3 4.3-5.3 2.2L45.5 52l-4.3 4.6a3.4 3.4 0 0 1-5 0L32 52l-4.2 4.6a3.4 3.4 0 0 1-5 0L18.5 52l-3.2 3.7c-2 2.1-5.3.8-5.3-2.2V31C10 17 18 7 32 7Z" fill="#fbfaff"/>
    <path d="M46 11.5c5.3 4.4 8 11.4 8 19.5v22.5c0 3-3.3 4.3-5.3 2.2L45.5 52Z" fill="#dcdcf3"/>
    <ellipse cx="24" cy="28" rx="3.8" ry="5" fill="#2c2b4a"/><ellipse cx="40" cy="28" rx="3.8" ry="5" fill="#2c2b4a"/><circle cx="25.3" cy="26" r="1.3" fill="#fff"/><circle cx="41.3" cy="26" r="1.3" fill="#fff"/>
    <ellipse cx="32" cy="38.5" rx="4" ry="4.6" fill="#2c2b4a"/><path d="M29.5 41c1.5-1.3 3.5-1.3 5 0-.6 1.3-1.5 2-2.5 2s-1.9-.7-2.5-2Z" fill="#ef7f95"/><circle cx="17.5" cy="35" r="3" fill="#f7bccb"/><circle cx="46.5" cy="35" r="3" fill="#f7bccb"/>` },
  cactus: { name: 'Cactus', tile: '#f9dfae', body: `
    <path d="M10 27a5 5 0 0 1 10 0v5h4v9h-6a8 8 0 0 1-8-8ZM54 21a5 5 0 0 0-10 0v7h-4v9h6a8 8 0 0 0 8-8Z" fill="#37824f"/>
    <path d="M18 24a14 14 0 0 1 28 0v26H18Z" fill="#46a066"/><path d="M25 14v36M39 14v36" stroke="#37824f" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="4 5"/>
    <path d="M14 47h36l-3 9.5a3 3 0 0 1-2.9 2.1H19.9a3 3 0 0 1-2.9-2.1Z" fill="#c9653c"/><rect x="12" y="44" width="40" height="6.5" rx="3" fill="#e07c4f"/>
    <circle cx="32" cy="6.5" r="3.2" fill="#f36f93"/><circle cx="27" cy="9.5" r="3.2" fill="#f36f93"/><circle cx="37" cy="9.5" r="3.2" fill="#f36f93"/><circle cx="32" cy="10" r="2.6" fill="#ffd45c"/>
    ${eyes(26.5, 37.5, 27, 2.9)}<path d="M28.5 34c1.8 2.2 5.2 2.2 7 0" stroke="#17402a" stroke-width="2.4" stroke-linecap="round" fill="none"/>` },
};
export const avatarIcon = (id) => svg(64, (AVATAR_ART[id] ?? AVATAR_ART.fox).body);

const INK = '#2b1b1e';
const pebble = (fill, shade) => `<path d="M32 6c17 0 26 8 26 26S49 58 32 58 6 50 6 32 15 6 32 6Z" fill="${fill}"/><path d="M8 41c3 11 10.5 17 24 17s21-6 24-17c-5 7-13 10-24 10S13 48 8 41Z" fill="${shade}"/>`;
const stroke = (d, w = 4) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const mitten = 'M20 53c-7-3-10-9-9.5-17L11.5 20a5 5 0 0 1 10 0l.3 6V12.5a5.2 5.2 0 0 1 10.4 0v12l.6-9a5 5 0 0 1 10 .6L41.5 32l2-3.5c1.7-2.8 5-3.5 7.2-1.8 2 1.5 2.3 4 1 6.6L45 46c-4 7.5-9.5 9.5-15.5 9.5-3.5 0-6.5-.8-9.5-2.5Z';

export const EMOTE_ART = {
  wave: { name: 'Wave', art: svg(64, `<path d="${mitten}" fill="#ffd18f" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${stroke('M50 8c3 2 5 5 6 8.5M7 52c-2.5-1.5-4-4-4.5-6.5', 3.5)}`) },
  laugh: { name: 'Laugh', art: svg(64, `${pebble('#ffcf5a', '#eaa92c')}${stroke('M15 27c2-4 7-4 9 0M40 27c2-4 7-4 9 0')}<path d="M17 34h30c1 0 1.8.9 1.6 2-1.6 8.5-8 13.5-16.6 13.5S17 44.5 15.4 36c-.2-1.1.6-2 1.6-2Z" fill="${INK}"/><path d="M23 45.5c2.5-3 15.5-3 18 0-2.5 2.6-5.5 4-9 4s-6.5-1.4-9-4Z" fill="#ff7d78"/>`) },
  gasp: { name: 'Gasp', art: svg(64, `${pebble('#8fe0d8', '#5bbcb5')}<circle cx="21" cy="26" r="6.5" fill="#fff"/><circle cx="43" cy="26" r="6.5" fill="#fff"/><circle cx="21" cy="26" r="3.3" fill="${INK}"/><circle cx="43" cy="26" r="3.3" fill="${INK}"/><ellipse cx="32" cy="44" rx="6" ry="7.5" fill="${INK}"/>${stroke('M14 14.5c2-2 5-3 8-2.5M50 14.5c-2-2-5-3-8-2.5', 3.2)}`) },
  angry: { name: 'Grumpy', art: svg(64, `${pebble('#ff8a63', '#e2602f')}${stroke('M14 21l11 6M50 21l-11 6', 4.5)}<circle cx="21.5" cy="32" r="3.4" fill="${INK}"/><circle cx="42.5" cy="32" r="3.4" fill="${INK}"/>${stroke('M22 46c3-5 17-5 20 0', 4.5)}`) },
  clap: { name: 'Clap', art: svg(64, `<g transform="rotate(-24 32 34) translate(-9 7) scale(.86)"><path d="${mitten}" fill="#e9a964" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/></g><g transform="translate(66 7) scale(-.86 .86) rotate(-20 32 34)"><path d="${mitten}" fill="#ffd18f" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round"/></g>${stroke('M32 3v6M19 5l3 5M45 5l-3 5', 3.5)}`) },
  sleepy: { name: 'Sleepy', art: svg(64, `${pebble('#c9b8ff', '#a28be6')}${stroke('M14 31c2 3.5 8 3.5 10 0M34 31c2 3.5 8 3.5 10 0')}<ellipse cx="29" cy="44" rx="4.5" ry="3.6" fill="${INK}"/><path d="M42 6h13L43.5 20H56" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>${stroke('M42 6h13L43.5 20H56', 3.8)}`) },
};

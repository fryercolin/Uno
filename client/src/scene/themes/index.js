import { island } from './island.js';
import { lounge } from './lounge.js';
import { station } from './station.js';

/** @type {Record<string, { id: string, name: string, blurb: string, build: (opts: { quality: 'low'|'medium'|'high' }) => object }>} */
export const THEMES = { island, lounge, station };

import { BOT_LEVELS } from '../shared/cards.js';
import { simulateCast } from './simulate.js';

simulateCast('mixed', (i) => BOT_LEVELS[i % 3]);

import { simulateCast } from './simulate.js';

// Only sharp bots ever turn down a drawn card they could play.
simulateCast('normal', () => 'normal', { neverSeen: ['pass'] });

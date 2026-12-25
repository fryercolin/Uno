// Builds a bots-only copy that needs no server: open dist-demo/ from any static host.
import { build } from 'vite';

process.env.VITE_PRACTICE_ONLY = '1';
await build({ base: './', build: { outDir: '../dist-demo', emptyOutDir: true } });

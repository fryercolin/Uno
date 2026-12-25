import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('./client'),
  resolve: { alias: { '@shared': here('./shared') } },
  server: {
    fs: { allow: [here('.')] },
    proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } },
  },
  build: { outDir: here('./dist'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1200 },
});

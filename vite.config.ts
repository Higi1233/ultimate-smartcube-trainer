import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    include: ['cubejs', 'three'],
  },
  worker: {
    format: 'es',
  },
});

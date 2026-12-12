import { defineConfig } from 'vite';

export default defineConfig({
  // The same build runs at the domain root or under /apps/demon/.
  base: './',
  build: { target: 'es2022' },
  server: { host: '0.0.0.0' },
});

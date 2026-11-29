import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

/**
 * The Capacitor shell's build.
 *
 * It is a **mode of the web app**, not a second app: the same `src/`, the same Tailwind
 * content and the same aliases, with a different HTML entry (`index.mobile.html`), a
 * relative `base` (Capacitor serves the bundle from `capacitor://localhost` or
 * `https://localhost`, so absolute `/assets` URLs would not resolve), and an output
 * directory the native projects can copy (`apps/mobile/www`).
 *
 * `scripts/build-mobile.mjs` runs this, renames `index.mobile.html` to `index.html` (what
 * Capacitor loads) and asserts the output has the shell CSP, relative asset URLs and no
 * transport token.
 */
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@lofiaistudio/shared': path.resolve(__dirname, '../../packages/shared/src'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, '../mobile/www'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'index.mobile.html'),
    },
  },
});

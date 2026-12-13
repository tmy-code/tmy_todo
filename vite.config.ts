/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `--mode android` builds the screens bundled in the Android app (ADR 0002). There is no service worker: Firestore's own
// cache keeps the data offline. The Firebase settings come from `.env.local` (see .env.example), found in the repo root.
export default defineConfig(({ mode }) => ({
  root: 'src/client',
  publicDir: 'public',
  envDir: '../..',
  build: {
    outDir: mode === 'android' ? '../../dist/android' : '../../dist/client',
    emptyOutDir: true,
  },
  plugins: [react()],
  test: {
    root: '.',
    include: ['src/**/*.test.ts', 'backup/**/*.test.ts'],
    environment: 'node',
  },
}));

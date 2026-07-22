import { defineConfig } from 'vitest/config';

// Local, offline-capable Chrome app. No external CDN dependencies at runtime:
// the MediaPipe WASM runtime and hand-landmark model are vendored under /public.
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});

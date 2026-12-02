import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Plain multi-entry build, no extension plugin (SPEC.md, "Platform and stack").
// Each entry is a page or script that the manifest points at. The service worker
// needs a stable file name because public/manifest.json refers to it.
// Later tickets add the offscreen document here.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Extension pages load from the packaged files; inline source maps keep
    // DevTools useful during `npm run dev` without shipping them in a build.
    sourcemap: mode === 'development' ? 'inline' : false,
    rolldownOptions: {
      input: {
        sidepanel: 'src/sidepanel/index.html',
        report: 'src/report/index.html',
        'service-worker': 'src/background/service-worker.ts',
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'service-worker' ? 'service-worker.js' : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
  },
}));

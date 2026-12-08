import { defineConfig } from 'vitest/config';
import { swcAngularVitePlugin } from '@jscutlery/swc-angular/next';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/tests/swc-angular-wide-next',
  plugins: [swcAngularVitePlugin()],
  test: {
    watch: false,
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    setupFiles: ['src/test-setup-vitest.ts'],
    reporters: ['default'],
  },
});

'use strict';

/* CommonJS entry point of `@jscutlery/swc-angular/next`.
 *
 * The implementation (`next.mjs`) is ESM-only because `@swc-next/core` is.
 * It is only loaded when a transformer or plugin is created, so that config
 * files (e.g. `jest.config.ts` loaded through ts-node) never race with a
 * pending ESM import of it. */

function load() {
  return require('./next.mjs');
}

exports.swcAngularJestTransformer = function swcAngularJestTransformer(
  options = {},
) {
  return ['@jscutlery/swc-angular/next', options];
};

exports.createTransformer = function createTransformer(options) {
  const transformer = load().createTransformer(options);
  const swcNextVersion = readSwcNextVersion();
  return {
    ...transformer,
    /* Invalidate Jest's cache when `@swc-next/core` is upgraded. */
    getCacheKey(...args) {
      return `${swcNextVersion}:${transformer.getCacheKey(...args)}`;
    },
  };
};

/* Vite hooks can be async, so `next.mjs` is loaded with `import()` instead of
 * `require()`. With module customization hooks (e.g. tsx, used by Cypress to
 * load `cypress.config.ts`), `require()` of an ES module resolves its imports
 * with `require` conditions, which `@swc-next/core` doesn't export. */
exports.swcAngularVitePlugin = function swcAngularVitePlugin(options) {
  let plugin;
  const loadPlugin = () =>
    (plugin ??= import('./next.mjs').then((next) =>
      next.swcAngularVitePlugin(options),
    ));
  return {
    name: '@jscutlery/swc-angular/next',
    enforce: 'pre',
    config() {
      /* Disable Vite's own TypeScript transform (oxc on Vite 8+, esbuild before). */
      return { esbuild: false, oxc: false };
    },
    async transform(code, id) {
      return (await loadPlugin()).transform(code, id);
    },
  };
};

exports.transformAngular = function transformAngular(
  source,
  filename,
  options,
) {
  return load().transformAngular(source, filename, options);
};

/* `@swc-next/core` only exposes an `import` condition and no `./package.json`
 * export, so its `package.json` is looked up the way Node.js resolves it. */
function readSwcNextVersion() {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  for (const dir of require.resolve.paths('@swc-next/core') ?? []) {
    try {
      const packageJson = join(dir, '@swc-next/core/package.json');
      return JSON.parse(readFileSync(packageJson, 'utf8')).version;
    } catch {
      /* Not in this `node_modules`. */
    }
  }
  return 'unknown';
}

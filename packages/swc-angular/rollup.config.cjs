const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { withNx } = require('@nx/rollup/with-nx');
const typescript = require('@rollup/plugin-typescript');
const { dependencies, peerDependencies } = require('./package.json');

const outputPath = '../../dist/packages/swc-angular';

// These options were migrated by @nx/rollup:convert-to-inferred from project.json
const options = {
  outputPath,
  main: './src/index.ts',
  tsConfig: './tsconfig.lib.json',
  assets: [
    {
      glob: 'LICENSE',
      input: '.',
      output: '.',
    },
    {
      glob: '*.md',
      input: 'packages/swc-angular',
      output: '.',
    },
  ],
  project: './package.json',
  compiler: 'swc',
  format: ['cjs', 'esm'],
};

const config = withNx(options, {
  // Provide additional rollup configuration here. See: https://rollupjs.org/configuration-options
  // e.g.
  // output: { sourcemap: true },
});

/* `@jscutlery/swc-angular/next` is implemented in ESM (`next.mjs`) because
 * `@swc-next/core` is ESM-only. `next.cjs` is a CommonJS entry point that
 * loads it lazily.
 * Type declarations (`src/next.d.ts`) are emitted by the build above,
 * `next.d.ts` re-exports them for `moduleResolution: node`. */
const nextConfig = {
  input: join(__dirname, 'src/next.ts'),
  output: {
    dir: join(__dirname, outputPath),
    entryFileNames: 'next.mjs',
    format: 'es',
  },
  external: (id) =>
    id.startsWith('node:') ||
    [...Object.keys(dependencies), ...Object.keys(peerDependencies)].some(
      (dep) => id === dep || id.startsWith(`${dep}/`),
    ),
  plugins: [
    {
      name: 'next-entry-points',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'next.d.ts',
          source: "export * from './src/next';\n",
        });
        this.emitFile({
          type: 'asset',
          fileName: 'next.cjs',
          source: readFileSync(join(__dirname, 'src/next.cjs'), 'utf8'),
        });
      },
    },
    typescript({
      /* Absolute paths: Nx loads this file from the workspace root. */
      tsconfig: join(__dirname, 'tsconfig.lib.json'),
      compilerOptions: {
        module: 'esnext',
        target: 'es2022',
        declaration: false,
        outDir: join(__dirname, outputPath),
      },
    }),
  ],
};

module.exports = [config, nextConfig];

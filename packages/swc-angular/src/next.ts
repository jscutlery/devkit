import { createHash } from 'node:crypto';
import {
  transformAngular,
  type AngularTransformOptions,
  type AngularTransformOutput,
} from './next/transform';

export { transformAngular };
export type { AngularTransformOptions, AngularTransformOutput };

export interface AngularNextPresetOptions {
  importStyles?: boolean;
  styleInlineSuffix?: boolean;
  templateRawSuffix?: boolean;
  useDefineForClassFields?: boolean;
}

/**
 * Jest transformer powered by SWC Next.
 *
 * @example
 * transform: {
 *   '^.+\\.(ts|mjs|js)$': swcAngularJestTransformer(),
 * }
 */
export function swcAngularJestTransformer(
  options: AngularNextPresetOptions = {},
): [string, AngularNextPresetOptions] {
  return ['@jscutlery/swc-angular/next', options];
}

/**
 * Jest's transformer entry point.
 * Cf. {@link swcAngularJestTransformer}.
 */
export function createTransformer(options: AngularNextPresetOptions = {}) {
  return {
    canInstrument: false,
    getCacheKey(source: string, filename: string) {
      return createHash('sha256')
        .update(CACHE_KEY)
        .update(JSON.stringify(options))
        .update(filename)
        .update('\0')
        .update(source)
        .digest('hex');
    },
    process(source: string, filename: string): AngularTransformOutput {
      return transformAngular(source, filename, {
        ...options,
        module: 'commonjs',
      });
    },
  };
}

/**
 * Vite plugin powered by SWC Next. It replaces Vite's TypeScript transform.
 *
 * @example
 * export default defineConfig({
 *   plugins: [swcAngularVitePlugin()],
 * });
 */
export function swcAngularVitePlugin(options: AngularNextPresetOptions = {}) {
  return {
    name: '@jscutlery/swc-angular/next',
    enforce: 'pre' as const,
    config() {
      /* Disable Vite's own TypeScript transform (oxc on Vite 8+, esbuild before). */
      return { esbuild: false as const, oxc: false as const };
    },
    transform(code: string, id: string) {
      const [path] = id.split('?');
      if (!/\.[cm]?ts$/.test(path) || path.includes('/node_modules/')) {
        return null;
      }
      return transformAngular(code, path, {
        importStyles: true,
        styleInlineSuffix: true,
        templateRawSuffix: true,
        ...options,
        module: 'preserve',
      });
    },
  };
}

/* Bump when the output changes for the same input. */
const CACHE_KEY = '@jscutlery/swc-angular/next@1';

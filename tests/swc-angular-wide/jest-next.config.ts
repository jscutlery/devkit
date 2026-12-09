/** @jest-config-loader ts-node */
import type { Config } from 'jest';

import { swcAngularJestTransformer } from '@jscutlery/swc-angular/next';
import baseConfig from './jest.config';

export default {
  ...baseConfig,
  displayName: 'demo (swc-next)',
  transform: {
    ...baseConfig.transform,
    '^.+\\.(ts|mjs|js)$': swcAngularJestTransformer(),
  },
} satisfies Config;

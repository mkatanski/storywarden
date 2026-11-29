import packageJson from './package.json' with { type: 'json' };
import { defineAppBundle } from '../../tools/build/app-bundle.ts';

/**
 * The packages `@nestjs/core` and `@nestjs/common` import only when an app uses what they serve
 * (HTTP, microservices, websockets, validation pipes), which this one does not. None is
 * installed, so they stay imports that never run.
 */
const NEST_OPTIONAL_PACKAGES = [
  '@nestjs/microservices',
  '@nestjs/platform-express',
  '@nestjs/websockets',
  'class-transformer',
  'class-validator'
];

export default defineAppBundle({
  input: 'src/main.ts',
  // The bundle includes its packages, so the server starts fast. Only these stay imports:
  // better-sqlite3 is a native addon.
  external: [...Object.keys(packageJson.dependencies), ...NEST_OPTIONAL_PACKAGES]
});

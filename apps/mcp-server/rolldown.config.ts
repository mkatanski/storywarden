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
  // Codex starts this server for every GM thread, so the bundle includes its packages to start
  // fast. Only the Codex SDK stays an import: it finds its own binary next to itself. The database
  // driver is Node's own `node:sqlite`.
  external: [...Object.keys(packageJson.dependencies), ...NEST_OPTIONAL_PACKAGES]
});

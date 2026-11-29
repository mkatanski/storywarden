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
  // The bundle includes every package the server imports, so it starts fast and needs no
  // node_modules next to it; the database driver is Node's own `node:sqlite`. Only the packages
  // Nest loads on demand stay imports.
  external: NEST_OPTIONAL_PACKAGES
});

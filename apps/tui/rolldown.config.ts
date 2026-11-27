import packageJson from './package.json' with { type: 'json' };
import { defineAppBundle } from '../../tools/build/app-bundle.js';

export default defineAppBundle({
  input: '../../src/apps/tui/main.tsx',
  external: Object.keys(packageJson.dependencies)
});

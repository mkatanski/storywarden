import packageJson from './package.json' with { type: 'json' };
import { defineAppBundle } from '../../tools/build/app-bundle.ts';

export default defineAppBundle({
  input: 'src/main.tsx',
  external: Object.keys(packageJson.dependencies)
});

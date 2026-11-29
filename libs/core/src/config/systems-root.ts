import { fileURLToPath } from 'node:url';

/**
 * The folder of the system modules installed with the app whose bundle is at `bundleUrl` (the
 * bundle's `import.meta.url`). Every app's bundle, `apps/<app>/dist/main.js`, sits three folders
 * below the folder it was installed with, the workspace in development, and the modules sit in that
 * folder's `systems/`. The app passes its own location because a library cannot compute one from
 * its source file: bundling moves that file.
 */
export function bundledSystemsRoot(bundleUrl: string): string {
  return fileURLToPath(new URL('../../../systems/', bundleUrl));
}

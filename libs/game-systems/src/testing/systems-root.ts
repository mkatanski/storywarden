import { fileURLToPath } from 'node:url';

/** The repository's `systems/` folder, with a trailing separator, as the apps resolve it. */
export const REPO_SYSTEMS_ROOT = fileURLToPath(new URL('../../../../systems/', import.meta.url));

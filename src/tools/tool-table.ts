import type { Tool } from './define-tool.js';

/** Every deterministic tool, in registration order. Domain modules are added as they migrate. */
export const toolTable: readonly Tool[] = [];

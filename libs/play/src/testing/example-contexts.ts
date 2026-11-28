import type { INestApplicationContext } from '@nestjs/common';
import { createPlayApplication } from '../play-application.entry';

/**
 * Opens the application context the module example harness runs each example in (its
 * `OpenExampleContext`): a fresh in-memory database on `systemsRoot`, which reads no environment.
 * The harness's type sits in its spec-only folder, which `testing/` may not import, so the
 * signature is written out.
 */
export function inMemoryPlayContexts(systemsRoot: string): () => Promise<INestApplicationContext> {
  return () => createPlayApplication({ env: {}, dataFile: ':memory:', systemsRoot });
}

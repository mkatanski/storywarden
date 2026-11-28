import type { INestApplicationContext } from '@nestjs/common';
import { createPlayApplication } from '../play-application.entry';

/**
 * The application contexts the module example harness runs each example in: a fresh in-memory
 * database on `systemsRoot`, which reads no environment.
 */
export function inMemoryPlayContexts(systemsRoot: string): () => Promise<INestApplicationContext> {
  return () => createPlayApplication({ env: {}, dataFile: ':memory:', systemsRoot });
}

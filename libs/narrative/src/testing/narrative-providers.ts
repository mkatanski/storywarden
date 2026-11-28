import type { DrizzleDatabase } from '@storywarden/core/database';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';

/** What the repositories of `NarrativeModule` take from the application: the Drizzle client. */
export type NarrativeProviderInputs = {
  drizzle: DrizzleDatabase;
};

/**
 * The repositories of `NarrativeModule`, built with `new`, for specs without an application
 * context that seed rows or check what the code under test wrote. The command and query handlers
 * need the buses; a spec reaches them through an application context.
 */
export function createNarrativeProviders({ drizzle }: NarrativeProviderInputs) {
  const narrativeRefs = new DrizzleNarrativeRefRepository(drizzle);
  const relationships = new DrizzleRelationshipStateRepository(drizzle);
  const narrativeConsequences = new DrizzleNarrativeConsequenceRepository(drizzle);
  const narrativeThreads = new DrizzleNarrativeThreadRepository(drizzle);
  const pendingNarrativeInfluences = new DrizzlePendingNarrativeInfluenceRepository(drizzle);

  return {
    narrativeRefs,
    relationships,
    narrativeConsequences,
    narrativeThreads,
    pendingNarrativeInfluences
  };
}

/** The providers `createNarrativeProviders` builds. */
export type NarrativeProviders = ReturnType<typeof createNarrativeProviders>;

import type { DrizzleDatabase, TransactionRunner } from '@storywarden/core/database';
import type { EventLogRepository, ExplanationRepository } from '@storywarden/audit';
import { NarrativeInfluenceService } from '../application/narrative-influence.service';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';

/**
 * What the repositories and the influence service of `NarrativeModule` take from the application:
 * the Drizzle client on the database, the transaction runner, and audit's event log and
 * explanations.
 */
export type NarrativeProviderInputs = {
  drizzle: DrizzleDatabase;
  transaction: TransactionRunner;
  eventLog: EventLogRepository;
  explanations: ExplanationRepository;
};

/**
 * The repositories and the influence service of `NarrativeModule`, built with `new`, for specs
 * without an application context. The command and query handlers need the buses; a spec reaches
 * them through an application context.
 */
export function createNarrativeProviders(inputs: NarrativeProviderInputs) {
  const { drizzle } = inputs;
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
    pendingNarrativeInfluences,
    narrativeInfluenceService: new NarrativeInfluenceService(
      inputs.transaction,
      inputs.eventLog,
      inputs.explanations,
      pendingNarrativeInfluences
    )
  };
}

/** The providers `createNarrativeProviders` builds. */
export type NarrativeProviders = ReturnType<typeof createNarrativeProviders>;

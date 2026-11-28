import type { DrizzleDatabase, TransactionRunner } from '@storywarden/core/database';
import type { EventLogRepository, ExplanationRepository } from '@storywarden/audit';
import type { CampaignRepository } from '@storywarden/campaigns';
import type { CharacterRepository } from '@storywarden/characters';
import { NarrativeContextService } from '../application/narrative-context.service';
import { NarrativeInfluenceService } from '../application/narrative-influence.service';
import { NarrativeRefResolver } from '../application/narrative-ref-resolver';
import { NarrativeStateService } from '../application/narrative-state.service';
import type { NarrativeSystemSource } from '../application/ports/narrative-system-source.port';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';

/**
 * What `NarrativeModule` takes from the application: the Drizzle client on the database, and what
 * it imports.
 */
export type NarrativeProviderInputs = {
  drizzle: DrizzleDatabase;
  transaction: TransactionRunner;
  eventLog: EventLogRepository;
  explanations: ExplanationRepository;
  campaigns: CampaignRepository;
  characters: CharacterRepository;
  systems: NarrativeSystemSource;
};

/**
 * Every provider of `NarrativeModule`, built with `new` in the order Nest resolves them, for specs
 * without an application context.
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
    narrativeStateService: new NarrativeStateService(
      narrativeRefs,
      relationships,
      narrativeConsequences,
      narrativeThreads,
      new NarrativeRefResolver(inputs.campaigns, inputs.characters, narrativeRefs),
      inputs.systems
    ),
    narrativeContextService: new NarrativeContextService(
      relationships,
      narrativeConsequences,
      narrativeThreads
    ),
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

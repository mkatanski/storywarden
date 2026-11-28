import type { GameDatabase, TransactionRunner } from '@storywarden/core/database';
import type { EventLogRepository, ExplanationRepository } from '@storywarden/audit';
import type { CampaignRepository } from '@storywarden/campaigns';
import type { CharacterRepository } from '@storywarden/characters';
import { NarrativeContextService } from '../application/narrative-context.service';
import { NarrativeInfluenceService } from '../application/narrative-influence.service';
import { NarrativeRefResolver } from '../application/narrative-ref-resolver';
import { NarrativeStateService } from '../application/narrative-state.service';
import type { NarrativeSystemSource } from '../application/ports/narrative-system-source.port';
import { SqliteNarrativeConsequenceRepository } from '../infrastructure/persistence/sqlite-narrative-consequence.repository';
import { SqliteNarrativeRefRepository } from '../infrastructure/persistence/sqlite-narrative-ref.repository';
import { SqliteNarrativeThreadRepository } from '../infrastructure/persistence/sqlite-narrative-thread.repository';
import { SqlitePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import { SqliteRelationshipStateRepository } from '../infrastructure/persistence/sqlite-relationship-state.repository';

/** What `NarrativeModule` takes from the application: the database, and what it imports. */
export type NarrativeProviderInputs = {
  database: GameDatabase;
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
  const { database } = inputs;
  const narrativeRefs = new SqliteNarrativeRefRepository(database);
  const relationships = new SqliteRelationshipStateRepository(database);
  const narrativeConsequences = new SqliteNarrativeConsequenceRepository(database);
  const narrativeThreads = new SqliteNarrativeThreadRepository(database);
  const pendingNarrativeInfluences = new SqlitePendingNarrativeInfluenceRepository(database);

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

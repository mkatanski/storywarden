import type { GameDb } from '@storywarden/core/database';
import {
  SqliteNarrativeConsequenceRepository,
  type NarrativeConsequenceRepository
} from './infrastructure/persistence/sqlite-narrative-consequence.repository';
import {
  SqliteNarrativeRefRepository,
  type NarrativeRefRepository
} from './infrastructure/persistence/sqlite-narrative-ref.repository';
import {
  SqliteNarrativeThreadRepository,
  type NarrativeThreadRepository
} from './infrastructure/persistence/sqlite-narrative-thread.repository';
import {
  SqlitePendingNarrativeInfluenceRepository,
  type PendingNarrativeInfluenceRepository
} from './infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import {
  SqliteRelationshipStateRepository,
  type RelationshipStateRepository
} from './infrastructure/persistence/sqlite-relationship-state.repository';

/**
 * The narrative domain at app scope: the narrative refs, relationships, consequences and threads
 * of every campaign, and the pending narrative influences of every turn.
 */
export class NarrativeModule {
  readonly narrativeRefs: NarrativeRefRepository;
  readonly pendingNarrativeInfluences: PendingNarrativeInfluenceRepository;
  readonly relationships: RelationshipStateRepository;
  readonly narrativeConsequences: NarrativeConsequenceRepository;
  readonly narrativeThreads: NarrativeThreadRepository;

  constructor(db: GameDb) {
    this.narrativeRefs = new SqliteNarrativeRefRepository(db);
    this.pendingNarrativeInfluences = new SqlitePendingNarrativeInfluenceRepository(db);
    this.relationships = new SqliteRelationshipStateRepository(db);
    this.narrativeConsequences = new SqliteNarrativeConsequenceRepository(db);
    this.narrativeThreads = new SqliteNarrativeThreadRepository(db);
  }
}

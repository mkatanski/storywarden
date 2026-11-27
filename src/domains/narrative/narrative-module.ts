import type { GameDb } from '#infra/db/database.js';
import {
  SqliteNarrativeConsequenceRepository,
  type NarrativeConsequenceRepository
} from './narrative-consequence-repository.js';
import {
  SqliteNarrativeRefRepository,
  type NarrativeRefRepository
} from './narrative-ref-repository.js';
import {
  SqliteNarrativeThreadRepository,
  type NarrativeThreadRepository
} from './narrative-thread-repository.js';
import {
  SqlitePendingNarrativeInfluenceRepository,
  type PendingNarrativeInfluenceRepository
} from './pending-narrative-influence-repository.js';
import {
  SqliteRelationshipStateRepository,
  type RelationshipStateRepository
} from './relationship-state-repository.js';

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

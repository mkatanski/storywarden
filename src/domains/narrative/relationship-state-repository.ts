import type { GameDb } from '#infra/db/database.js';
import {
  RelationshipStateCommands,
  type UpsertRelationshipStateInput
} from './relationship-state-repository/commands.js';
import { RelationshipStateQueries } from './relationship-state-repository/queries.js';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from './relationship-state-repository/rows.js';

export type { UpsertRelationshipStateInput } from './relationship-state-repository/commands.js';
export type {
  NarrativePromotion,
  RelationshipStateRow
} from './relationship-state-repository/rows.js';

/**
 * The relationships between narrative refs of every campaign. A relationship is unique by its
 * natural key: campaign, kind, and the source and target refs.
 */
export interface RelationshipStateRepository {
  /** Inserts the relationship, or updates the one with the same natural key, and returns it. */
  upsert(input: UpsertRelationshipStateInput): RelationshipStateRow;
  get(id: string): RelationshipStateRow | null;
  /** Most recently updated first, then by id, descending. */
  listByCampaign(campaignId: string): RelationshipStateRow[];
  updatePromotion(id: string, promotion: NarrativePromotion): void;
  updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void;
}

export class SqliteRelationshipStateRepository implements RelationshipStateRepository {
  private readonly queries: RelationshipStateQueries;
  private readonly commands: RelationshipStateCommands;

  constructor(db: GameDb) {
    this.queries = new RelationshipStateQueries(db);
    this.commands = new RelationshipStateCommands(db);
  }

  upsert(input: UpsertRelationshipStateInput): RelationshipStateRow {
    return this.commands.upsert(input);
  }

  get(id: string): RelationshipStateRow | null {
    return this.queries.get(id);
  }

  listByCampaign(campaignId: string): RelationshipStateRow[] {
    return this.queries.listByCampaign(campaignId);
  }

  updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.commands.updatePromotion(id, promotion);
  }

  updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void {
    this.commands.updateStatus(id, status);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createRelationshipStateRepository(db: GameDb): RelationshipStateRepository {
  return new SqliteRelationshipStateRepository(db);
}

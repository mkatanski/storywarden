import type { GameDb } from '@storywarden/core/database';
import {
  RelationshipStateCommands,
  type UpsertRelationshipStateInput
} from './sqlite-relationship-state-repository/commands';
import { RelationshipStateQueries } from './sqlite-relationship-state-repository/queries';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from './sqlite-relationship-state-repository/rows';

export type { UpsertRelationshipStateInput } from './sqlite-relationship-state-repository/commands';
export type {
  NarrativePromotion,
  RelationshipStateRow
} from './sqlite-relationship-state-repository/rows';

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

import { Injectable } from '@nestjs/common';
import { GameDatabase } from '@storywarden/core/database';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from '../../domain/relationship-state.types';
import {
  RelationshipStateRepository,
  type UpsertRelationshipStateInput
} from '../../application/ports/relationship-state.repository';
import { RelationshipStateCommands } from './sqlite-relationship-state-repository/commands';
import { RelationshipStateQueries } from './sqlite-relationship-state-repository/queries';

/**
 * The relationships in the `relationship_states` table, on the connection `DatabaseModule`
 * provides.
 */
@Injectable()
export class SqliteRelationshipStateRepository extends RelationshipStateRepository {
  private readonly queries: RelationshipStateQueries;
  private readonly commands: RelationshipStateCommands;

  constructor(database: GameDatabase) {
    super();
    this.queries = new RelationshipStateQueries(database.connection);
    this.commands = new RelationshipStateCommands(database.connection);
  }

  override upsert(input: UpsertRelationshipStateInput): RelationshipStateRow {
    return this.commands.upsert(input);
  }

  override get(id: string): RelationshipStateRow | null {
    return this.queries.get(id);
  }

  override listByCampaign(campaignId: string): RelationshipStateRow[] {
    return this.queries.listByCampaign(campaignId);
  }

  override updatePromotion(id: string, promotion: NarrativePromotion): void {
    this.commands.updatePromotion(id, promotion);
  }

  override updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void {
    this.commands.updateStatus(id, status);
  }
}

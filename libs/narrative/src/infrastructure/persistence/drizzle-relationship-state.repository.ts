import { Injectable } from '@nestjs/common';
import { DrizzleDatabase } from '@storywarden/core/database';
import { RelationshipState } from '../../domain/relationship-state';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';
import {
  RelationshipStateRepository,
  type RelationshipNaturalKey
} from '../../application/ports/relationship-state.repository';
import { RelationshipStateCommands } from './drizzle-relationship-state-repository/commands';
import { RelationshipStateQueries } from './drizzle-relationship-state-repository/queries';
import { relationshipDataOf } from './drizzle-relationship-state-repository/rows';

/**
 * The relationships in the `relationship_states` table, on the Drizzle client `DatabaseModule`
 * provides.
 */
@Injectable()
export class DrizzleRelationshipStateRepository extends RelationshipStateRepository {
  private readonly queries: RelationshipStateQueries;
  private readonly commands: RelationshipStateCommands;

  constructor(database: DrizzleDatabase) {
    super();
    this.queries = new RelationshipStateQueries(database.db);
    this.commands = new RelationshipStateCommands(database.db);
  }

  override get(id: string): RelationshipStateRow | null {
    return this.queries.get(id);
  }

  override listByCampaign(campaignId: string): RelationshipStateRow[] {
    return this.queries.listByCampaign(campaignId);
  }

  override load(id: string): RelationshipState | null {
    const row = this.queries.get(id);

    return row && RelationshipState.restore(relationshipDataOf(row));
  }

  override loadActiveByNaturalKey(key: RelationshipNaturalKey): RelationshipState | null {
    const row = this.queries.getActiveByNaturalKey(key);

    return row && RelationshipState.restore(relationshipDataOf(row));
  }

  override add(relationship: RelationshipState): void {
    this.commands.add(relationship);
  }

  override save(relationship: RelationshipState): void {
    this.commands.save(relationship);
  }
}

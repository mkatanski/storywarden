import type { GameDb } from '#infra/db/database.js';
import {
  updateRelationshipStatePromotion,
  updateRelationshipStateStatus,
  upsertRelationshipState,
  type UpsertRelationshipStateInput
} from './relationship-state-repository/commands.js';
import {
  getRelationshipState,
  listRelationshipStatesByCampaign,
  prepareRelationshipStateLookups
} from './relationship-state-repository/queries.js';
import type { NarrativePromotion } from './relationship-state-repository/rows.js';

export type {
  NarrativePromotion,
  RelationshipStateRow
} from './relationship-state-repository/rows.js';

export function createRelationshipStateRepository(db: GameDb) {
  const lookups = prepareRelationshipStateLookups(db);

  return {
    upsert(input: UpsertRelationshipStateInput) {
      return upsertRelationshipState(db, lookups, input);
    },
    get(id: string) {
      return getRelationshipState(lookups, id);
    },
    listByCampaign(campaignId: string) {
      return listRelationshipStatesByCampaign(lookups, campaignId);
    },
    updatePromotion(id: string, promotion: NarrativePromotion) {
      updateRelationshipStatePromotion(db, id, promotion);
    },
    updateStatus(id: string, status: 'active' | 'retired' | 'superseded') {
      updateRelationshipStateStatus(db, id, status);
    }
  };
}

import type { GameDb } from '../database.js';
import {
  seedPolicyVersionForCampaign,
  syncActivePolicyVersion,
  type SetActivePolicyInput,
  type SyncActivePolicyVersionInput
} from './campaign/active-policy.js';
import { createCampaign, ensureCampaign, type CampaignInput } from './campaign/commands.js';
import { getCampaign, listCampaigns } from './campaign/queries.js';
import type { CampaignRecord } from './campaign/rows.js';

export function createCampaignRepository(db: GameDb) {
  const syncActivePolicyVersionTransaction = db.transaction(
    (input: SyncActivePolicyVersionInput) => {
      syncActivePolicyVersion(db, input);
    }
  );

  // Seeding calls the sync transaction, which nests as a savepoint.
  const seedPolicyVersionTransaction = db.transaction((campaignId: string) => {
    seedPolicyVersionForCampaign(db, campaignId, syncActivePolicyVersionTransaction);
  });

  const setActivePolicyTransaction = db.transaction((input: SetActivePolicyInput) => {
    syncActivePolicyVersionTransaction(input);
  });

  return {
    ensure(input: CampaignInput) {
      return ensureCampaign(db, input, seedPolicyVersionTransaction);
    },
    create(input: CampaignInput) {
      return createCampaign(db, input, seedPolicyVersionTransaction);
    },
    get(id: string): CampaignRecord | null {
      return getCampaign(db, id);
    },
    list(): CampaignRecord[] {
      return listCampaigns(db);
    },
    setActivePolicy(input: SetActivePolicyInput) {
      setActivePolicyTransaction(input);
    }
  };
}

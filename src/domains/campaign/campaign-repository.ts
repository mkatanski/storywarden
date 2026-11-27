import type { GameDb } from '#infra/db/database.js';
import {
  prepareActivePolicyLookups,
  seedPolicyVersionForCampaign,
  syncActivePolicyVersion,
  type SetActivePolicyInput,
  type SyncActivePolicyVersionInput
} from './campaign-repository/active-policy.js';
import {
  createCampaign,
  ensureCampaign,
  type CampaignInput
} from './campaign-repository/commands.js';
import { prepareCampaignQueries } from './campaign-repository/queries.js';
import type { CampaignRecord } from './campaign-repository/rows.js';

export function createCampaignRepository(db: GameDb) {
  const queries = prepareCampaignQueries(db);
  const policyLookups = prepareActivePolicyLookups(db);
  const syncActivePolicyVersionTransaction = db.transaction(
    (input: SyncActivePolicyVersionInput) => {
      syncActivePolicyVersion(db, policyLookups, input);
    }
  );

  // Seeding calls the sync transaction, which nests as a savepoint.
  const seedPolicyVersionTransaction = db.transaction((campaignId: string) => {
    seedPolicyVersionForCampaign(db, policyLookups, campaignId, syncActivePolicyVersionTransaction);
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
      return queries.getCampaign(id);
    },
    list(): CampaignRecord[] {
      return queries.listCampaigns();
    },
    setActivePolicy(input: SetActivePolicyInput) {
      setActivePolicyTransaction(input);
    }
  };
}

import type { GameDb } from '../database.js';
import {
  activatePolicyVersion,
  preparePolicyVersionLookups,
  upsertActivePolicyVersion,
  upsertInactivePolicyVersion,
  type ActivatePolicyVersionInput,
  type UpsertInactivePolicyVersionInput,
  type UpsertPolicyVersionInput
} from './policy-version/commands.js';
import { preparePolicyVersionQueries } from './policy-version/queries.js';

export type { PolicyVersionStatus } from './policy-version/rows.js';

export function createPolicyVersionRepository(db: GameDb) {
  const queries = preparePolicyVersionQueries(db);
  const lookups = preparePolicyVersionLookups(db);
  const upsertActiveTransaction = db.transaction((input: UpsertPolicyVersionInput) => {
    upsertActivePolicyVersion(db, input);
  });

  const activateVersionTransaction = db.transaction((input: ActivatePolicyVersionInput) => {
    activatePolicyVersion(db, lookups, input);
  });

  const upsertInactiveTransaction = db.transaction((input: UpsertInactivePolicyVersionInput) => {
    upsertInactivePolicyVersion(db, lookups, input);
  });

  return {
    upsert(input: UpsertPolicyVersionInput) {
      if (input.status === 'active') {
        upsertActiveTransaction(input);
        return;
      }

      const { status, ...rest } = input;
      upsertInactiveTransaction({
        ...rest,
        status
      });
    },
    activate(input: ActivatePolicyVersionInput) {
      activateVersionTransaction(input);
    },
    listByCampaign(campaignId: string) {
      return queries.listPolicyVersionsByCampaign(campaignId);
    }
  };
}

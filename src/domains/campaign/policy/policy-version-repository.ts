import type { GameDb } from '#infra/db/database.js';
import {
  activatePolicyVersion,
  preparePolicyVersionLookups,
  upsertActivePolicyVersion,
  upsertInactivePolicyVersion,
  type ActivatePolicyVersionInput,
  type UpsertInactivePolicyVersionInput,
  type UpsertPolicyVersionInput
} from './policy-version-repository/commands.js';
import { preparePolicyVersionQueries } from './policy-version-repository/queries.js';

export type { PolicyVersionStatus } from './policy-version-repository/rows.js';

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

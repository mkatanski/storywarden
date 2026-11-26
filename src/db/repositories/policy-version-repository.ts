import type { GameDb } from '../database.js';
import {
  activatePolicyVersion,
  upsertActivePolicyVersion,
  upsertInactivePolicyVersion,
  type ActivatePolicyVersionInput,
  type UpsertInactivePolicyVersionInput,
  type UpsertPolicyVersionInput
} from './policy-version/commands.js';
import { listPolicyVersionsByCampaign } from './policy-version/queries.js';

export type { PolicyVersionStatus } from './policy-version/rows.js';

export function createPolicyVersionRepository(db: GameDb) {
  const upsertActiveTransaction = db.transaction((input: UpsertPolicyVersionInput) => {
    upsertActivePolicyVersion(db, input);
  });

  const activateVersionTransaction = db.transaction((input: ActivatePolicyVersionInput) => {
    activatePolicyVersion(db, input);
  });

  const upsertInactiveTransaction = db.transaction((input: UpsertInactivePolicyVersionInput) => {
    upsertInactivePolicyVersion(db, input);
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
      return listPolicyVersionsByCampaign(db, campaignId);
    }
  };
}

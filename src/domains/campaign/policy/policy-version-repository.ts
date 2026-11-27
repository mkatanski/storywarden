import { runInTransaction, type GameDb } from '#infra/db/database.js';
import {
  PolicyVersionCommands,
  type ActivatePolicyVersionInput,
  type UpsertPolicyVersionInput
} from './policy-version-repository/commands.js';
import { PolicyVersionQueries } from './policy-version-repository/queries.js';
import type { PolicyVersionRow } from './policy-version-repository/rows.js';

export type {
  ActivatePolicyVersionInput,
  UpsertPolicyVersionInput
} from './policy-version-repository/commands.js';
export type { PolicyVersionRow, PolicyVersionStatus } from './policy-version-repository/rows.js';

/**
 * The lifecycle of each campaign's policy versions: draft, active or superseded. At most one
 * version of a campaign is active, and `campaigns.active_policy_version` points at it.
 */
export interface PolicyVersionRepository {
  /**
   * An active row supersedes the others and points the campaign at it. A draft or superseded
   * row may not demote the campaign's active version.
   */
  upsert(input: UpsertPolicyVersionInput): void;
  /** Activates an existing version and supersedes the others. */
  activate(input: ActivatePolicyVersionInput): void;
  /** Oldest version first. */
  listByCampaign(campaignId: string): PolicyVersionRow[];
}

export class SqlitePolicyVersionRepository implements PolicyVersionRepository {
  private readonly queries: PolicyVersionQueries;
  private readonly commands: PolicyVersionCommands;

  constructor(private readonly db: GameDb) {
    this.queries = new PolicyVersionQueries(db);
    this.commands = new PolicyVersionCommands(db);
  }

  upsert(input: UpsertPolicyVersionInput): void {
    if (input.status === 'active') {
      runInTransaction(this.db, () => {
        this.commands.upsertActive(input);
      });
      return;
    }

    const { status, ...rest } = input;
    const inactive = { ...rest, status };

    runInTransaction(this.db, () => {
      this.commands.upsertInactive(inactive);
    });
  }

  activate(input: ActivatePolicyVersionInput): void {
    runInTransaction(this.db, () => {
      this.commands.activate(input);
    });
  }

  listByCampaign(campaignId: string): PolicyVersionRow[] {
    return this.queries.listByCampaign(campaignId);
  }
}

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createPolicyVersionRepository(db: GameDb): PolicyVersionRepository {
  return new SqlitePolicyVersionRepository(db);
}

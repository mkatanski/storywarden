import { runInTransaction, type GameDb } from '#infra/db/database.js';
import {
  ActivePolicyCommands,
  type SetActivePolicyInput
} from './campaign-repository/active-policy.js';
import { CampaignCommands, type CampaignInput } from './campaign-repository/commands.js';
import { CampaignQueries } from './campaign-repository/queries.js';
import type { CampaignRecord } from './campaign-repository/rows.js';

export type { SetActivePolicyInput } from './campaign-repository/active-policy.js';
export type { CampaignInput } from './campaign-repository/commands.js';
export type { CampaignRecord } from './campaign-repository/rows.js';

/**
 * The campaigns, each pinned to one system module version, with the policy version that is
 * active for it. Adding a campaign also seeds the lifecycle row of its active policy version.
 */
export interface CampaignRepository {
  /** Adds the campaign unless its id already exists, and returns the id. */
  ensure(input: CampaignInput): string;
  /** Adds a campaign under a new id, and returns the id. */
  create(input: CampaignInput): string;
  get(id: string): CampaignRecord | null;
  /** Newest first. */
  list(): CampaignRecord[];
  /** Makes an existing policy version the active one and sets the campaign's locale. */
  setActivePolicy(input: SetActivePolicyInput): void;
}

export class SqliteCampaignRepository implements CampaignRepository {
  private readonly queries: CampaignQueries;
  private readonly activePolicy: ActivePolicyCommands;
  private readonly commands: CampaignCommands;

  constructor(private readonly db: GameDb) {
    this.queries = new CampaignQueries(db);
    this.activePolicy = new ActivePolicyCommands(db);
    this.commands = new CampaignCommands(db);
  }

  ensure(input: CampaignInput): string {
    const id = this.commands.ensureCampaign(input);

    this.seedPolicyVersion(id);

    return id;
  }

  create(input: CampaignInput): string {
    const id = this.commands.createCampaign(input);

    this.seedPolicyVersion(id);

    return id;
  }

  get(id: string): CampaignRecord | null {
    return this.queries.get(id);
  }

  list(): CampaignRecord[] {
    return this.queries.list();
  }

  setActivePolicy(input: SetActivePolicyInput): void {
    runInTransaction(this.db, () => {
      this.activePolicy.syncActivePolicyVersion(input);
    });
  }

  /**
   * The insert runs outside this transaction. The seed's sync opens its own transaction, which
   * nests as a savepoint.
   */
  private seedPolicyVersion(campaignId: string): void {
    runInTransaction(this.db, () => {
      this.activePolicy.seedPolicyVersion(campaignId);
    });
  }
}

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createCampaignRepository(db: GameDb): CampaignRepository {
  return new SqliteCampaignRepository(db);
}

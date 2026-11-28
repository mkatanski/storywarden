import { runInTransaction, type GameDb } from '@storywarden/core/database';
import {
  ActivePolicyCommands,
  type SetActivePolicyInput
} from './sqlite-campaign-repository/active-policy';
import { CampaignCommands, type CampaignInput } from './sqlite-campaign-repository/commands';
import { CampaignQueries } from './sqlite-campaign-repository/queries';
import type { CampaignRecord } from './sqlite-campaign-repository/rows';

export type { SetActivePolicyInput } from './sqlite-campaign-repository/active-policy';
export type { CampaignInput } from './sqlite-campaign-repository/commands';
export type { CampaignRecord } from './sqlite-campaign-repository/rows';

/**
 * The campaigns, each pinned to one system module version, with the policy version that is
 * active for it. Adding a campaign also seeds the lifecycle row of its active policy version, in
 * the same transaction.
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
    return this.insertWithPolicySeed(() => this.commands.ensureCampaign(input));
  }

  create(input: CampaignInput): string {
    return this.insertWithPolicySeed(() => this.commands.createCampaign(input));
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
   * Runs the campaign insert and the seed of its active policy version in one transaction, so a
   * failed seed leaves no campaign without an active policy version. The seed's sync opens its own
   * transaction, which nests as a savepoint.
   */
  private insertWithPolicySeed(insert: () => string): string {
    return runInTransaction(this.db, () => {
      const id = insert();

      this.activePolicy.seedPolicyVersion(id);

      return id;
    });
  }
}

import { Injectable } from '@nestjs/common';
import { DrizzleDatabase, runInTransaction, type DrizzleDb } from '@storywarden/core/database';
import { Campaign } from '../../domain/campaign';
import type { CampaignRecord } from '../../domain/campaign.types';
import {
  CampaignRepository,
  type CampaignInput,
  type SetActivePolicyInput
} from '../../application/ports/campaign.repository';
import { ActivePolicyCommands } from './drizzle-campaign-repository/active-policy';
import { CampaignCommands } from './drizzle-campaign-repository/commands';
import { CampaignQueries } from './drizzle-campaign-repository/queries';
import { PolicyVersionQueries } from './drizzle-policy-version-repository/queries';

/** The campaigns in the `campaigns` table, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleCampaignRepository extends CampaignRepository {
  private readonly db: DrizzleDb;
  private readonly queries: CampaignQueries;
  private readonly policyVersions: PolicyVersionQueries;
  private readonly activePolicy: ActivePolicyCommands;
  private readonly commands: CampaignCommands;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
    this.queries = new CampaignQueries(this.db);
    this.policyVersions = new PolicyVersionQueries(this.db);
    this.activePolicy = new ActivePolicyCommands(this.db);
    this.commands = new CampaignCommands(this.db);
  }

  override ensure(input: CampaignInput): string {
    return this.insertWithPolicySeed(() => this.commands.ensureCampaign(input));
  }

  override create(input: CampaignInput): string {
    return this.insertWithPolicySeed(() => this.commands.createCampaign(input));
  }

  override get(id: string): CampaignRecord | null {
    return this.queries.get(id);
  }

  override load(id: string): Campaign | null {
    const record = this.queries.get(id);

    return record && Campaign.restore(record, this.policyVersions.listByCampaign(id));
  }

  override list(): CampaignRecord[] {
    return this.queries.list();
  }

  override setActivePolicy(input: SetActivePolicyInput): void {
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

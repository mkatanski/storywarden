import { Injectable } from '@nestjs/common';
import { GameDatabase, runInTransaction, type GameDb } from '@storywarden/core/database';
import type { PolicyVersionRow } from '../../domain/policy/policy-version.types';
import {
  PolicyVersionRepository,
  type ActivatePolicyVersionInput,
  type UpsertPolicyVersionInput
} from '../../application/ports/policy-version.repository';
import { PolicyVersionCommands } from './sqlite-policy-version-repository/commands';
import { PolicyVersionQueries } from './sqlite-policy-version-repository/queries';

/**
 * The policy version lifecycle rows in the `campaign_policy_versions` table, on the connection
 * `DatabaseModule` provides.
 */
@Injectable()
export class SqlitePolicyVersionRepository extends PolicyVersionRepository {
  private readonly db: GameDb;
  private readonly queries: PolicyVersionQueries;
  private readonly commands: PolicyVersionCommands;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.queries = new PolicyVersionQueries(this.db);
    this.commands = new PolicyVersionCommands(this.db);
  }

  override upsert(input: UpsertPolicyVersionInput): void {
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

  override activate(input: ActivatePolicyVersionInput): void {
    runInTransaction(this.db, () => {
      this.commands.activate(input);
    });
  }

  override listByCampaign(campaignId: string): PolicyVersionRow[] {
    return this.queries.listByCampaign(campaignId);
  }
}

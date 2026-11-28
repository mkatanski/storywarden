import { afterEach, describe, expect, it } from 'vitest';
import {
  drizzleDatabaseOn,
  openTracedDatabase,
  type TracedDatabase
} from '@storywarden/core/testing';
import { DrizzleCampaignRepository } from './drizzle-campaign.repository';
import { DrizzlePolicyVersionRepository } from './drizzle-policy-version.repository';

// Pins where the campaign and policy version writes open and close their transactions, and which
// writes run inside them: a transaction that moves, splits or loses a savepoint changes the trace.
// Reads are left out of it, and each write is named by its verb, table, conflict clause and the
// columns it sets, so the trace does not depend on how the SQL is spelled.

/** Names a transaction statement or a write; `undefined` for a read. */
function describeStatement(statement: string): string | undefined {
  const text = statement.replace(/\s+/g, ' ').replaceAll('"', '').trim();
  const control = /^(BEGIN|COMMIT|SAVEPOINT|RELEASE|ROLLBACK TO|ROLLBACK)\b/i.exec(text);

  if (control) {
    return control[1].toUpperCase();
  }

  const insert = /^INSERT (OR \w+ )?INTO (\w+)/i.exec(text);

  if (insert) {
    const or = (insert.at(1) ?? '').toUpperCase();
    const conflict = /ON CONFLICT ?\([^)]*\) DO (NOTHING|UPDATE SET (.*))$/i.exec(text);
    const updated = conflict?.at(2);
    const onConflict = conflict
      ? updated === undefined
        ? ' ON CONFLICT DO NOTHING'
        : ` ON CONFLICT DO UPDATE SET ${setColumns(updated)}`
      : '';

    return `INSERT ${or}INTO ${insert[2]}${onConflict}`;
  }

  const update = /^UPDATE (\w+) SET (.*?) WHERE /i.exec(text);

  if (update) {
    return `UPDATE ${update[1]} SET ${setColumns(update[2])}`;
  }

  const remove = /^DELETE FROM (\w+)/i.exec(text);

  return remove ? `DELETE FROM ${remove[1]}` : undefined;
}

/**
 * The columns a `SET` clause assigns, sorted: SQLite reads every right-hand side from the row as
 * it was before the update, so their order carries no meaning, and Drizzle writes them in the
 * table's column order.
 */
function setColumns(assignments: string): string {
  return [...assignments.matchAll(/(?:^|, )(\w+) = /g)]
    .map((match) => match[1])
    .sort()
    .join(', ');
}

const openDatabases: TracedDatabase[] = [];

function openCampaigns() {
  const traced = openTracedDatabase();
  openDatabases.push(traced);
  const drizzle = drizzleDatabaseOn(traced.connection);

  return {
    connection: traced.connection,
    campaigns: new DrizzleCampaignRepository(drizzle),
    policyVersions: new DrizzlePolicyVersionRepository(drizzle),
    /** The transaction statements and writes since the last call, and starts a new trace. */
    trace: (): string[] =>
      traced.statements.splice(0).flatMap((statement) => describeStatement(statement) ?? [])
  };
}

afterEach(() => {
  for (const traced of openDatabases.splice(0)) {
    traced.connection.close();
  }
});

const campaign = {
  name: 'Ashfall',
  playMode: 'solo',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
} as const;

/** The seed's sync of the active policy version: a savepoint inside the insert's transaction. */
const SEED_SYNC = [
  'SAVEPOINT',
  'UPDATE campaign_policy_versions SET status',
  'UPDATE campaign_policy_versions SET activated_at, status',
  'UPDATE campaigns SET active_policy_version',
  'RELEASE'
];

describe('campaign and policy version transactions', () => {
  it('inserts a created campaign and seeds its policy version in one transaction', () => {
    const { campaigns, trace } = openCampaigns();

    campaigns.create(campaign);

    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO campaigns',
      'INSERT OR IGNORE INTO campaign_policy_versions',
      ...SEED_SYNC,
      'COMMIT'
    ]);
  });

  it('ensures a campaign and seeds its policy version in one transaction, again when it exists', () => {
    const { campaigns, trace } = openCampaigns();
    const ensured = [
      'BEGIN',
      'INSERT INTO campaigns ON CONFLICT DO NOTHING',
      'INSERT OR IGNORE INTO campaign_policy_versions',
      ...SEED_SYNC,
      'COMMIT'
    ];

    campaigns.ensure({ id: 'camp-1', ...campaign });
    expect(trace()).toEqual(ensured);

    campaigns.ensure({ id: 'camp-1', ...campaign });
    expect(trace()).toEqual(ensured);
  });

  it('rolls the campaign insert back with a seed that fails', () => {
    const { connection, campaigns, trace } = openCampaigns();

    campaigns.create(campaign);
    campaigns.ensure({ id: 'camp-1', ...campaign });
    trace();
    // A failing seed: the lifecycle row of the campaign's first version cannot be inserted.
    connection.exec(
      `CREATE TRIGGER fail_policy_seed BEFORE INSERT ON campaign_policy_versions
       BEGIN
         SELECT RAISE(ABORT, 'policy seed failed');
       END`
    );

    expect(() => campaigns.create(campaign)).toThrow('policy seed failed');
    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO campaigns',
      'INSERT OR IGNORE INTO campaign_policy_versions',
      'ROLLBACK'
    ]);
  });

  // `setActivePolicy` always sets the locale (`SetActivePolicyInput` requires it); the sync without
  // a locale runs only under the seed, which the create and ensure traces pin.
  it('runs the active policy sync as a savepoint inside the transaction of setActivePolicy', () => {
    const { campaigns, policyVersions, trace } = openCampaigns();
    const campaignId = campaigns.create(campaign);
    policyVersions.upsert({ campaignId, version: 2, status: 'draft' });
    trace();

    campaigns.setActivePolicy({ id: campaignId, activePolicyVersion: 2, locale: 'pl' });
    expect(trace()).toEqual([
      'BEGIN',
      'SAVEPOINT',
      'UPDATE campaign_policy_versions SET status',
      'UPDATE campaign_policy_versions SET activated_at, status',
      'UPDATE campaigns SET active_policy_version, locale',
      'RELEASE',
      'COMMIT'
    ]);
  });

  it('rolls back the sync savepoint and the transaction of setActivePolicy when the target is missing', () => {
    const { campaigns, trace } = openCampaigns();
    const campaignId = campaigns.create(campaign);
    trace();

    expect(() => {
      campaigns.setActivePolicy({ id: campaignId, activePolicyVersion: 2, locale: 'pl' });
    }).toThrow(`Cannot set active policy version 2 for campaign ${campaignId}`);
    expect(trace()).toEqual(['BEGIN', 'SAVEPOINT', 'ROLLBACK TO', 'RELEASE', 'ROLLBACK']);
  });

  it('upserts and activates each policy version in one transaction', () => {
    const { campaigns, policyVersions, trace } = openCampaigns();
    const campaignId = campaigns.create(campaign);
    trace();

    policyVersions.upsert({ campaignId, version: 2, status: 'draft' });
    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO campaign_policy_versions ON CONFLICT DO UPDATE SET activated_at, status',
      'COMMIT'
    ]);

    policyVersions.upsert({
      campaignId,
      version: 3,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });
    expect(trace()).toEqual([
      'BEGIN',
      'UPDATE campaign_policy_versions SET status',
      'INSERT INTO campaign_policy_versions ON CONFLICT DO UPDATE SET activated_at, status',
      'UPDATE campaigns SET active_policy_version',
      'COMMIT'
    ]);

    policyVersions.activate({ campaignId, version: 2, activatedAt: '2026-04-19T11:00:00.000Z' });
    expect(trace()).toEqual([
      'BEGIN',
      'UPDATE campaign_policy_versions SET status',
      'UPDATE campaign_policy_versions SET activated_at, status',
      'UPDATE campaigns SET active_policy_version',
      'COMMIT'
    ]);
  });
});

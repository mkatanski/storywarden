import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { openTracedDatabase } from '@storywarden/core/testing';
import type { SceneState } from '../../domain/scene.types';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { traceStatements } from '../../testing/statement-trace';
import { ActivatePolicyVersionCommand } from './activate-policy-version.command';
import { CreateCampaignCommand } from './create-campaign.command';
import { DraftPolicyVersionCommand } from './draft-policy-version.command';
import { EndSessionCommand } from './end-session.command';
import { EnsureCampaignCommand } from './ensure-campaign.command';
import { EnsureSessionCommand } from './ensure-session.command';
import { SaveCheckpointCommand } from './save-checkpoint.command';
import { StartSessionCommand } from './start-session.command';
import { UpdateRecapCommand } from './update-recap.command';
import { UpdateSceneCommand } from './update-scene.command';
import { WriteCampaignDraftCommand } from './write-campaign-draft.command';

// Pins the transaction of each campaigns command: every write of a command that writes more than
// once runs inside one `BEGIN` … `COMMIT`, so a write that fails rolls back the others, and a
// repository that opens its own transaction nests in it as a savepoint. A command with a single
// statement runs it without a transaction, except the end of a session, whose transaction also
// holds the read that decides whether it closes anything. The handler specs show what a failing
// write leaves.

afterEach(closeCampaigns);

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
const pin = system;

const ruins: SceneState = {
  locationId: 'ruins',
  title: 'Ruins',
  summary: 'Broken pillars.',
  activeNpcIds: [],
  openThreads: [],
  round: 0
};

/** The seed's sync of a campaign's active policy version, a savepoint in the campaign insert's. */
const SEED_SYNC = [
  'SAVEPOINT',
  'UPDATE campaign_policy_versions SET status',
  'UPDATE campaign_policy_versions SET activated_at, status',
  'UPDATE campaigns SET active_policy_version',
  'RELEASE'
];

/**
 * The campaigns context on a traced database, with one campaign, its first policy file and a
 * session of it; `trace()` returns the transaction statements and writes since its last call.
 */
async function openTracedCampaign() {
  const traced = openTracedDatabase();
  const fixture = await openCampaigns({ connection: traced.connection });
  const campaignId = fixture.campaigns.create({ name: 'Ashfall', playMode: 'solo', ...system });
  fixture.policyFiles.ensureDefault(campaignId, { locale: 'en', version: 1 });
  const sessionId = fixture.sessions.create({ campaignId, title: 'Session 1' });
  const campaign: CampaignContext = { campaignId, system };
  const session: SessionContext = { campaignId, system, sessionId };
  const trace = (): string[] => traceStatements(traced.statements.splice(0));

  trace();

  return { ...fixture, campaignId, sessionId, campaign, session, trace };
}

describe('the transactions of the campaign commands', () => {
  it('create a campaign: its row, its policy seed and its policy file in one transaction', async () => {
    const { commandBus, trace } = await openTracedCampaign();

    await commandBus.execute(new CreateCampaignCommand({ name: 'Ember', playMode: 'solo', pin }));

    expect(trace()).toEqual([
      'BEGIN',
      'SAVEPOINT',
      'INSERT INTO campaigns',
      'INSERT OR IGNORE INTO campaign_policy_versions',
      ...SEED_SYNC,
      'RELEASE',
      'COMMIT'
    ]);
  });

  it('ensure a campaign: its row, its policy seed and the file of a new one in one transaction', async () => {
    const { commandBus, trace } = await openTracedCampaign();
    const ensure = () =>
      commandBus.execute(
        new EnsureCampaignCommand({ id: 'camp-1', name: 'Ember', playMode: 'solo', pin })
      );
    const ensured = [
      'BEGIN',
      'SAVEPOINT',
      'INSERT INTO campaigns ON CONFLICT DO NOTHING',
      'INSERT OR IGNORE INTO campaign_policy_versions',
      ...SEED_SYNC,
      'RELEASE',
      'COMMIT'
    ];

    await ensure();
    expect(trace()).toEqual(ensured);

    await ensure();
    expect(trace()).toEqual(ensured);
  });

  it('draft a policy version: its lifecycle row, its policy_change entry and its file in one transaction', async () => {
    const { commandBus, session, trace } = await openTracedCampaign();

    await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none')
    );

    expect(trace()).toEqual([
      'BEGIN',
      'SAVEPOINT',
      'INSERT INTO campaign_policy_versions ON CONFLICT DO UPDATE SET activated_at, status',
      'RELEASE',
      'INSERT INTO event_log',
      'COMMIT'
    ]);
  });

  it('activate a policy version: its lifecycle rows, the campaign row and the policy_change entry in one transaction', async () => {
    const { commandBus, session, trace } = await openTracedCampaign();
    await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none')
    );
    trace();

    await commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'));

    // Each row is written once: the version supersedes the others, becomes active, and the
    // campaign takes its number and the locale of its policy in one update.
    expect(trace()).toEqual([
      'BEGIN',
      'SAVEPOINT',
      'UPDATE campaign_policy_versions SET status',
      'UPDATE campaign_policy_versions SET activated_at, status',
      'UPDATE campaigns SET active_policy_version, locale',
      'RELEASE',
      'INSERT INTO event_log',
      'COMMIT'
    ]);
  });

  it('start a session: its row and the recap and scene it carries over in one transaction', async () => {
    const { commandBus, sessions, campaign, sessionId, trace } = await openTracedCampaign();
    sessions.updateRecap(sessionId, 'They rested.');
    sessions.setSceneState(sessionId, ruins);
    trace();

    await commandBus.execute(new StartSessionCommand(campaign));
    expect(trace()).toEqual(['BEGIN', 'COMMIT']);

    sessions.close(sessionId);
    trace();

    await commandBus.execute(new StartSessionCommand(campaign));
    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO sessions',
      'UPDATE sessions SET recap',
      'INSERT INTO session_scene_state ON CONFLICT DO UPDATE SET scene_state_json',
      'COMMIT'
    ]);
  });

  it('ensure a session: its row and its default scene in one transaction', async () => {
    const { commandBus, sessions, campaign, sessionId, trace } = await openTracedCampaign();
    const ensure = () =>
      commandBus.execute(new EnsureSessionCommand(campaign, 'session-2', 'Current Session'));
    // A campaign has one open session at a time.
    sessions.close(sessionId);
    trace();

    await ensure();
    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO sessions ON CONFLICT DO NOTHING',
      'INSERT INTO session_scene_state ON CONFLICT DO UPDATE SET scene_state_json',
      'COMMIT'
    ]);

    await ensure();
    expect(trace()).toEqual(['BEGIN', 'COMMIT']);
  });

  it('update a scene: the scene and its scene_updated entry in one transaction', async () => {
    const { commandBus, session, trace } = await openTracedCampaign();

    await commandBus.execute(new UpdateSceneCommand(session, { title: 'Gate' }));

    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO session_scene_state ON CONFLICT DO UPDATE SET scene_state_json',
      'INSERT INTO event_log',
      'COMMIT'
    ]);
  });

  it('save a checkpoint: the checkpoint and its checkpoint_saved entry in one transaction', async () => {
    const { commandBus, session, trace } = await openTracedCampaign();

    await commandBus.execute(new SaveCheckpointCommand(session, 'camp'));

    expect(trace()).toEqual([
      'BEGIN',
      'INSERT INTO checkpoints',
      'INSERT INTO event_log',
      'COMMIT'
    ]);
  });

  it("end a session: the close and its caller's entry in one transaction, which reads the session too", async () => {
    const { commandBus, sessions, campaignId, session, trace } = await openTracedCampaign();
    const entry = {
      kind: 'session_ended_by_spec',
      payload: {},
      visibility: 'owner_audit'
    } as const;

    await commandBus.execute(new EndSessionCommand(session));
    expect(trace()).toEqual(['BEGIN', 'UPDATE sessions SET closed_at, status', 'COMMIT']);

    const other = { ...session, sessionId: sessions.create({ campaignId, title: 'Session 2' }) };
    trace();
    await commandBus.execute(new EndSessionCommand(other, entry));
    expect(trace()).toEqual([
      'BEGIN',
      'UPDATE sessions SET closed_at, status',
      'INSERT INTO event_log',
      'COMMIT'
    ]);

    // A session that ended already writes nothing.
    await commandBus.execute(new EndSessionCommand(other, entry));
    expect(trace()).toEqual(['BEGIN', 'COMMIT']);
  });

  it('update a recap and promote a draft with one statement each, without a transaction', async () => {
    const { commandBus, dataDir, campaignId, session, trace } = await openTracedCampaign();

    await commandBus.execute(
      new UpdateRecapCommand(session, { playerInput: 'We wait.', gmResponse: 'Dawn breaks.' })
    );
    expect(trace()).toEqual(['UPDATE sessions SET recap']);

    await commandBus.execute(
      new WriteCampaignDraftCommand({
        rootDir: path.join(dataDir, 'drafts'),
        draft: { slug: 'bell-of-tides', title: 'The Bell of Tides', synopsis: 'A ruined abbey.' },
        promoteToCampaignId: campaignId
      })
    );
    expect(trace()).toEqual(['INSERT INTO canon_entries']);
  });
});

import { CommandBus } from '@nestjs/cqrs';
import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { EventLogRepository } from '@storywarden/audit';
import {
  CampaignRepository,
  SaveCheckpointCommand,
  SessionRepository
} from '@storywarden/campaigns';
import {
  closeSessionFixtures,
  createSessionFixture,
  fixtureSession
} from '../../testing/session-runtime-fixture';
import { SessionStartup } from '../live-session/session-startup';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { ToolRegistries } from './tool-registries';

const rulesHits = z.object({ hits: z.array(z.object({ packId: z.string() })) });

afterEach(closeSessionFixtures);

describe('ToolRegistries', () => {
  it("saves the session's checkpoints through the save_checkpoint tool", async () => {
    const fixture = await createSessionFixture();
    const { app } = fixture;
    const dispatch = vi.spyOn(app.get(CommandBus), 'execute');
    const session = fixtureSession(fixture);
    const registry = app.get(ToolRegistries).create({ turnContextAvailable: true });

    await expect(
      registry.bind(session).execute('save_checkpoint', { label: 'camp' })
    ).resolves.toEqual({ checkpointId: expect.any(String) });
    expect(dispatch).toHaveBeenCalledWith(new SaveCheckpointCommand(session, 'camp'));
  });

  it('serves two sessions on two pins at once, each call reading and writing only its own session', async () => {
    const fixture = await createSessionFixture();
    const { app } = fixture;
    const pin = { systemModuleId: 'reference-adventure', systemModuleVersion: '0.1.0' };
    const otherCampaignId = app
      .get<CampaignRepository>(CampaignRepository)
      .create({ name: 'Other road', playMode: 'solo', ...pin });
    app
      .get<SessionRepository>(SessionRepository)
      .ensure({ id: 'session-2', campaignId: otherCampaignId, title: 'Other session' });
    const first = fixtureSession(fixture);
    const second = sessionContextOf(
      campaignContextOf({ id: otherCampaignId, ...pin }),
      'session-2',
      () => undefined
    );
    const startup = app.get(SessionStartup);

    await startup.run(first);
    await startup.run(second);

    // One registry of singleton tools serves both sessions; the calls interleave.
    const registry = app.get(ToolRegistries).create({ turnContextAvailable: true });
    const [firstLookup, secondLookup] = await Promise.all([
      registry.bind(first).execute('lookup_rules', { query: 'initiative' }),
      registry.bind(second).execute('lookup_rules', { query: 'vigilance' }),
      registry.bind(first).execute('update_scene_state', { title: 'First road' }),
      registry.bind(second).execute('update_scene_state', { title: 'Second road' })
    ]);
    const packIds = (result: unknown) => rulesHits.parse(result).hits.map((hit) => hit.packId);
    const eventLog = app.get<EventLogRepository>(EventLogRepository);
    const events = (sessionId: string) =>
      eventLog
        .listRecent(sessionId, 100)
        .filter((event) => event.kind === 'rules_lookup' || event.kind === 'scene_updated')
        .map((event) => ({ kind: event.kind, payload: event.payload }));

    expect(new Set(packIds(firstLookup))).toEqual(new Set(['example-fantasy@0.2.0']));
    expect(new Set(packIds(secondLookup))).toEqual(new Set(['reference-adventure@0.1.0']));
    expect(events('session-1')).toEqual([
      { kind: 'scene_updated', payload: expect.objectContaining({ title: 'First road' }) },
      { kind: 'rules_lookup', payload: { query: 'initiative' } }
    ]);
    expect(events('session-2')).toEqual([
      { kind: 'scene_updated', payload: expect.objectContaining({ title: 'Second road' }) },
      { kind: 'rules_lookup', payload: { query: 'vigilance' } }
    ]);
  });
});

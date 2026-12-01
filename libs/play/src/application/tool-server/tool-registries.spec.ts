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
  ApplyEffectCommand,
  CharacterRepository,
  RuntimeSubjectEffectRepository
} from '@storywarden/characters';
import { seedEncounterEntity } from '@storywarden/characters/testing';
import { GameDatabase } from '@storywarden/core/database';
import {
  closeSessionFixtures,
  createSessionFixture,
  fixtureSession,
  SESSION_ID
} from '../../testing/session-runtime-fixture';
import { SessionStartup } from '../live-session/session-startup';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { ToolRegistries } from './tool-registries';

const rulesHits = z.object({ hits: z.array(z.object({ packId: z.string() })) });
const storedDuration = z.object({ remaining: z.number() });

afterEach(closeSessionFixtures);

/**
 * The session of a campaign on `reference-adventure@0.1.0`, with a turn in progress: its tool
 * registry, `seedEntity`, which instantiates an encounter entity of the session into an encounter,
 * `applyEffect`, which applies an effect to one, and `activeEffects`, an entity's active effects
 * with the duration each has left.
 */
async function openReferenceAdventureSession() {
  const fixture = await createSessionFixture('reference-adventure', '0.1.0');
  const { app, turn } = fixture;
  const session = fixtureSession(fixture, () => ({ turnId: turn.id, policyVersionId: 1 }));
  const db = app.get<GameDatabase>(GameDatabase).connection;
  const effects = app.get<RuntimeSubjectEffectRepository>(RuntimeSubjectEffectRepository);

  return {
    registry: app.get(ToolRegistries).create({ turnContextAvailable: true }).bind(session),
    seedEntity: (id: string, encounterId: string) => {
      seedEncounterEntity(db, { sessionId: SESSION_ID, id, encounterId });
    },
    applyEffect: async (id: string, effectId: string) => {
      await app.get(CommandBus).execute(
        new ApplyEffectCommand(session, {
          subject: { kind: 'encounter_entity', id },
          effectId,
          reasonCode: 'spec'
        })
      );
    },
    activeEffects: (id: string) =>
      effects.listActiveBySubject({ kind: 'encounter_entity', id }).map((row) => ({
        effectId: row.effectId,
        remaining: storedDuration.parse(JSON.parse(row.durationJson)).remaining
      }))
  };
}

/** `start_combat`'s input for the encounter `enc_1` with the encounter entity `wolf_1` alone. */
function wolfCombat(counterKey: string) {
  return {
    encounterId: 'enc_1',
    counterKey,
    combatants: [
      {
        combatantId: 'wolf_1',
        displayName: 'Wolf',
        subject: { kind: 'encounter_entity', id: 'wolf_1' }
      }
    ],
    initiativeOrder: [{ combatantId: 'wolf_1', rank: 1 }],
    activeCombatantId: 'wolf_1'
  };
}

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

  it('expires elapsed-time effects only on scoped characters when time advances', async () => {
    // reference-adventure@0.1.0 defines signal_mark, an effect that lasts 30 elapsed minutes.
    const fixture = await createSessionFixture('reference-adventure', '0.1.0');
    const { app, campaignId, turn } = fixture;
    const characters = app.get<CharacterRepository>(CharacterRepository);
    const effects = app.get<RuntimeSubjectEffectRepository>(RuntimeSubjectEffectRepository);
    const seedMarkedCharacter = (id: string, systemModuleVersion: string) => {
      characters.upsert({
        id,
        campaignId,
        systemModuleId: 'reference-adventure',
        systemModuleVersion,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {}
      });
      // Stored directly: the old pin's character is out of the campaign's scope for the commands.
      effects.create({
        id: `signal_mark_${id}`,
        subject: { kind: 'character', id },
        effectId: 'signal_mark',
        status: 'active',
        visibility: 'owner_audit',
        durationJson: JSON.stringify({ kind: 'elapsed_time', unit: 'minute', remaining: 30 }),
        stateJson: JSON.stringify({}),
        appliedAt: '2026-04-19T10:00:00.000Z'
      });
    };
    const activeEffectCount = (id: string) =>
      effects.listActiveBySubject({ kind: 'character', id }).length;

    seedMarkedCharacter('pc-current', '0.1.0');
    seedMarkedCharacter('pc-old', '0.0.9');

    const registry = app
      .get(ToolRegistries)
      .create({ turnContextAvailable: true })
      .bind(fixtureSession(fixture, () => ({ turnId: turn.id, policyVersionId: 1 })));

    await registry.execute('advance_time', { unit: 'minute', amount: 30 });

    expect(activeEffectCount('pc-current')).toBe(0);
    expect(activeEffectCount('pc-old')).toBe(1);
  });

  it("counts an encounter entity's effects down and expires them as its encounter's rounds advance", async () => {
    // reference-adventure@0.1.0 defines watchful_focus, which lasts two steps of the `exchange`
    // counter. `wolf_1` fights in `enc_1`; `wolf_2` waits in an encounter no combat started.
    const { registry, seedEntity, applyEffect, activeEffects } =
      await openReferenceAdventureSession();
    seedEntity('wolf_1', 'enc_1');
    seedEntity('wolf_2', 'enc_2');
    await registry.execute('start_combat', wolfCombat('exchange'));
    await applyEffect('wolf_1', 'watchful_focus');
    await applyEffect('wolf_2', 'watchful_focus');
    const advanceExchange = { encounterId: 'enc_1', counterKey: 'exchange', amount: 1 };

    await registry.execute('advance_round', advanceExchange);

    expect(activeEffects('wolf_1')).toEqual([{ effectId: 'watchful_focus', remaining: 1 }]);

    await registry.execute('advance_round', advanceExchange);

    expect(activeEffects('wolf_1')).toEqual([]);
    // A round reaches only the combatants of its encounter.
    expect(activeEffects('wolf_2')).toEqual([{ effectId: 'watchful_focus', remaining: 2 }]);
  });

  it("counts elapsed-time effects down and expires them on the session's encounter entities, in combat or out of it", async () => {
    // reference-adventure@0.1.0 defines signal_mark, which lasts 30 elapsed minutes. `wolf_1`
    // fights in `enc_1`; `wolf_2` waits in an encounter no combat started.
    const { registry, seedEntity, applyEffect, activeEffects } =
      await openReferenceAdventureSession();
    seedEntity('wolf_1', 'enc_1');
    seedEntity('wolf_2', 'enc_2');
    await registry.execute('start_combat', wolfCombat('round'));
    await applyEffect('wolf_1', 'signal_mark');
    await applyEffect('wolf_2', 'signal_mark');

    await registry.execute('advance_time', { unit: 'minute', amount: 20 });

    expect([activeEffects('wolf_1'), activeEffects('wolf_2')]).toEqual([
      [{ effectId: 'signal_mark', remaining: 10 }],
      [{ effectId: 'signal_mark', remaining: 10 }]
    ]);

    await registry.execute('advance_time', { unit: 'minute', amount: 10 });

    expect([activeEffects('wolf_1'), activeEffects('wolf_2')]).toEqual([[], []]);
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

import { CommandBus } from '@nestjs/cqrs';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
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
import { ToolRegistries } from './tool-registries';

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

describe('ToolRegistries as time and rounds pass', () => {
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
    // Applied once combat started: `start_combat` records round 1 as a round advance, which
    // would already count the effect down once.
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
});

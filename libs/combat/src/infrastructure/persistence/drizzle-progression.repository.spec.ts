import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { seedCampaign, seedSession, drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { DrizzleProgressionRepository } from './drizzle-progression.repository';
import { DrizzleCombatStateRepository } from './drizzle-combat-state.repository';
import { StaleCombatSessionError } from '../../domain/stale-combat-session.error';

describe('progression and combat state repositories', () => {
  it('stores session-local progression sequences and combat read models', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = drizzleDatabaseOn(db);

    const turns = new DrizzleTurnRepository(database);
    const progression = new DrizzleProgressionRepository(database);
    const combatState = new DrizzleCombatStateRepository(database);

    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const sessionId = seedSession(db, {
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const records = progression.appendBatch({
      sessionId,
      afterSequence: 0,
      originTurnId: turn.id,
      originPolicyVersionId: 1,
      records: [
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'combat_started',
          payload: { encounterId: 'enc_1' }
        },
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'round_advanced',
          payload: {
            counterKey: 'round',
            amount: 1
          }
        }
      ]
    });

    combatState.upsertSession({
      sessionId,
      activeEncounterId: 'enc_1',
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: records.at(-1)?.sequence ?? 0
    });
    combatState.addElapsed({
      scopeType: 'session',
      scopeId: sessionId,
      unit: 'minute',
      amount: 10
    });
    combatState.setCounter({
      scopeType: 'encounter',
      scopeId: 'enc_1',
      counterKey: 'round',
      value: 1
    });

    expect(records.map((record) => record.sequence)).toEqual([1, 2]);
    expect(records.map((record) => record.createdAt)).toEqual(
      progression.listBySession(sessionId).map((record) => record.createdAt)
    );
    expect(records[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(progression.listBySession(sessionId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'combat_started',
          originTurnId: turn.id
        }),
        expect.objectContaining({
          kind: 'round_advanced',
          originPolicyVersionId: 1
        })
      ])
    );
    expect(combatState.getSession(sessionId)).toEqual({
      sessionId,
      activeEncounterId: 'enc_1',
      activeTravelStateId: null,
      activeRestStateId: null,
      lastProgressionSequence: 2
    });
    expect(
      combatState.getElapsed({
        scopeType: 'session',
        scopeId: sessionId,
        unit: 'minute'
      })
    ).toEqual({
      scopeType: 'session',
      scopeId: sessionId,
      unit: 'minute',
      totalAmount: 10
    });
    expect(
      combatState.getCounter({
        scopeType: 'encounter',
        scopeId: 'enc_1',
        counterKey: 'round'
      })
    ).toEqual({
      scopeType: 'encounter',
      scopeId: 'enc_1',
      counterKey: 'round',
      value: 1
    });
  });

  it('appends only a batch that follows the last record of its session, and stores nothing of a stale one', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const progression = new DrizzleProgressionRepository(database);
    const campaignId = seedCampaign(db);
    const sessionId = seedSession(db, { campaignId });
    const turn = new DrizzleTurnRepository(database).start({ sessionId, policyVersionId: 1 });
    const advanceTime = (afterSequence: number) =>
      progression.appendBatch({
        sessionId,
        afterSequence,
        originTurnId: turn.id,
        originPolicyVersionId: 1,
        records: [
          {
            scopeType: 'session',
            scopeId: sessionId,
            kind: 'time_advanced',
            payload: { unit: 'minute', amount: 1 }
          }
        ]
      });

    advanceTime(0);

    expect(() => advanceTime(0)).toThrow(new StaleCombatSessionError(sessionId, 0, 1));
    expect(() => advanceTime(2)).toThrow(
      `Combat of session ${sessionId} changed after it was loaded (loaded at progression sequence 2, stored at 1); nothing was saved, so the command can be retried`
    );
    expect(advanceTime(1).map((record) => record.sequence)).toEqual([2]);
    expect(progression.listBySession(sessionId).map((record) => record.sequence)).toEqual([1, 2]);
  });

  it("never writes over another session's encounter, travel or rest of the same id", () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const combatState = new DrizzleCombatStateRepository(drizzleDatabaseOn(db));
    const ownerId = seedSession(db, { campaignId: seedCampaign(db) });
    const otherId = seedSession(db, { campaignId: seedCampaign(db) });
    const encounter = {
      encounterId: 'enc_1',
      sessionId: ownerId,
      status: 'active' as const,
      activeCombatantId: null,
      activeTurnNumber: 0,
      initiativeOrderVersion: null
    };
    const travel = {
      travelStateId: 'travel_1',
      sessionId: ownerId,
      paceId: 'steady',
      status: 'active' as const,
      metadataJson: '{}'
    };
    const rest = {
      restStateId: 'rest_1',
      sessionId: ownerId,
      restKindId: 'breather',
      status: 'in_progress' as const,
      metadataJson: '{}'
    };

    combatState.upsertEncounter(encounter);
    combatState.upsertTravelState(travel);
    combatState.upsertRestState(rest);
    combatState.upsertEncounter({ ...encounter, sessionId: otherId, status: 'ended' });
    combatState.upsertTravelState({ ...travel, sessionId: otherId, paceId: 'cautious' });
    combatState.upsertRestState({ ...rest, sessionId: otherId, status: 'completed' });

    expect(combatState.getEncounter('enc_1')).toEqual(encounter);
    expect(combatState.getTravelState('travel_1')).toEqual(travel);
    expect(combatState.getRestState('rest_1')).toEqual(rest);

    combatState.upsertTravelState({ ...travel, paceId: 'cautious' });

    expect(combatState.getTravelState('travel_1')).toEqual({ ...travel, paceId: 'cautious' });
    expect(combatState.getRestState('rest_9')).toBeNull();
  });

  it('writes one combatant of a roster in place, keeping its action slots and the others', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const combatState = new DrizzleCombatStateRepository(drizzleDatabaseOn(db));
    const sessionId = seedSession(db, { campaignId: seedCampaign(db) });
    const combatant = (combatantId: string) => ({
      combatantId,
      subject: { kind: 'encounter_entity' as const, id: combatantId },
      displayName: combatantId,
      sideKey: null,
      participationStatus: 'active' as const,
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    });

    combatState.upsertEncounter({
      encounterId: 'enc_1',
      sessionId,
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 0,
      initiativeOrderVersion: null
    });
    combatState.upsertCombatant('enc_1', combatant('hero'));
    combatState.upsertCombatant('enc_1', combatant('wolf'));
    combatState.replaceCombatantSlots('enc_1', 'hero', [{ slotKey: 'main', state: 'open' }]);
    combatState.upsertCombatant('enc_1', {
      ...combatant('hero'),
      participationStatus: 'removed',
      initiativeRank: 2
    });

    expect(combatState.listEncounterCombatants('enc_1')).toEqual([
      { ...combatant('wolf'), encounterId: 'enc_1' },
      {
        ...combatant('hero'),
        encounterId: 'enc_1',
        participationStatus: 'removed',
        initiativeRank: 2
      }
    ]);
    expect(combatState.listCombatantSlots('enc_1', 'hero')).toEqual([
      { slotKey: 'main', state: 'open' }
    ]);
  });

  it("lists the elapsed time and counters of the session's scopes in scope order", () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const combatState = new DrizzleCombatStateRepository(drizzleDatabaseOn(db));
    const combatant = (combatantId: string) => ({
      combatantId,
      subject: { kind: 'encounter_entity' as const, id: combatantId },
      displayName: combatantId,
      sideKey: null,
      participationStatus: 'active' as const,
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    });
    // Two campaigns with one session each, an encounter with one combatant in each session, and a
    // character in each campaign: only the first campaign's scopes belong to `sessionId`.
    const scopesOf = (campaignId: string, suffix: string) => {
      const sessionId = seedSession(db, { campaignId, title: `Session ${suffix}` });

      db.prepare(
        `INSERT INTO runtime_characters (
           id, campaign_id, system_module_id, system_module_version, kind, sheet_version,
           module_sheet_json
         ) VALUES (?, ?, 'example-fantasy', '0.2.0', 'player', 1, '{}')`
      ).run(`pc_${suffix}`, campaignId);
      combatState.upsertEncounter({
        encounterId: `enc_${suffix}`,
        sessionId,
        status: 'active',
        activeCombatantId: null,
        activeTurnNumber: 1,
        initiativeOrderVersion: null
      });
      combatState.replaceCombatants(`enc_${suffix}`, [combatant(`wolf_${suffix}`)]);

      return {
        sessionId,
        scopes: [
          { scopeType: 'session' as const, scopeId: sessionId },
          { scopeType: 'encounter' as const, scopeId: `enc_${suffix}` },
          { scopeType: 'combatant' as const, scopeId: `wolf_${suffix}` },
          { scopeType: 'character' as const, scopeId: `pc_${suffix}` }
        ]
      };
    };
    const own = scopesOf(seedCampaign(db), 'a');
    const other = scopesOf(seedCampaign(db), 'b');
    const { sessionId } = own;

    for (const scope of [...own.scopes, ...other.scopes]) {
      combatState.addElapsed({ ...scope, unit: 'minute', amount: 10 });
      combatState.setCounter({ ...scope, counterKey: 'round', value: 2 });
    }

    combatState.addElapsed({ scopeType: 'session', scopeId: sessionId, unit: 'hour', amount: 1 });
    combatState.addElapsed({ scopeType: 'session', scopeId: sessionId, unit: 'minute', amount: 5 });

    expect(combatState.listElapsedBySession(sessionId)).toEqual([
      { scopeType: 'character', scopeId: 'pc_a', unit: 'minute', totalAmount: 10 },
      { scopeType: 'combatant', scopeId: 'wolf_a', unit: 'minute', totalAmount: 10 },
      { scopeType: 'encounter', scopeId: 'enc_a', unit: 'minute', totalAmount: 10 },
      { scopeType: 'session', scopeId: sessionId, unit: 'hour', totalAmount: 1 },
      { scopeType: 'session', scopeId: sessionId, unit: 'minute', totalAmount: 15 }
    ]);
    expect(combatState.listCountersBySession(sessionId)).toEqual([
      { scopeType: 'character', scopeId: 'pc_a', counterKey: 'round', value: 2 },
      { scopeType: 'combatant', scopeId: 'wolf_a', counterKey: 'round', value: 2 },
      { scopeType: 'encounter', scopeId: 'enc_a', counterKey: 'round', value: 2 },
      { scopeType: 'session', scopeId: sessionId, counterKey: 'round', value: 2 }
    ]);
  });

  it('replaces a roster by deleting only the combatants that leave, with their action slots', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = drizzleDatabaseOn(db);

    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = seedSession(db, { campaignId, title: 'Session 1' });
    const combatState = new DrizzleCombatStateRepository(database);
    const combatant = (combatantId: string) => ({
      combatantId,
      subject: { kind: 'encounter_entity' as const, id: combatantId },
      displayName: combatantId,
      sideKey: null,
      participationStatus: 'active' as const,
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    });
    const encounter = {
      encounterId: 'enc_1',
      sessionId,
      status: 'active' as const,
      activeCombatantId: null,
      activeTurnNumber: 1,
      initiativeOrderVersion: null
    };

    combatState.upsertEncounter(encounter);
    combatState.replaceCombatants('enc_1', [combatant('hero'), combatant('wolf')]);
    combatState.replaceCombatantSlots('enc_1', 'hero', [{ slotKey: 'main', state: 'consumed' }]);
    combatState.replaceCombatantSlots('enc_1', 'wolf', [{ slotKey: 'main', state: 'open' }]);
    combatState.upsertEncounter({ ...encounter, activeCombatantId: 'hero' });

    // Outside a transaction, so the active combatant's deferred key is checked at each statement.
    combatState.replaceCombatants('enc_1', [{ ...combatant('hero'), initiativeRank: 1 }]);

    expect(combatState.listEncounterCombatants('enc_1')).toEqual([
      { ...combatant('hero'), encounterId: 'enc_1', initiativeRank: 1 }
    ]);
    expect(combatState.listCombatantSlots('enc_1', 'hero')).toEqual([
      { slotKey: 'main', state: 'consumed' }
    ]);
    expect(combatState.listCombatantSlots('enc_1', 'wolf')).toEqual([]);
  });

  it('refuses a roster that names a combatant id twice, and leaves the roster as it was', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = drizzleDatabaseOn(db);

    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = seedSession(db, { campaignId, title: 'Session 1' });
    const combatState = new DrizzleCombatStateRepository(database);
    const combatant = (combatantId: string, participationStatus: 'active' | 'removed') => ({
      combatantId,
      subject: { kind: 'encounter_entity' as const, id: combatantId },
      displayName: combatantId,
      sideKey: null,
      participationStatus,
      initiativeRank: null,
      initiativeScore: null,
      tieBreaker: null
    });

    combatState.upsertEncounter({
      encounterId: 'enc_1',
      sessionId,
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 1,
      initiativeOrderVersion: null
    });
    combatState.replaceCombatants('enc_1', [
      combatant('hero', 'removed'),
      combatant('wolf', 'active')
    ]);
    combatState.replaceCombatantSlots('enc_1', 'wolf', [{ slotKey: 'main', state: 'open' }]);

    // Appending a second `hero`, as a combatant_added record that bypassed the guards would.
    expect(() => {
      combatState.replaceCombatants('enc_1', [
        combatant('hero', 'removed'),
        combatant('wolf', 'active'),
        combatant('hero', 'active')
      ]);
    }).toThrow('Encounter enc_1 roster repeats the combatant id hero');
    expect(combatState.listEncounterCombatants('enc_1')).toEqual([
      { ...combatant('hero', 'removed'), encounterId: 'enc_1' },
      { ...combatant('wolf', 'active'), encounterId: 'enc_1' }
    ]);
    expect(combatState.listCombatantSlots('enc_1', 'wolf')).toEqual([
      { slotKey: 'main', state: 'open' }
    ]);
  });

  it('enforces encounter roster membership for active combatants and slot rows', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = drizzleDatabaseOn(db);

    const combatState = new DrizzleCombatStateRepository(database);
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const sessionId = seedSession(db, {
      campaignId,
      title: 'Session 1'
    });

    combatState.upsertEncounter({
      encounterId: 'enc_1',
      sessionId,
      status: 'active',
      activeCombatantId: null,
      activeTurnNumber: 0,
      initiativeOrderVersion: null
    });

    expect(() => {
      combatState.upsertEncounter({
        encounterId: 'enc_2',
        sessionId,
        status: 'active',
        activeCombatantId: 'ghost',
        activeTurnNumber: 1,
        initiativeOrderVersion: null
      });
    }).toThrow();

    expect(() => {
      combatState.replaceCombatantSlots('enc_1', 'ghost', [
        {
          slotKey: 'main',
          state: 'open'
        }
      ]);
    }).toThrow();
  });
});

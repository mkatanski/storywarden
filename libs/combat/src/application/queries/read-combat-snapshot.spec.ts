import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign, seedSession } from '@storywarden/core/testing';
import type { CombatDefinitionsDocument } from '../../domain/combat.types';
import { DrizzleCombatStateRepository } from '../../infrastructure/persistence/drizzle-combat-state.repository';
import { createCombatDefinitions } from '../../testing/combat-systems';
import { readCombatSnapshot } from './read-combat-snapshot';

describe('readCombatSnapshot', () => {
  it('uses canonical session pointers for active travel and rest snapshots', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const combatState = new DrizzleCombatStateRepository(drizzleDatabaseOn(db));
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = seedSession(db, {
      campaignId,
      title: 'Session 3'
    });

    combatState.upsertSession({
      sessionId,
      activeEncounterId: null,
      activeTravelStateId: 'travel_1',
      activeRestStateId: 'rest_1',
      lastProgressionSequence: 0
    });
    combatState.upsertTravelState({
      travelStateId: 'travel_1',
      sessionId,
      paceId: 'steady',
      status: 'active',
      metadataJson: '{}'
    });
    combatState.upsertTravelState({
      travelStateId: 'travel_2',
      sessionId,
      paceId: 'cautious',
      status: 'active',
      metadataJson: '{}'
    });
    combatState.upsertRestState({
      restStateId: 'rest_1',
      sessionId,
      restKindId: 'breather',
      status: 'in_progress',
      metadataJson: '{}'
    });
    combatState.upsertRestState({
      restStateId: 'rest_2',
      sessionId,
      restKindId: 'camp',
      status: 'in_progress',
      metadataJson: '{}'
    });

    const definitions: CombatDefinitionsDocument = createCombatDefinitions({
      restKinds: [
        { id: 'breather', completionRecoveries: ['breather'] },
        { id: 'camp', completionRecoveries: [] }
      ]
    });

    expect(readCombatSnapshot(combatState, definitions, sessionId)).toMatchObject({
      activeTravel: {
        paceId: 'steady'
      },
      activeRest: {
        restKindId: 'breather',
        status: 'in_progress'
      }
    });
  });
});

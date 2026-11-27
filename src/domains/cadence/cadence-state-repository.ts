import type { GameDb } from '#infra/db/database.js';
import { createCombatantSlotStateRepository } from './cadence-state-repository/combatant-slot-state.js';
import { createCombatantStateRepository } from './cadence-state-repository/combatant-state.js';
import { createCounterStateRepository } from './cadence-state-repository/counter-state.js';
import { createElapsedStateRepository } from './cadence-state-repository/elapsed-state.js';
import { createEncounterStateRepository } from './cadence-state-repository/encounter-state.js';
import { createRestStateRepository } from './cadence-state-repository/rest-state.js';
import { createSessionCadenceStateRepository } from './cadence-state-repository/session-state.js';
import { createTravelStateRepository } from './cadence-state-repository/travel-state.js';

export type CadenceStateRepository = ReturnType<typeof createCadenceStateRepository>;

export function createCadenceStateRepository(db: GameDb) {
  return {
    ...createSessionCadenceStateRepository(db),
    ...createElapsedStateRepository(db),
    ...createCounterStateRepository(db),
    ...createEncounterStateRepository(db),
    ...createCombatantStateRepository(db),
    ...createCombatantSlotStateRepository(db),
    ...createTravelStateRepository(db),
    ...createRestStateRepository(db)
  };
}

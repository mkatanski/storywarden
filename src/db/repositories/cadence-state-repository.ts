import type { GameDb } from '../database.js';
import { createCombatantSlotStateRepository } from './cadence-state/combatant-slot-state.js';
import { createCombatantStateRepository } from './cadence-state/combatant-state.js';
import { createCounterStateRepository } from './cadence-state/counter-state.js';
import { createElapsedStateRepository } from './cadence-state/elapsed-state.js';
import { createEncounterStateRepository } from './cadence-state/encounter-state.js';
import { createRestStateRepository } from './cadence-state/rest-state.js';
import { createSessionCadenceStateRepository } from './cadence-state/session-state.js';
import { createTravelStateRepository } from './cadence-state/travel-state.js';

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

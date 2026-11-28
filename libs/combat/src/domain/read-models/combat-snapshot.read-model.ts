import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { ProgressionScopeType } from '../progression-record.types';

/**
 * A session's combat as `get_cadence_state` and every combat command answer it: the active
 * encounter with its roster and the active combatant's action slots, the active travel and rest,
 * and the elapsed-time totals and counters. It is read from the projected combat state.
 */
export type CombatSnapshotReadModel = {
  activeEncounter: null | {
    encounterId: string;
    activeCombatantId: string | null;
    activeTurnNumber: number;
    primaryCounter: {
      counterKey: string;
      value: number | null;
    } | null;
    combatants: Array<{
      combatantId: string;
      subject: RuntimeSubjectRef;
      displayName: string;
      sideKey?: string;
      initiativeRank?: number;
      initiativeScore?: number;
      participationStatus: string;
    }>;
    activeCombatantSlots: Array<{
      slotKey: string;
      state: 'open' | 'consumed' | 'unavailable';
    }>;
  };
  activeTravel: null | {
    paceId: string;
  };
  activeRest: null | {
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
  };
  elapsed: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    unit: string;
    totalAmount: number;
  }>;
  counters: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    counterKey: string;
    value: number;
  }>;
};

import type { Visibility } from '../../audit/types.js';
import type {
  CadenceDefinitionsDocument,
  CadenceSnapshot,
  ProgressionRecord,
  ProgressionRecordKind,
  ProgressionScopeType
} from '../types.js';
import type {
  EffectExpiryContext,
  RuntimeDuration
} from '../../character-state/effect-state-service.js';
import type { RecoveryContext } from '../../character-state/recovery-service.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';

// A progression record before it is committed: no id, sequence or origin metadata yet.
export type ProgressionRecordDraft = {
  scopeType: ProgressionScopeType;
  scopeId: string;
  kind: ProgressionRecordKind;
  payload: Record<string, unknown>;
};

export type ProgressionRepository = {
  appendBatch(input: {
    sessionId: string;
    originTurnId: string;
    originPolicyVersionId: number;
    records: Array<ProgressionRecordDraft>;
  }): ProgressionRecord[];
};

export type CadenceProjector = {
  applyRecords(sessionId: string, records: ProgressionRecord[]): void;
  buildSnapshot(sessionId: string): CadenceSnapshot;
};

export type CadenceStateRepository = {
  getEncounter(encounterId: string): {
    encounterId: string;
    sessionId: string;
    status: 'active' | 'ended';
    activeCombatantId: string | null;
    activeTurnNumber: number;
    initiativeOrderVersion: number | null;
  } | null;
  listEncounterCombatants(encounterId: string): Array<{
    combatantId: string;
    subject: RuntimeSubjectRef;
    characterId: string | null;
    displayName: string;
    sideKey: string | null;
    participationStatus: 'active' | 'removed' | 'defeated';
    initiativeRank: number | null;
    initiativeScore: number | null;
    tieBreaker: number | null;
  }>;
  listCombatantSlots(
    encounterId: string,
    combatantId: string
  ): Array<{
    slotKey: string;
    state: 'open' | 'consumed' | 'unavailable';
  }>;
  getActiveRestState(sessionId: string): {
    restStateId: string;
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
    metadataJson: string;
  } | null;
};

export type EventLogLike = {
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: { turnId?: string; policyVersionId?: number }
  ): number;
};

export type EffectServiceLike = {
  evaluateEffectExpiry(input: { subject: RuntimeSubjectRef; context: EffectExpiryContext }): {
    expiringEffectIds: string[];
    durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
  };
  expireEffects(input: {
    effectStateIds: string[];
    durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
    reasonCode: string;
  }): unknown;
};

export type RecoveryServiceLike = {
  applyRecovery(input: {
    subject: RuntimeSubjectRef;
    recoveryId: string;
    context: RecoveryContext;
    reasonCode: string;
  }): unknown;
};

export type CadenceServiceInput = {
  sessionId: string;
  progression: ProgressionRepository;
  cadenceState: CadenceStateRepository;
  projector: CadenceProjector;
  cadenceDefinitions: CadenceDefinitionsDocument;
  eventLog: EventLogLike;
  listCharacterIds: () => string[];
  effectService: EffectServiceLike;
  recoveryService: RecoveryServiceLike;
  getEventMetadata: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: <T>(work: () => T) => T;
};

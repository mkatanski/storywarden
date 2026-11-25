import { randomUUID } from 'node:crypto';
import type { Visibility } from '../audit/types.js';
import type {
  CadenceDefinitionsDocument,
  CadenceDerivedContext,
  CadenceMutationResult,
  CadenceSnapshot,
  CadenceCommand,
  ProgressionRecord,
  ProgressionRecordKind,
  ProgressionScopeType
} from './types.js';
import type {
  EffectExpiryContext,
  RuntimeDuration
} from '../character-state/effect-state-service.js';
import type { RecoveryContext } from '../character-state/recovery-service.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import { getRestKindDefinition, hasCadenceCounter, hasTravelPace } from './definitions.js';
import { promiseTry } from '../core/promise-try.js';

type ProgressionRepository = {
  appendBatch(input: {
    sessionId: string;
    originTurnId: string;
    originPolicyVersionId: number;
    records: Array<{
      scopeType: ProgressionScopeType;
      scopeId: string;
      kind: ProgressionRecordKind;
      payload: Record<string, unknown>;
    }>;
  }): ProgressionRecord[];
};

type CadenceProjector = {
  applyRecords(sessionId: string, records: ProgressionRecord[]): void;
  buildSnapshot(sessionId: string): CadenceSnapshot;
};

type CadenceStateRepository = {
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

type EventLogLike = {
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: { turnId?: string; policyVersionId?: number }
  ): number;
};

type EffectServiceLike = {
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

type RecoveryServiceLike = {
  applyRecovery(input: {
    subject: RuntimeSubjectRef;
    recoveryId: string;
    context: RecoveryContext;
    reasonCode: string;
  }): unknown;
};

function normalizeNonEmptyStrings(values: readonly unknown[]) {
  return [...new Set(values)]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value): value is string => value.length > 0);
}

function parseCharacterSubjects(value: unknown): Array<{ kind: 'character'; id: string }> {
  if (!Array.isArray(value)) {
    return [];
  }

  const subjects = new Map<string, { kind: 'character'; id: string }>();

  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }

    const subject = entry as Record<string, unknown>;
    const id = typeof subject.id === 'string' ? subject.id.trim() : '';

    if (subject.kind !== 'character' || id.length === 0) {
      continue;
    }

    subjects.set(id, {
      kind: 'character',
      id
    });
  }

  return [...subjects.values()];
}

export function createCadenceService(input: {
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
}) {
  function getMetadata() {
    const metadata = input.getEventMetadata();

    if (!metadata) {
      throw new Error('Cadence mutations require active turn metadata');
    }

    return metadata;
  }

  function getActionSlotOpenRecords(
    encounterId: string,
    combatantId: string,
    trigger: 'combat_started' | 'turn_started' | 'round_advanced'
  ) {
    return input.cadenceDefinitions.actionSlots
      .filter((slot) => slot.refreshOn.includes(trigger))
      .map((slot) => ({
        scopeType: 'combatant' as const,
        scopeId: combatantId,
        kind: 'action_slot_opened' as const,
        payload: {
          encounterId,
          combatantId,
          slotKey: slot.id
        }
      }));
  }

  function deriveContexts(
    records: Array<{
      scopeType: ProgressionScopeType;
      scopeId: string;
      kind: ProgressionRecordKind;
      payload: Record<string, unknown>;
    }>
  ): CadenceDerivedContext[] {
    const contexts: CadenceDerivedContext[] = [];

    for (const record of records) {
      if (record.kind === 'time_advanced') {
        contexts.push({
          kind: 'elapsed_time',
          unit: String(record.payload.unit),
          amount: Number(record.payload.amount)
        });
      }

      if (record.kind === 'round_advanced') {
        contexts.push({
          kind: 'step_advanced',
          counter: String(record.payload.counterKey),
          amount: Number(record.payload.amount)
        });
      }

      if (record.kind === 'rest_completed' && Array.isArray(record.payload.completionRecoveries)) {
        for (const recoveryId of record.payload.completionRecoveries) {
          contexts.push({
            kind: 'recovery_completed',
            recoveryId: String(recoveryId)
          });
        }
      }
    }

    return contexts;
  }

  function applyEffectExpiry(
    subjects: RuntimeSubjectRef[],
    context: Extract<CadenceDerivedContext, { kind: 'elapsed_time' | 'step_advanced' }>
  ) {
    for (const subject of subjects) {
      const evaluation = input.effectService.evaluateEffectExpiry({
        subject,
        context
      });

      input.effectService.expireEffects({
        effectStateIds: evaluation.expiringEffectIds,
        durationUpdates: evaluation.durationUpdates,
        reasonCode: 'cadence_progressed'
      });
    }
  }

  function applyEpic4SideEffects(
    records: Array<{
      scopeType: ProgressionScopeType;
      scopeId: string;
      kind: ProgressionRecordKind;
      payload: Record<string, unknown>;
    }>
  ) {
    for (const record of records) {
      if (record.kind === 'time_advanced') {
        applyEffectExpiry(
          normalizeNonEmptyStrings(input.listCharacterIds()).map((characterId) => ({
            kind: 'character' as const,
            id: characterId
          })),
          {
            kind: 'elapsed_time',
            unit: String(record.payload.unit),
            amount: Number(record.payload.amount)
          }
        );
        continue;
      }

      if (record.kind === 'round_advanced') {
        const subjects = input.cadenceState
          .listEncounterCombatants(record.scopeId)
          .map((combatant) => combatant.subject);

        applyEffectExpiry(subjects, {
          kind: 'step_advanced',
          counter: String(record.payload.counterKey),
          amount: Number(record.payload.amount)
        });
        continue;
      }

      if (record.kind !== 'rest_completed') {
        continue;
      }

      const completionRecoveries = Array.isArray(record.payload.completionRecoveries)
        ? record.payload.completionRecoveries.map((value) => String(value))
        : [];
      const subjects = parseCharacterSubjects(record.payload.subjects);

      for (const subject of subjects) {
        for (const recoveryId of completionRecoveries) {
          input.recoveryService.applyRecovery({
            subject,
            recoveryId,
            context: {
              elapsed: {
                unit: String(record.payload.elapsedUnit),
                amount: Number(record.payload.elapsedAmount)
              },
              interrupted: Boolean(record.payload.interrupted)
            },
            reasonCode: 'rest_completed'
          });
        }
      }
    }
  }

  function commit(
    records: Array<{
      scopeType: ProgressionScopeType;
      scopeId: string;
      kind: ProgressionRecordKind;
      payload: Record<string, unknown>;
    }>
  ): CadenceMutationResult {
    return input.transaction(() => {
      const metadata = getMetadata();
      const derivedContexts = deriveContexts(records);
      const committed = input.progression.appendBatch({
        sessionId: input.sessionId,
        originTurnId: metadata.turnId,
        originPolicyVersionId: metadata.policyVersionId,
        records
      });

      input.projector.applyRecords(input.sessionId, committed);
      applyEpic4SideEffects(records);
      input.eventLog.append(
        input.sessionId,
        'progression_committed',
        {
          committedRecords: committed.map((record) => ({
            id: record.id,
            kind: record.kind,
            scopeType: record.scopeType,
            scopeId: record.scopeId
          })),
          derivedContexts
        },
        'public',
        metadata
      );

      return {
        ok: true,
        cadence: input.projector.buildSnapshot(input.sessionId),
        committedRecords: committed.map((record) => ({
          id: record.id,
          kind: record.kind,
          scopeType: record.scopeType,
          scopeId: record.scopeId
        })),
        derivedContexts
      };
    });
  }

  function assertEncounter(encounterId: string) {
    const encounter = input.cadenceState.getEncounter(encounterId);

    if (!encounter || encounter.status !== 'active') {
      throw new Error(`Active encounter not found: ${encounterId}`);
    }

    return encounter;
  }

  function assertEncounterCombatant(encounterId: string, combatantId: string) {
    const combatant = input.cadenceState
      .listEncounterCombatants(encounterId)
      .find((entry) => entry.combatantId === combatantId);

    if (!combatant || combatant.participationStatus !== 'active') {
      throw new Error(`Encounter combatant not found: ${combatantId}`);
    }

    return combatant;
  }

  function assertRosterContainsCombatant(
    combatants: Array<{ combatantId: string }>,
    combatantId: string
  ) {
    if (!combatants.some((combatant) => combatant.combatantId === combatantId)) {
      throw new Error(`Encounter combatant not found: ${combatantId}`);
    }
  }

  function assertInitiativeOrderReferencesRoster(
    order: Array<{ combatantId: string }>,
    combatants: Array<{ combatantId: string }>
  ) {
    for (const entry of order) {
      assertRosterContainsCombatant(combatants, entry.combatantId);
    }
  }

  function assertKnownCounter(counterKey: string) {
    if (!hasCadenceCounter(input.cadenceDefinitions, counterKey)) {
      throw new Error(`Unknown cadence counter: ${counterKey}`);
    }
  }

  function assertKnownTravelPace(paceId: string) {
    if (!hasTravelPace(input.cadenceDefinitions, paceId)) {
      throw new Error(`Unknown travel pace: ${paceId}`);
    }
  }

  function getKnownRestKind(restKindId: string) {
    const restKind = getRestKindDefinition(input.cadenceDefinitions, restKindId);

    if (!restKind) {
      throw new Error(`Unknown rest kind: ${restKindId}`);
    }

    return restKind;
  }

  function assertOpenSlot(encounterId: string, combatantId: string, slotKey: string) {
    const slot = input.cadenceState
      .listCombatantSlots(encounterId, combatantId)
      .find((entry) => entry.slotKey === slotKey);

    if (!slot || slot.state !== 'open') {
      throw new Error(`Slot is not open: ${slotKey}`);
    }
  }

  function getActiveRestState(restStateId: string) {
    const activeRest = input.cadenceState.getActiveRestState(input.sessionId);

    if (!activeRest || activeRest.restStateId !== restStateId) {
      throw new Error(`Active rest not found: ${restStateId}`);
    }

    return activeRest;
  }

  return {
    getCadenceState() {
      return input.projector.buildSnapshot(input.sessionId);
    },
    execute(command: CadenceCommand): Promise<CadenceMutationResult> {
      return promiseTry(() => {
        switch (command.kind) {
          case 'start_combat': {
            assertKnownCounter(command.counterKey);
            assertRosterContainsCombatant(command.combatants, command.activeCombatantId);
            assertInitiativeOrderReferencesRoster(command.initiativeOrder, command.combatants);
            const encounterId = command.encounterId ?? randomUUID();

            return commit([
              {
                scopeType: 'encounter',
                scopeId: encounterId,
                kind: 'combat_started',
                payload: { encounterId }
              },
              ...command.combatants.map((combatant) => ({
                scopeType: 'encounter' as const,
                scopeId: encounterId,
                kind: 'combatant_added' as const,
                payload: combatant
              })),
              {
                scopeType: 'encounter',
                scopeId: encounterId,
                kind: 'initiative_order_set',
                payload: {
                  order: command.initiativeOrder
                }
              },
              {
                scopeType: 'encounter',
                scopeId: encounterId,
                kind: 'round_advanced',
                payload: {
                  counterKey: command.counterKey,
                  amount: 1
                }
              },
              {
                scopeType: 'encounter',
                scopeId: encounterId,
                kind: 'turn_started',
                payload: {
                  combatantId: command.activeCombatantId,
                  turnNumber: 1
                }
              },
              ...getActionSlotOpenRecords(encounterId, command.activeCombatantId, 'turn_started'),
              ...getActionSlotOpenRecords(encounterId, command.activeCombatantId, 'round_advanced')
            ]);
          }
          case 'end_combat':
            assertEncounter(command.encounterId);
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'combat_ended',
                payload: {
                  encounterId: command.encounterId
                }
              }
            ]);
          case 'add_combatant':
            assertEncounter(command.encounterId);
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'combatant_added',
                payload: command
              }
            ]);
          case 'remove_combatant':
            assertEncounter(command.encounterId);
            assertEncounterCombatant(command.encounterId, command.combatantId);
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'combatant_removed',
                payload: {
                  combatantId: command.combatantId
                }
              }
            ]);
          case 'set_initiative_order':
            assertEncounter(command.encounterId);
            assertInitiativeOrderReferencesRoster(
              command.order,
              input.cadenceState.listEncounterCombatants(command.encounterId)
            );
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'initiative_order_set',
                payload: {
                  order: command.order
                }
              }
            ]);
          case 'advance_round':
            assertEncounter(command.encounterId);
            assertKnownCounter(command.counterKey);
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'round_advanced',
                payload: {
                  counterKey: command.counterKey,
                  amount: command.amount
                }
              }
            ]);
          case 'start_combat_turn':
            assertEncounter(command.encounterId);
            assertEncounterCombatant(command.encounterId, command.combatantId);
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'turn_started',
                payload: {
                  combatantId: command.combatantId,
                  turnNumber: command.turnNumber
                }
              },
              ...getActionSlotOpenRecords(command.encounterId, command.combatantId, 'turn_started')
            ]);
          case 'end_combat_turn':
            assertEncounter(command.encounterId);
            assertEncounterCombatant(command.encounterId, command.combatantId);
            return commit([
              {
                scopeType: 'encounter',
                scopeId: command.encounterId,
                kind: 'turn_ended',
                payload: {
                  combatantId: command.combatantId,
                  turnNumber: command.turnNumber
                }
              }
            ]);
          case 'consume_action_slot':
            assertEncounter(command.encounterId);
            assertEncounterCombatant(command.encounterId, command.combatantId);
            assertOpenSlot(command.encounterId, command.combatantId, command.slotKey);
            return commit([
              {
                scopeType: 'combatant',
                scopeId: command.combatantId,
                kind: 'action_slot_consumed',
                payload: {
                  encounterId: command.encounterId,
                  combatantId: command.combatantId,
                  slotKey: command.slotKey
                }
              }
            ]);
          case 'advance_time':
            return commit([
              {
                scopeType: 'session',
                scopeId: input.sessionId,
                kind: 'time_advanced',
                payload: {
                  unit: command.unit,
                  amount: command.amount
                }
              }
            ]);
          case 'set_travel_pace':
            assertKnownTravelPace(command.paceId);
            return commit([
              {
                scopeType: 'session',
                scopeId: input.sessionId,
                kind: 'travel_pace_set',
                payload: {
                  travelStateId: command.travelStateId ?? randomUUID(),
                  paceId: command.paceId
                }
              }
            ]);
          case 'start_rest':
            getKnownRestKind(command.restKindId);
            return commit([
              {
                scopeType: 'session',
                scopeId: input.sessionId,
                kind: 'rest_started',
                payload: {
                  restStateId: command.restStateId ?? randomUUID(),
                  restKindId: command.restKindId,
                  subjects: command.subjects
                }
              }
            ]);
          case 'complete_rest': {
            const activeRest = getActiveRestState(command.restStateId);
            const restKind = getKnownRestKind(activeRest.restKindId);
            const activeRestMetadata = JSON.parse(activeRest.metadataJson) as {
              subjects?: unknown;
            };

            return commit([
              {
                scopeType: 'session',
                scopeId: input.sessionId,
                kind: 'rest_completed',
                payload: {
                  restStateId: command.restStateId,
                  restKindId: activeRest.restKindId,
                  elapsedUnit: command.elapsed.unit,
                  elapsedAmount: command.elapsed.amount,
                  interrupted: command.interrupted,
                  subjects: parseCharacterSubjects(activeRestMetadata.subjects),
                  completionRecoveries: restKind.completionRecoveries
                }
              }
            ]);
          }
          case 'interrupt_rest': {
            const activeRest = getActiveRestState(command.restStateId);

            return commit([
              {
                scopeType: 'session',
                scopeId: input.sessionId,
                kind: 'rest_interrupted',
                payload: {
                  restStateId: command.restStateId,
                  restKindId: activeRest.restKindId
                }
              }
            ]);
          }
          default:
            throw new Error(`Unsupported cadence command: ${(command as { kind: string }).kind}`);
        }
      });
    }
  };
}

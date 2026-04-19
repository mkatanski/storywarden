import { z } from 'zod';
import { rollDice } from './dice.js';
import type { CharacterSummary } from '../core/types.js';
import {
  parseEffectExpiryContext,
  parseRuntimeDuration,
  type EffectExpiryContext,
  type RuntimeDuration
} from '../character-state/effect-state-service.js';
import {
  parseRecoveryContext,
  type RecoveryContext
} from '../character-state/recovery-service.js';
import type {
  CadenceCommand,
  CadenceMutationResult,
  CadenceSnapshot
} from '../cadence/types.js';
import { normalizeReasonCode } from '../character-state/resource-state-service.js';
import type {
  AttackResolutionRequest,
  CheckResolutionRequest,
  ContestResolutionRequest,
  ResolutionResult,
  SaveResolutionRequest
} from '../resolution/types.js';

export type GetCharacterRuntimeStateToolInput = {
  characterId: string;
};

export type SpendResourceToolInput = {
  characterId: string;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

export type RestoreResourceToolInput = {
  characterId: string;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

export type SetResourceValueToolInput = {
  characterId: string;
  resourceId: string;
  value: number;
  reasonCode: string;
};

export type ApplyEffectToolInput = {
  characterId: string;
  effectId: string;
  reasonCode: string;
  state?: Record<string, unknown>;
};

export type RemoveEffectToolInput = {
  effectStateId: string;
  reasonCode: string;
};

export type EvaluateEffectExpiryToolInput = {
  characterId: string;
  context: EffectExpiryContext;
};

export type ExpireEffectsToolInput = {
  effectStateIds: string[];
  durationUpdates: Array<{ effectStateId: string; duration: RuntimeDuration }>;
  reasonCode: string;
};

export type ApplyRecoveryToolInput = {
  characterId: string;
  recoveryId: string;
  context: RecoveryContext;
  reasonCode: string;
};

const effectStateIdRawSchema = z.union([
  z.string().trim().min(1),
  z.number().finite(),
  z.bigint()
]);

const recoveryIdRawSchema = z.union([
  z.string().trim().min(1),
  z.number().finite(),
  z.bigint()
]);

type ToolDeps = {
  lookupRule: (query: string) => Promise<unknown>;
  loadScene: () => Promise<unknown>;
  saveScene: (input: unknown) => Promise<unknown>;
  saveCheckpoint: (label: string) => Promise<string>;
  loadCheckpoint: (checkpointId: string) => Promise<unknown>;
  listCharacters: () => Promise<CharacterSummary[]>;
  exportCharacter: (input: { characterId: string }) => Promise<{ filePath: string }>;
  reloadCharacter: (input: { characterId: string }) => Promise<{ ok: true }>;
  getCharacterRuntimeState?: (input: GetCharacterRuntimeStateToolInput) => Promise<unknown>;
  spendResource?: (input: SpendResourceToolInput) => Promise<unknown>;
  restoreResource?: (input: RestoreResourceToolInput) => Promise<unknown>;
  setResourceValue?: (input: SetResourceValueToolInput) => Promise<unknown>;
  applyEffect?: (input: ApplyEffectToolInput) => Promise<unknown>;
  removeEffect?: (input: RemoveEffectToolInput) => Promise<unknown>;
  evaluateEffectExpiry?: (input: EvaluateEffectExpiryToolInput) => Promise<unknown>;
  expireEffects?: (input: ExpireEffectsToolInput) => Promise<unknown>;
  applyRecovery?: (input: ApplyRecoveryToolInput) => Promise<unknown>;
  getCadenceState?: () => Promise<CadenceSnapshot>;
  executeCadence?: (input: CadenceCommand) => Promise<CadenceMutationResult>;
  resolveCheck: (input: CheckResolutionRequest) => Promise<ResolutionResult>;
  resolveSave: (input: SaveResolutionRequest) => Promise<ResolutionResult>;
  resolveAttack: (input: AttackResolutionRequest) => Promise<ResolutionResult>;
  resolveContest: (input: ContestResolutionRequest) => Promise<ResolutionResult>;
};

function normalizeGetCharacterRuntimeStateInput(
  input: Record<string, unknown>
): GetCharacterRuntimeStateToolInput {
  return {
    characterId: String(input.characterId)
  };
}

function normalizeSpendResourceInput(input: Record<string, unknown>): SpendResourceToolInput {
  return {
    characterId: String(input.characterId),
    resourceId: String(input.resourceId),
    amount: Number(input.amount),
    reasonCode: normalizeReasonCode(input.reasonCode)
  };
}

function normalizeRestoreResourceInput(input: Record<string, unknown>): RestoreResourceToolInput {
  return {
    characterId: String(input.characterId),
    resourceId: String(input.resourceId),
    amount: Number(input.amount),
    reasonCode: normalizeReasonCode(input.reasonCode)
  };
}

function normalizeSetResourceValueInput(input: Record<string, unknown>): SetResourceValueToolInput {
  return {
    characterId: String(input.characterId),
    resourceId: String(input.resourceId),
    value: Number(input.value),
    reasonCode: normalizeReasonCode(input.reasonCode)
  };
}

function normalizeEffectStateIdValue(value: unknown, label: string) {
  const result = effectStateIdRawSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return String(result.data).trim();
}

function normalizeRequiredIdValue(value: unknown, label: string) {
  const result = recoveryIdRawSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return String(result.data).trim();
}

function normalizeApplyEffectInput(input: Record<string, unknown>): ApplyEffectToolInput {
  return {
    characterId: String(input.characterId),
    effectId: String(input.effectId),
    reasonCode: normalizeReasonCode(input.reasonCode),
    ...(input.state ? { state: input.state as Record<string, unknown> } : {})
  };
}

function normalizeRemoveEffectInput(input: Record<string, unknown>): RemoveEffectToolInput {
  return {
    effectStateId: normalizeEffectStateIdValue(input.effectStateId, 'effectStateId'),
    reasonCode: normalizeReasonCode(input.reasonCode)
  };
}

function normalizeEvaluateEffectExpiryInput(
  input: Record<string, unknown>
): EvaluateEffectExpiryToolInput {
  if (!input.context || typeof input.context !== 'object' || Array.isArray(input.context)) {
    throw new Error('Invalid effect expiry context');
  }

  return {
    characterId: String(input.characterId),
    context: parseEffectExpiryContext(input.context)
  };
}

function normalizeDurationUpdates(
  durationUpdates: unknown[]
): ExpireEffectsToolInput['durationUpdates'] {
  const normalizedDurationUpdates = durationUpdates.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('Invalid runtime duration');
    }

    const typedEntry = entry as Record<string, unknown>;

    return {
      effectStateId: normalizeEffectStateIdValue(
        typedEntry.effectStateId,
        `durationUpdates[${index}].effectStateId`
      ),
      duration: typedEntry.duration
    };
  });
  const seen = new Set<string>();

  for (const durationUpdate of normalizedDurationUpdates) {
    if (seen.has(durationUpdate.effectStateId)) {
      throw new Error(`Duplicate duration update for effect state ${durationUpdate.effectStateId}`);
    }

    seen.add(durationUpdate.effectStateId);
  }

  return normalizedDurationUpdates.map((durationUpdate) => ({
    effectStateId: durationUpdate.effectStateId,
    duration: parseRuntimeDuration(durationUpdate.duration)
  }));
}

function normalizeExpireEffectsInput(input: Record<string, unknown>): ExpireEffectsToolInput {
  if (!Array.isArray(input.effectStateIds)) {
    throw new Error('effectStateIds must be an array');
  }

  if (!Array.isArray(input.durationUpdates)) {
    throw new Error('durationUpdates must be an array');
  }

  return {
    effectStateIds: input.effectStateIds.map((effectStateId, index) =>
      normalizeEffectStateIdValue(effectStateId, `effectStateIds[${index}]`)
    ),
    durationUpdates: normalizeDurationUpdates(input.durationUpdates),
    reasonCode: normalizeReasonCode(input.reasonCode)
  };
}

function normalizeApplyRecoveryInput(input: Record<string, unknown>): ApplyRecoveryToolInput {
  if (!input.context || typeof input.context !== 'object' || Array.isArray(input.context)) {
    throw new Error('Invalid recovery context');
  }

  return {
    characterId: normalizeRequiredIdValue(input.characterId, 'characterId'),
    recoveryId: normalizeRequiredIdValue(input.recoveryId, 'recoveryId'),
    context: parseRecoveryContext(input.context),
    reasonCode: normalizeReasonCode(input.reasonCode)
  };
}

export function createToolRegistry(deps: ToolDeps) {
  return {
    async execute(
      name: string,
      input: Record<string, unknown>
    ) {
      switch (name) {
        case 'roll_dice':
          return rollDice(String(input.notation), Number(input.seed));
        case 'lookup_rules':
          return deps.lookupRule(String(input.query));
        case 'get_scene_state':
          return deps.loadScene();
        case 'update_scene_state':
          return deps.saveScene(input);
        case 'save_checkpoint':
          return { checkpointId: await deps.saveCheckpoint(String(input.label ?? 'manual')) };
        case 'load_checkpoint':
          return deps.loadCheckpoint(String(input.checkpointId ?? input.id));
        case 'list_characters':
          return deps.listCharacters();
        case 'export_character_yaml':
          return deps.exportCharacter({ characterId: String(input.characterId) });
        case 'reload_character_yaml':
          return deps.reloadCharacter({ characterId: String(input.characterId) });
        case 'get_character_runtime_state':
          if (!deps.getCharacterRuntimeState) {
            throw new Error('Resource tool not configured: get_character_runtime_state');
          }

          return deps.getCharacterRuntimeState(normalizeGetCharacterRuntimeStateInput(input));
        case 'spend_resource':
          if (!deps.spendResource) {
            throw new Error('Resource tool not configured: spend_resource');
          }

          return deps.spendResource(normalizeSpendResourceInput(input));
        case 'restore_resource':
          if (!deps.restoreResource) {
            throw new Error('Resource tool not configured: restore_resource');
          }

          return deps.restoreResource(normalizeRestoreResourceInput(input));
        case 'set_resource_value':
          if (!deps.setResourceValue) {
            throw new Error('Resource tool not configured: set_resource_value');
          }

          return deps.setResourceValue(normalizeSetResourceValueInput(input));
        case 'apply_effect':
          if (!deps.applyEffect) {
            throw new Error('Effect tool not configured: apply_effect');
          }

          return deps.applyEffect(normalizeApplyEffectInput(input));
        case 'remove_effect':
          if (!deps.removeEffect) {
            throw new Error('Effect tool not configured: remove_effect');
          }

          return deps.removeEffect(normalizeRemoveEffectInput(input));
        case 'evaluate_effect_expiry':
          if (!deps.evaluateEffectExpiry) {
            throw new Error('Effect tool not configured: evaluate_effect_expiry');
          }

          return deps.evaluateEffectExpiry(normalizeEvaluateEffectExpiryInput(input));
        case 'expire_effects':
          if (!deps.expireEffects) {
            throw new Error('Effect tool not configured: expire_effects');
          }

          return deps.expireEffects(normalizeExpireEffectsInput(input));
        case 'apply_recovery':
          if (!deps.applyRecovery) {
            throw new Error('Recovery tool not configured: apply_recovery');
          }

          return deps.applyRecovery(normalizeApplyRecoveryInput(input));
        case 'get_cadence_state':
          if (!deps.getCadenceState) {
            throw new Error('Cadence tool not configured: get_cadence_state');
          }

          return deps.getCadenceState();
        case 'start_combat':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_combat');
          }

          return deps.executeCadence({
            kind: 'start_combat',
            encounterId: input.encounterId ? String(input.encounterId) : undefined,
            counterKey: String(input.counterKey),
            combatants: Array.isArray(input.combatants)
              ? input.combatants.map((combatant) => ({
                  combatantId: String((combatant as Record<string, unknown>).combatantId),
                  displayName: String((combatant as Record<string, unknown>).displayName),
                  ...(typeof (combatant as Record<string, unknown>).characterId === 'string'
                    ? { characterId: String((combatant as Record<string, unknown>).characterId) }
                    : {}),
                  ...(typeof (combatant as Record<string, unknown>).sideKey === 'string'
                    ? { sideKey: String((combatant as Record<string, unknown>).sideKey) }
                    : {})
                }))
              : [],
            initiativeOrder: Array.isArray(input.initiativeOrder)
              ? input.initiativeOrder.map((entry) => ({
                  combatantId: String((entry as Record<string, unknown>).combatantId),
                  rank: Number((entry as Record<string, unknown>).rank),
                  ...(typeof (entry as Record<string, unknown>).score === 'number'
                    ? { score: Number((entry as Record<string, unknown>).score) }
                    : {}),
                  ...(typeof (entry as Record<string, unknown>).tieBreaker === 'number'
                    ? { tieBreaker: Number((entry as Record<string, unknown>).tieBreaker) }
                    : {})
                }))
              : [],
            activeCombatantId: String(input.activeCombatantId)
          });
        case 'end_combat':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: end_combat');
          }

          return deps.executeCadence({
            kind: 'end_combat',
            encounterId: String(input.encounterId)
          });
        case 'add_combatant':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: add_combatant');
          }

          return deps.executeCadence({
            kind: 'add_combatant',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            displayName: String(input.displayName),
            ...(typeof input.characterId === 'string'
              ? { characterId: String(input.characterId) }
              : {}),
            ...(typeof input.sideKey === 'string' ? { sideKey: String(input.sideKey) } : {})
          });
        case 'remove_combatant':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: remove_combatant');
          }

          return deps.executeCadence({
            kind: 'remove_combatant',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId)
          });
        case 'set_initiative_order':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: set_initiative_order');
          }

          return deps.executeCadence({
            kind: 'set_initiative_order',
            encounterId: String(input.encounterId),
            order: Array.isArray(input.order)
              ? input.order.map((entry) => ({
                  combatantId: String((entry as Record<string, unknown>).combatantId),
                  rank: Number((entry as Record<string, unknown>).rank),
                  ...(typeof (entry as Record<string, unknown>).score === 'number'
                    ? { score: Number((entry as Record<string, unknown>).score) }
                    : {}),
                  ...(typeof (entry as Record<string, unknown>).tieBreaker === 'number'
                    ? { tieBreaker: Number((entry as Record<string, unknown>).tieBreaker) }
                    : {})
                }))
              : []
          });
        case 'advance_round':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: advance_round');
          }

          return deps.executeCadence({
            kind: 'advance_round',
            encounterId: String(input.encounterId),
            counterKey: String(input.counterKey),
            amount: Number(input.amount)
          });
        case 'start_combat_turn':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_combat_turn');
          }

          return deps.executeCadence({
            kind: 'start_combat_turn',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            turnNumber: Number(input.turnNumber)
          });
        case 'end_combat_turn':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: end_combat_turn');
          }

          return deps.executeCadence({
            kind: 'end_combat_turn',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            turnNumber: Number(input.turnNumber)
          });
        case 'consume_action_slot':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: consume_action_slot');
          }

          return deps.executeCadence({
            kind: 'consume_action_slot',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            slotKey: String(input.slotKey)
          });
        case 'advance_time':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: advance_time');
          }

          return deps.executeCadence({
            kind: 'advance_time',
            unit: String(input.unit),
            amount: Number(input.amount)
          });
        case 'set_travel_pace':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: set_travel_pace');
          }

          return deps.executeCadence({
            kind: 'set_travel_pace',
            travelStateId: input.travelStateId ? String(input.travelStateId) : undefined,
            paceId: String(input.paceId)
          });
        case 'start_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_rest');
          }

          return deps.executeCadence({
            kind: 'start_rest',
            restStateId: input.restStateId ? String(input.restStateId) : undefined,
            restKindId: String(input.restKindId),
            characterIds: Array.isArray(input.characterIds)
              ? input.characterIds.map((characterId) => String(characterId))
              : []
          });
        case 'complete_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: complete_rest');
          }

          return deps.executeCadence({
            kind: 'complete_rest',
            restStateId: String(input.restStateId),
            elapsed: {
              unit: String((input.elapsed as Record<string, unknown>).unit),
              amount: Number((input.elapsed as Record<string, unknown>).amount)
            },
            interrupted: Boolean(input.interrupted)
          });
        case 'interrupt_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: interrupt_rest');
          }

          return deps.executeCadence({
            kind: 'interrupt_rest',
            restStateId: String(input.restStateId)
          });
        case 'resolve_check':
          return deps.resolveCheck(input as CheckResolutionRequest);
        case 'resolve_save':
          return deps.resolveSave(input as SaveResolutionRequest);
        case 'resolve_attack':
          return deps.resolveAttack(input as AttackResolutionRequest);
        case 'resolve_contest':
          return deps.resolveContest(input as ContestResolutionRequest);
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    }
  };
}

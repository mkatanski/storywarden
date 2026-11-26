import { z } from 'zod';
import { visibilitySchema, type Visibility } from '../audit/types.js';
import type { CadenceCommand, CadenceMutationResult, CadenceSnapshot } from '../cadence/types.js';
import { normalizeReasonCode } from '../character-state/resource-state-service.js';
import type {
  AttackResolutionRequest,
  CheckResolutionRequest,
  ContestResolutionRequest,
  ResolutionResult,
  SaveResolutionRequest
} from '../resolution/types.js';
import { narrativeRefKindSchema } from '../narrative-state/types.js';
import type { ToolRegistry } from '../tools/registry.js';

export type RegisterNarrativeRefToolInput = {
  refKind: string;
  refId: string;
  displayName: string;
  metadata?: Record<string, unknown>;
};

export type UpsertRelationshipStateToolInput = {
  kind: string;
  source: {
    kind: string;
    id: string;
  };
  target: {
    kind: string;
    id: string;
  };
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  strengthValue?: number;
  rankKey?: string;
};

export type RecordNarrativeConsequenceToolInput = {
  kind: string;
  subject?: {
    kind: string;
    id: string;
  };
  target?: {
    kind: string;
    id: string;
  };
  scope: 'scene' | 'session' | 'campaign';
  summary: string;
  detail: Record<string, unknown>;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
};

export type AdvanceNarrativeThreadToolInput = {
  threadId?: string;
  kind: string;
  title: string;
  subject?: {
    kind: string;
    id: string;
  };
  target?: {
    kind: string;
    id: string;
  };
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  nextStatus?: 'open' | 'advanced';
};

export type PromoteNarrativeStateToolInput = {
  stateType: 'relationship' | 'consequence' | 'thread';
  stateId: string;
  promotion: NarrativePromotion;
};

export type ResolveNarrativeStateToolInput = {
  stateType: 'relationship' | 'consequence' | 'thread';
  stateId: string;
  terminalStatus: 'retired' | 'superseded' | 'resolved' | 'closed';
  reasonCode: string;
  replacementStateId?: string;
};

export type ListNarrativeStateToolInput = Record<string, never>;

export type RecordNarrativeInfluenceToolInput = {
  stateIds: string[];
  outcomeEventId?: number;
  summary: string;
};

const narrativeStateIdRawSchema = z.union([z.string().trim().min(1), z.number(), z.bigint()]);

const narrativeRegisterRefKindSchema = z.enum(['npc', 'location']);
const narrativePromotionSchema = z.enum(['none', 'gm_context', 'mechanical_candidate']);
const narrativeScopeSchema = z.enum(['scene', 'session', 'campaign']);
const narrativeStateTypeSchema = z.enum(['relationship', 'consequence', 'thread']);
const narrativeThreadNextStatusSchema = z.enum(['open', 'advanced']);
const narrativeTerminalStatusSchema = z.enum(['retired', 'superseded', 'resolved', 'closed']);
type NarrativePromotion = z.infer<typeof narrativePromotionSchema>;

type ToolDeps = {
  registerNarrativeRef?: (input: RegisterNarrativeRefToolInput) => Promise<unknown>;
  upsertRelationshipState?: (input: UpsertRelationshipStateToolInput) => Promise<unknown>;
  recordNarrativeConsequence?: (input: RecordNarrativeConsequenceToolInput) => Promise<unknown>;
  advanceNarrativeThread?: (input: AdvanceNarrativeThreadToolInput) => Promise<unknown>;
  promoteNarrativeState?: (input: PromoteNarrativeStateToolInput) => Promise<unknown>;
  resolveNarrativeState?: (input: ResolveNarrativeStateToolInput) => Promise<unknown>;
  listNarrativeState?: (input: ListNarrativeStateToolInput) => Promise<unknown>;
  recordNarrativeInfluence?: (input: RecordNarrativeInfluenceToolInput) => Promise<unknown>;
  getCadenceState?: () => Promise<CadenceSnapshot>;
  executeCadence?: (input: CadenceCommand) => Promise<CadenceMutationResult>;
  resolveCheck: (input: CheckResolutionRequest) => Promise<ResolutionResult>;
  resolveSave: (input: SaveResolutionRequest) => Promise<ResolutionResult>;
  resolveAttack: (input: AttackResolutionRequest) => Promise<ResolutionResult>;
  resolveContest: (input: ContestResolutionRequest) => Promise<ResolutionResult>;
};

function normalizeRequiredIdValue(value: unknown, label: string) {
  const result = narrativeStateIdRawSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return String(result.data).trim();
}

function normalizeRequiredStringValue(value: unknown, label: string) {
  const result = narrativeStateIdRawSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return String(result.data).trim();
}

/**
 * Converts a primitive tool input to a string the way `String()` does. Objects and other
 * non-primitives are rejected instead of becoming "[object Object]".
 */
function toolValueToString(value: unknown, label: string) {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }

  throw new Error(`${label} must be a string`);
}

function normalizeVisibilityValue(value: unknown, label: string): Visibility {
  const result = visibilitySchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${visibilitySchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeRegisterNarrativeRefKindValue(value: unknown, label: string): 'npc' | 'location' {
  const result = narrativeRegisterRefKindSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${narrativeRegisterRefKindSchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeNarrativeRefKindValue(
  value: unknown,
  label: string
): z.infer<typeof narrativeRefKindSchema> {
  const result = narrativeRefKindSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${narrativeRefKindSchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeNarrativeScopeValue(
  value: unknown,
  label: string
): RecordNarrativeConsequenceToolInput['scope'] {
  const result = narrativeScopeSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${narrativeScopeSchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeNarrativeStateTypeValue(
  value: unknown,
  label: string
): PromoteNarrativeStateToolInput['stateType'] {
  const result = narrativeStateTypeSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${narrativeStateTypeSchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeNarrativeThreadNextStatusValue(
  value: unknown,
  label: string
): AdvanceNarrativeThreadToolInput['nextStatus'] {
  const result = narrativeThreadNextStatusSchema.safeParse(value);

  if (!result.success) {
    throw new Error(
      `${label} must be one of ${narrativeThreadNextStatusSchema.options.join(', ')}`
    );
  }

  return result.data;
}

function normalizeNarrativePromotionValue(value: unknown, label: string): NarrativePromotion {
  const result = narrativePromotionSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${narrativePromotionSchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeNarrativeTerminalStatusValue(
  value: unknown,
  label: string
): ResolveNarrativeStateToolInput['terminalStatus'] {
  const result = narrativeTerminalStatusSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${narrativeTerminalStatusSchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeRequiredStringArray(input: unknown, label: string) {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return input.map((value, index) => normalizeRequiredStringValue(value, `${label}[${index}]`));
}

function normalizeStartRestSubjects(input: unknown) {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('start_rest subjects must be a non-empty array of character subjects');
  }

  return input.map((subject, index) => {
    if (!subject || typeof subject !== 'object' || Array.isArray(subject)) {
      throw new Error(`start_rest subjects[${index}] must be a character subject object`);
    }

    const record = subject as Record<string, unknown>;

    if (String(record.kind) !== 'character') {
      throw new Error(`start_rest subjects[${index}] must be a character subject`);
    }

    return {
      kind: 'character' as const,
      id: normalizeRequiredIdValue(record.id, `start_rest subjects[${index}].id`)
    };
  });
}

function normalizeOutcomeEventId(value: unknown) {
  const numericValue = Number(value);

  if (!Number.isInteger(numericValue)) {
    throw new Error('outcomeEventId must be a finite integer');
  }

  return numericValue;
}

function normalizeRegisterNarrativeRefInput(
  input: Record<string, unknown>
): RegisterNarrativeRefToolInput {
  return {
    refKind: normalizeRegisterNarrativeRefKindValue(input.refKind, 'refKind'),
    refId: normalizeRequiredStringValue(input.refId, 'refId'),
    displayName: normalizeRequiredStringValue(input.displayName, 'displayName'),
    ...(input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)
      ? { metadata: input.metadata as Record<string, unknown> }
      : {})
  };
}

function normalizeNarrativeRefInput(
  input: Record<string, unknown>,
  label: 'source' | 'target' | 'subject'
) {
  if (!input.kind || !input.id) {
    throw new Error(`Invalid ${label} ref`);
  }

  return {
    kind: normalizeNarrativeRefKindValue(input.kind, `${label}.kind`),
    id: normalizeRequiredStringValue(input.id, `${label}.id`)
  };
}

function normalizeUpsertRelationshipStateInput(
  input: Record<string, unknown>
): UpsertRelationshipStateToolInput {
  if (!input.source || typeof input.source !== 'object' || Array.isArray(input.source)) {
    throw new Error('Invalid source ref');
  }

  if (!input.target || typeof input.target !== 'object' || Array.isArray(input.target)) {
    throw new Error('Invalid target ref');
  }

  return {
    kind: normalizeRequiredStringValue(input.kind, 'kind'),
    source: normalizeNarrativeRefInput(input.source as Record<string, unknown>, 'source'),
    target: normalizeNarrativeRefInput(input.target as Record<string, unknown>, 'target'),
    summary: normalizeRequiredStringValue(input.summary, 'summary'),
    ...(input.visibility !== undefined
      ? { visibility: normalizeVisibilityValue(input.visibility, 'visibility') }
      : {}),
    ...(input.promotion !== undefined
      ? { promotion: normalizeNarrativePromotionValue(input.promotion, 'promotion') }
      : {}),
    ...(input.strengthValue !== undefined ? { strengthValue: Number(input.strengthValue) } : {}),
    ...(input.rankKey !== undefined
      ? { rankKey: normalizeRequiredStringValue(input.rankKey, 'rankKey') }
      : {})
  };
}

function normalizeRecordNarrativeConsequenceInput(
  input: Record<string, unknown>
): RecordNarrativeConsequenceToolInput {
  const subject =
    input.subject && typeof input.subject === 'object' && !Array.isArray(input.subject)
      ? normalizeNarrativeRefInput(input.subject as Record<string, unknown>, 'subject')
      : undefined;
  const target =
    input.target && typeof input.target === 'object' && !Array.isArray(input.target)
      ? normalizeNarrativeRefInput(input.target as Record<string, unknown>, 'target')
      : undefined;

  if (!input.detail || typeof input.detail !== 'object' || Array.isArray(input.detail)) {
    throw new Error('detail must be an object');
  }

  return {
    kind: normalizeRequiredStringValue(input.kind, 'kind'),
    ...(subject ? { subject } : {}),
    ...(target ? { target } : {}),
    scope: normalizeNarrativeScopeValue(input.scope, 'scope'),
    summary: normalizeRequiredStringValue(input.summary, 'summary'),
    detail: input.detail as Record<string, unknown>,
    ...(input.visibility !== undefined
      ? { visibility: normalizeVisibilityValue(input.visibility, 'visibility') }
      : {}),
    ...(input.promotion !== undefined
      ? { promotion: normalizeNarrativePromotionValue(input.promotion, 'promotion') }
      : {})
  };
}

function normalizeAdvanceNarrativeThreadInput(
  input: Record<string, unknown>
): AdvanceNarrativeThreadToolInput {
  const subject =
    input.subject && typeof input.subject === 'object' && !Array.isArray(input.subject)
      ? normalizeNarrativeRefInput(input.subject as Record<string, unknown>, 'subject')
      : undefined;
  const target =
    input.target && typeof input.target === 'object' && !Array.isArray(input.target)
      ? normalizeNarrativeRefInput(input.target as Record<string, unknown>, 'target')
      : undefined;

  return {
    ...(input.threadId !== undefined
      ? { threadId: normalizeRequiredStringValue(input.threadId, 'threadId') }
      : {}),
    kind: normalizeRequiredStringValue(input.kind, 'kind'),
    title: normalizeRequiredStringValue(input.title, 'title'),
    ...(subject ? { subject } : {}),
    ...(target ? { target } : {}),
    summary: normalizeRequiredStringValue(input.summary, 'summary'),
    ...(input.visibility !== undefined
      ? { visibility: normalizeVisibilityValue(input.visibility, 'visibility') }
      : {}),
    ...(input.promotion !== undefined
      ? { promotion: normalizeNarrativePromotionValue(input.promotion, 'promotion') }
      : {}),
    ...(input.nextStatus !== undefined
      ? { nextStatus: normalizeNarrativeThreadNextStatusValue(input.nextStatus, 'nextStatus') }
      : {})
  };
}

function normalizePromoteNarrativeStateInput(
  input: Record<string, unknown>
): PromoteNarrativeStateToolInput {
  return {
    stateType: normalizeNarrativeStateTypeValue(input.stateType, 'stateType'),
    stateId: normalizeRequiredStringValue(input.stateId, 'stateId'),
    promotion: normalizeNarrativePromotionValue(input.promotion, 'promotion')
  };
}

function normalizeResolveNarrativeStateInput(
  input: Record<string, unknown>
): ResolveNarrativeStateToolInput {
  return {
    stateType: normalizeNarrativeStateTypeValue(input.stateType, 'stateType'),
    stateId: normalizeRequiredStringValue(input.stateId, 'stateId'),
    terminalStatus: normalizeNarrativeTerminalStatusValue(input.terminalStatus, 'terminalStatus'),
    reasonCode: normalizeReasonCode(input.reasonCode),
    ...(input.replacementStateId
      ? {
          replacementStateId: normalizeRequiredStringValue(
            input.replacementStateId,
            'replacementStateId'
          )
        }
      : {})
  };
}

function normalizeRecordNarrativeInfluenceInput(
  input: Record<string, unknown>
): RecordNarrativeInfluenceToolInput {
  return {
    stateIds: normalizeRequiredStringArray(input.stateIds, 'stateIds'),
    ...(input.outcomeEventId !== undefined && input.outcomeEventId !== null
      ? { outcomeEventId: normalizeOutcomeEventId(input.outcomeEventId) }
      : {}),
    summary: normalizeRequiredStringValue(input.summary, 'summary')
  };
}

export function createLegacyToolRegistry(deps: ToolDeps) {
  return {
    async execute(name: string, input: Record<string, unknown>) {
      switch (name) {
        case 'register_narrative_ref':
          if (!deps.registerNarrativeRef) {
            throw new Error('Narrative tool not configured: register_narrative_ref');
          }

          return deps.registerNarrativeRef(normalizeRegisterNarrativeRefInput(input));
        case 'upsert_relationship_state':
          if (!deps.upsertRelationshipState) {
            throw new Error('Narrative tool not configured: upsert_relationship_state');
          }

          return deps.upsertRelationshipState(normalizeUpsertRelationshipStateInput(input));
        case 'record_narrative_consequence':
          if (!deps.recordNarrativeConsequence) {
            throw new Error('Narrative tool not configured: record_narrative_consequence');
          }

          return deps.recordNarrativeConsequence(normalizeRecordNarrativeConsequenceInput(input));
        case 'advance_narrative_thread':
          if (!deps.advanceNarrativeThread) {
            throw new Error('Narrative tool not configured: advance_narrative_thread');
          }

          return deps.advanceNarrativeThread(normalizeAdvanceNarrativeThreadInput(input));
        case 'promote_narrative_state':
          if (!deps.promoteNarrativeState) {
            throw new Error('Narrative tool not configured: promote_narrative_state');
          }

          return deps.promoteNarrativeState(normalizePromoteNarrativeStateInput(input));
        case 'resolve_narrative_state':
          if (!deps.resolveNarrativeState) {
            throw new Error('Narrative tool not configured: resolve_narrative_state');
          }

          return deps.resolveNarrativeState(normalizeResolveNarrativeStateInput(input));
        case 'list_narrative_state':
          if (!deps.listNarrativeState) {
            throw new Error('Narrative tool not configured: list_narrative_state');
          }

          return deps.listNarrativeState({});
        case 'record_narrative_influence':
          if (!deps.recordNarrativeInfluence) {
            throw new Error('Narrative tool not configured: record_narrative_influence');
          }

          return deps.recordNarrativeInfluence(normalizeRecordNarrativeInfluenceInput(input));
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
            encounterId: input.encounterId
              ? toolValueToString(input.encounterId, 'encounterId')
              : undefined,
            counterKey: String(input.counterKey),
            combatants: Array.isArray(input.combatants)
              ? input.combatants.map((combatant) => {
                  const combatantRecord = combatant as Record<string, unknown>;
                  const subjectRecord = combatantRecord.subject as Record<string, unknown>;

                  return {
                    combatantId: String(combatantRecord.combatantId),
                    displayName: String(combatantRecord.displayName),
                    subject: {
                      kind: String(subjectRecord.kind) as 'character' | 'encounter_entity',
                      id: String(subjectRecord.id)
                    },
                    ...(typeof combatantRecord.sideKey === 'string'
                      ? { sideKey: combatantRecord.sideKey }
                      : {})
                  };
                })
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
            subject: {
              kind: String((input.subject as Record<string, unknown>).kind) as
                'character' | 'encounter_entity',
              id: String((input.subject as Record<string, unknown>).id)
            },
            ...(typeof input.sideKey === 'string' ? { sideKey: input.sideKey } : {})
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
            travelStateId: input.travelStateId
              ? toolValueToString(input.travelStateId, 'travelStateId')
              : undefined,
            paceId: String(input.paceId)
          });
        case 'start_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_rest');
          }

          return deps.executeCadence({
            kind: 'start_rest',
            restStateId: input.restStateId
              ? toolValueToString(input.restStateId, 'restStateId')
              : undefined,
            restKindId: String(input.restKindId),
            subjects: normalizeStartRestSubjects(input.subjects)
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

function isToolInputObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Temporary bridge while tools migrate into `src/tools/`: tools in the new registry run there,
 * every other name falls through to the legacy `switch`.
 */
export function bridgeToolRegistries(
  next: ToolRegistry,
  legacy: { execute(name: string, input: Record<string, unknown>): Promise<unknown> }
): ToolRegistry {
  const migratedNames = new Set(next.tools.map((tool) => tool.name));

  return {
    tools: next.tools,
    async execute(name, input) {
      if (migratedNames.has(name)) {
        return next.execute(name, input);
      }

      if (!isToolInputObject(input)) {
        throw new Error(`Invalid arguments for tool ${name}: expected an object`);
      }

      return legacy.execute(name, input);
    }
  };
}

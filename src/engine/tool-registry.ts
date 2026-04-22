import { z } from 'zod';
import { visibilitySchema, type Visibility } from '../audit/types.js';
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
import { narrativeRefKindSchema } from '../narrative-state/types.js';

export type GetCharacterRuntimeStateToolInput = {
  characterId: string;
};

export type GetCompendiumEntryToolInput = {
  kind: string;
  idOrName: string;
};

export type SearchCompendiumToolInput = {
  kind: string;
  query?: string;
  filters?: Array<{ key: string; equals: string | number | boolean }>;
};

export type GetRelatedCompendiumToolInput = {
  ref: { kind: string; id: string };
  direction?: 'outbound' | 'reverse';
  relationshipKinds?: string[];
  targetKinds?: string[];
  limit?: number;
};

export type BuildPlayRulesBundleToolInput = {
  recipeId: string;
  focusRefs: Array<{ kind: string; id: string }>;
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

const narrativeStateIdRawSchema = z.union([
  z.string().trim().min(1),
  z.number().finite(),
  z.bigint()
]);

const narrativeRegisterRefKindSchema = z.enum(['npc', 'location']);
const narrativePromotionSchema = z.enum(['none', 'gm_context', 'mechanical_candidate']);
const narrativeScopeSchema = z.enum(['scene', 'session', 'campaign']);
const narrativeStateTypeSchema = z.enum(['relationship', 'consequence', 'thread']);
const narrativeThreadNextStatusSchema = z.enum(['open', 'advanced']);
const narrativeTerminalStatusSchema = z.enum(['retired', 'superseded', 'resolved', 'closed']);
type NarrativePromotion = z.infer<typeof narrativePromotionSchema>;

type ToolDeps = {
  lookupRule: (query: string) => Promise<unknown>;
  getCompendiumEntry?: (input: GetCompendiumEntryToolInput) => Promise<unknown>;
  searchCompendium?: (input: SearchCompendiumToolInput) => Promise<unknown>;
  getRelatedCompendium?: (input: GetRelatedCompendiumToolInput) => Promise<unknown>;
  buildPlayRulesBundle?: (input: BuildPlayRulesBundleToolInput) => Promise<unknown>;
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

function normalizeRequiredStringValue(value: unknown, label: string) {
  const result = narrativeStateIdRawSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return String(result.data).trim();
}

function normalizePackScopedRef(
  value: unknown,
  label: string
): GetRelatedCompendiumToolInput['ref'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }

  const typedValue = value as Record<string, unknown>;

  return {
    kind: normalizeRequiredStringValue(typedValue.kind, `${label}.kind`),
    id: normalizeRequiredStringValue(typedValue.id, `${label}.id`)
  };
}

function normalizePackScopedRefArray(
  value: unknown,
  label: string
): BuildPlayRulesBundleToolInput['focusRefs'] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`);
  }

  return value.map((entry, index) => normalizePackScopedRef(entry, `${label}[${index}]`));
}

function normalizeCompendiumFilters(
  value: unknown
): SearchCompendiumToolInput['filters'] {
  if (!Array.isArray(value)) {
    throw new Error('filters must be an array');
  }

  return value.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`filters[${index}] must be an object`);
    }

    const typedEntry = entry as Record<string, unknown>;
    const equals = typedEntry.equals;

    if (
      typeof equals !== 'string' &&
      typeof equals !== 'number' &&
      typeof equals !== 'boolean'
    ) {
      throw new Error(`filters[${index}].equals must be a string, number, or boolean`);
    }

    return {
      key: normalizeRequiredStringValue(typedEntry.key, `filters[${index}].key`),
      equals
    };
  });
}

function normalizeRelatedDirection(
  value: unknown
): GetRelatedCompendiumToolInput['direction'] {
  if (value === undefined) {
    return 'outbound';
  }

  if (value === 'outbound' || value === 'reverse') {
    return value;
  }

  throw new Error('direction must be outbound or reverse');
}

function normalizeVisibilityValue(value: unknown, label: string): Visibility {
  const result = visibilitySchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be one of ${visibilitySchema.options.join(', ')}`);
  }

  return result.data;
}

function normalizeRegisterNarrativeRefKindValue(
  value: unknown,
  label: string
): 'npc' | 'location' {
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
    throw new Error(`${label} must be one of ${narrativeThreadNextStatusSchema.options.join(', ')}`);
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

  return input.map((value, index) =>
    normalizeRequiredStringValue(value, `${label}[${index}]`)
  );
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
    ...(input.strengthValue !== undefined
      ? { strengthValue: Number(input.strengthValue) }
      : {}),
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
    ...(input.threadId !== undefined ? { threadId: normalizeRequiredStringValue(input.threadId, 'threadId') } : {}),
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
      ? { replacementStateId: normalizeRequiredStringValue(input.replacementStateId, 'replacementStateId') }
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
        case 'get_compendium_entry':
          if (!deps.getCompendiumEntry) {
            throw new Error('Compendium tool not configured: get_compendium_entry');
          }

          return deps.getCompendiumEntry({
            kind: normalizeRequiredStringValue(input.kind, 'kind'),
            idOrName: normalizeRequiredStringValue(input.idOrName, 'idOrName')
          });
        case 'search_compendium':
          if (!deps.searchCompendium) {
            throw new Error('Compendium tool not configured: search_compendium');
          }

          return deps.searchCompendium({
            kind: normalizeRequiredStringValue(input.kind, 'kind'),
            ...(input.query !== undefined
              ? { query: normalizeRequiredStringValue(input.query, 'query') }
              : {}),
            ...(input.filters !== undefined
              ? { filters: normalizeCompendiumFilters(input.filters) }
              : {})
          });
        case 'get_related_compendium':
          if (!deps.getRelatedCompendium) {
            throw new Error('Compendium tool not configured: get_related_compendium');
          }

          return deps.getRelatedCompendium({
            ref: normalizePackScopedRef(input.ref, 'ref'),
            direction: normalizeRelatedDirection(input.direction),
            ...(input.relationshipKinds !== undefined
              ? {
                  relationshipKinds: normalizeRequiredStringArray(
                    input.relationshipKinds,
                    'relationshipKinds'
                  )
                }
              : {}),
            ...(input.targetKinds !== undefined
              ? { targetKinds: normalizeRequiredStringArray(input.targetKinds, 'targetKinds') }
              : {}),
            ...(input.limit !== undefined ? { limit: Number(input.limit) } : {})
          });
        case 'build_play_rules_bundle':
          if (!deps.buildPlayRulesBundle) {
            throw new Error('Compendium tool not configured: build_play_rules_bundle');
          }

          return deps.buildPlayRulesBundle({
            recipeId: normalizeRequiredStringValue(input.recipeId, 'recipeId'),
            focusRefs: normalizePackScopedRefArray(input.focusRefs, 'focusRefs')
          });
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

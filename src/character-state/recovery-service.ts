import { z } from 'zod';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { RemoveEffectResult, EffectStateService } from './effect-state-service.js';
import type { ResourceMutationResult, ResourceStateService } from './resource-state-service.js';
import { normalizeReasonCode } from './resource-state-service.js';
import type { EffectDefinition, RecoveryDefinition, ResourceDefinition } from './types.js';

const nonEmptyStringSchema = z.string().trim().min(1);
const positiveIntegerSchema = z.number().finite().int().positive();

const recoveryContextSchema = z
  .object({
    elapsed: z
      .object({
        unit: nonEmptyStringSchema,
        amount: positiveIntegerSchema
      })
      .strict(),
    interrupted: z.boolean()
  })
  .strict();

export type RecoveryContext = z.infer<typeof recoveryContextSchema>;

export function parseRecoveryContext(input: unknown): RecoveryContext {
  const result = recoveryContextSchema.safeParse(input);

  if (!result.success) {
    throw new Error('Invalid recovery context');
  }

  return result.data;
}

export type RecoveryApplicationResult = {
  subject: RuntimeSubjectRef;
  characterId?: string;
  recoveryId: string;
  reasonCode: string;
  resourceChanges: ResourceMutationResult[];
  effectChanges: RemoveEffectResult[];
};

export type RecoveryStateService = {
  applyRecovery(
    input:
      | {
          subject: RuntimeSubjectRef;
          recoveryId: string;
          context: unknown;
          reasonCode: string;
        }
      | {
          characterId: string;
          recoveryId: string;
          context: unknown;
          reasonCode: string;
        }
  ): RecoveryApplicationResult;
};

type RecoveryTransactionRunner = <T>(work: () => T) => T;

type RecoveryServiceDeps = {
  recoveries: RecoveryDefinition[];
  resourceDefinitions: Pick<ResourceDefinition, 'id'>[];
  effectDefinitions: Pick<EffectDefinition, 'id'>[];
  resourceService: Pick<
    ResourceStateService,
    'listResources' | 'listCharacterResources' | 'restoreResource' | 'setResourceValue'
  >;
  effectService: Pick<EffectStateService, 'listEffects' | 'listCharacterEffects' | 'removeEffect'>;
  transaction: RecoveryTransactionRunner;
};

function buildRecoveryDefinitionMap(recoveries: RecoveryDefinition[]) {
  return new Map(recoveries.map((recovery) => [recovery.id, recovery] as const));
}

function buildIdSet(definitions: Pick<ResourceDefinition | EffectDefinition, 'id'>[]) {
  return new Set(definitions.map((definition) => definition.id));
}

function assertRecoveryTargetsKnown(input: {
  recoveries: RecoveryDefinition[];
  resourceDefinitions: Pick<ResourceDefinition, 'id'>[];
  effectDefinitions: Pick<EffectDefinition, 'id'>[];
}) {
  const resourceIds = buildIdSet(input.resourceDefinitions);
  const effectIds = buildIdSet(input.effectDefinitions);

  for (const recovery of input.recoveries) {
    for (const change of recovery.resourceChanges) {
      if (!resourceIds.has(change.resourceId)) {
        throw new Error(`Unknown resource definition: ${change.resourceId}`);
      }
    }

    for (const change of recovery.effectChanges) {
      if (!effectIds.has(change.effectId)) {
        throw new Error(`Unknown effect definition: ${change.effectId}`);
      }
    }
  }
}

function getRecoveryDefinition(
  recoveryDefinitions: Map<string, RecoveryDefinition>,
  recoveryId: string
) {
  const recovery = recoveryDefinitions.get(recoveryId);

  if (!recovery) {
    throw new Error(`Unknown recovery definition: ${recoveryId}`);
  }

  return recovery;
}

function formatSubject(subject: RuntimeSubjectRef) {
  return `${subject.kind}:${subject.id}`;
}

function getRuntimeResourceRow(
  resourceService: Pick<ResourceStateService, 'listResources'>,
  subject: RuntimeSubjectRef,
  resourceId: string
) {
  const row = resourceService
    .listResources(subject)
    .find((entry) => entry.resourceId === resourceId);

  if (!row) {
    throw new Error(
      `Missing runtime resource row for subject ${formatSubject(subject)} and resource ${resourceId}`
    );
  }

  return row;
}

function buildNoopRestoredResourceResult(input: {
  row: {
    subject: RuntimeSubjectRef;
    resourceId: string;
    currentValue: number;
    maxValue: number;
    visibility: ResourceMutationResult['visibility'];
  };
  reasonCode: string;
}): ResourceMutationResult {
  return {
    subject: input.row.subject,
    resourceId: input.row.resourceId,
    changeKind: 'restored',
    before: {
      currentValue: input.row.currentValue,
      maxValue: input.row.maxValue
    },
    after: {
      currentValue: input.row.currentValue,
      maxValue: input.row.maxValue
    },
    reasonCode: input.reasonCode,
    visibility: input.row.visibility
  };
}

function applyResourceChange(input: {
  subject: RuntimeSubjectRef;
  reasonCode: string;
  change: RecoveryDefinition['resourceChanges'][number];
  resourceService: RecoveryServiceDeps['resourceService'];
}) {
  const row = getRuntimeResourceRow(input.resourceService, input.subject, input.change.resourceId);

  switch (input.change.mode) {
    case 'restore_to_max': {
      const missingAmount = row.maxValue - row.currentValue;

      if (missingAmount <= 0) {
        return buildNoopRestoredResourceResult({
          row,
          reasonCode: input.reasonCode
        });
      }

      return input.resourceService.restoreResource({
        subject: input.subject,
        resourceId: input.change.resourceId,
        amount: missingAmount,
        reasonCode: input.reasonCode
      });
    }
    case 'restore_by_amount': {
      if (input.change.amount === 0) {
        return buildNoopRestoredResourceResult({
          row,
          reasonCode: input.reasonCode
        });
      }

      return input.resourceService.restoreResource({
        subject: input.subject,
        resourceId: input.change.resourceId,
        amount: input.change.amount,
        reasonCode: input.reasonCode
      });
    }
    case 'set_to_value':
      return input.resourceService.setResourceValue({
        subject: input.subject,
        resourceId: input.change.resourceId,
        value: input.change.value,
        reasonCode: input.reasonCode
      });
    default:
      throw new Error('Unknown recovery resource change');
  }
}

function applyEffectChanges(input: {
  subject: RuntimeSubjectRef;
  reasonCode: string;
  effectService: RecoveryServiceDeps['effectService'];
  recovery: RecoveryDefinition;
}) {
  const effectChanges: RemoveEffectResult[] = [];

  for (const change of input.recovery.effectChanges) {
    const activeEffects = input.effectService
      .listEffects(input.subject)
      .filter((effect) => effect.effectId === change.effectId);

    for (const effect of activeEffects) {
      effectChanges.push(
        input.effectService.removeEffect({
          effectStateId: effect.id,
          reasonCode: input.reasonCode
        })
      );
    }
  }

  return effectChanges;
}

function normalizeSubject(input: { subject: RuntimeSubjectRef } | { characterId: string }) {
  if ('subject' in input) {
    return input.subject;
  }

  return {
    kind: 'character' as const,
    id: input.characterId
  };
}

export function createRecoveryService(input: RecoveryServiceDeps): RecoveryStateService {
  assertRecoveryTargetsKnown(input);
  const recoveryDefinitions = buildRecoveryDefinitionMap(input.recoveries);

  return {
    applyRecovery(inputValue) {
      const subject = normalizeSubject(inputValue);
      const { recoveryId, context, reasonCode } = inputValue;
      const normalizedReasonCode = normalizeReasonCode(reasonCode);
      const normalizedContext = parseRecoveryContext(context);
      const recovery = getRecoveryDefinition(recoveryDefinitions, recoveryId);

      if (recovery.requirements.minimumElapsed.unit !== normalizedContext.elapsed.unit) {
        throw new Error(`Recovery unit mismatch for ${recoveryId}`);
      }

      if (normalizedContext.elapsed.amount < recovery.requirements.minimumElapsed.amount) {
        throw new Error(`Recovery minimum elapsed time not met for ${recoveryId}`);
      }

      if (recovery.requirements.interruptionsInvalidate && normalizedContext.interrupted) {
        throw new Error(`Recovery interrupted: ${recoveryId}`);
      }

      return input.transaction(() => {
        const resourceChanges = recovery.resourceChanges.map((change) =>
          applyResourceChange({
            subject,
            reasonCode: normalizedReasonCode,
            change,
            resourceService: input.resourceService
          })
        );
        const effectChanges = applyEffectChanges({
          subject,
          reasonCode: normalizedReasonCode,
          effectService: input.effectService,
          recovery
        });

        return {
          subject,
          ...(subject.kind === 'character' ? { characterId: subject.id } : {}),
          recoveryId,
          reasonCode: normalizedReasonCode,
          resourceChanges,
          effectChanges
        };
      });
    }
  };
}

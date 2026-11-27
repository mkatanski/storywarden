import { z } from 'zod';
import type { TransactionRunner } from '#infra/db/database.js';
import type { RuntimeSubjectRef } from '../runtime-subject.js';
import type { RemoveEffectResult, EffectStateService } from './effect-state-service.js';
import type { ResourceMutationResult, ResourceStateService } from './resource-state-service.js';
import { normalizeReasonCode } from './resource-state-service.js';
import type {
  EffectDefinition,
  RecoveryDefinition,
  RecoveryResourceChange,
  ResourceDefinition
} from './types.js';

const nonEmptyStringSchema = z.string().trim().min(1);
const positiveIntegerSchema = z.number().int().positive();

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
  recoveryId: string;
  reasonCode: string;
  resourceChanges: ResourceMutationResult[];
  effectChanges: RemoveEffectResult[];
};

/** Input of `RecoveryStateService.applyRecovery`. The context is checked when it is applied. */
export type ApplyRecoveryInput = {
  subject: RuntimeSubjectRef;
  recoveryId: string;
  context: unknown;
  reasonCode: string;
};

export type RecoveryServiceDeps = {
  recoveries: RecoveryDefinition[];
  resourceDefinitions: Pick<ResourceDefinition, 'id'>[];
  effectDefinitions: Pick<EffectDefinition, 'id'>[];
  resourceService: Pick<
    ResourceStateService,
    'listResources' | 'restoreResource' | 'setResourceValue'
  >;
  effectService: Pick<EffectStateService, 'listEffects' | 'removeEffect'>;
  transaction: TransactionRunner;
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

/**
 * Applies a recovery from the campaign's definitions to a subject: checks the elapsed time and
 * interruption against its requirements, then changes its resources and removes its effects in one
 * transaction.
 */
export class RecoveryStateService {
  private readonly recoveryDefinitions: Map<string, RecoveryDefinition>;

  constructor(private readonly deps: RecoveryServiceDeps) {
    assertRecoveryTargetsKnown(deps);
    this.recoveryDefinitions = buildRecoveryDefinitionMap(deps.recoveries);
  }

  applyRecovery({
    subject,
    recoveryId,
    context,
    reasonCode
  }: ApplyRecoveryInput): RecoveryApplicationResult {
    const normalizedReasonCode = normalizeReasonCode(reasonCode);
    const normalizedContext = parseRecoveryContext(context);
    const recovery = getRecoveryDefinition(this.recoveryDefinitions, recoveryId);

    if (recovery.requirements.minimumElapsed.unit !== normalizedContext.elapsed.unit) {
      throw new Error(`Recovery unit mismatch for ${recoveryId}`);
    }

    if (normalizedContext.elapsed.amount < recovery.requirements.minimumElapsed.amount) {
      throw new Error(`Recovery minimum elapsed time not met for ${recoveryId}`);
    }

    if (recovery.requirements.interruptionsInvalidate && normalizedContext.interrupted) {
      throw new Error(`Recovery interrupted: ${recoveryId}`);
    }

    return this.deps.transaction(() => {
      const resourceChanges = recovery.resourceChanges.map((change) =>
        this.applyResourceChange(subject, normalizedReasonCode, change)
      );
      const effectChanges = this.applyEffectChanges(subject, normalizedReasonCode, recovery);

      return {
        subject,
        recoveryId,
        reasonCode: normalizedReasonCode,
        resourceChanges,
        effectChanges
      };
    });
  }

  private applyResourceChange(
    subject: RuntimeSubjectRef,
    reasonCode: string,
    change: RecoveryResourceChange
  ): ResourceMutationResult {
    const row = this.getRuntimeResourceRow(subject, change.resourceId);

    switch (change.mode) {
      case 'restore_to_max': {
        const missingAmount = row.maxValue - row.currentValue;

        if (missingAmount <= 0) {
          return buildNoopRestoredResourceResult({ row, reasonCode });
        }

        return this.deps.resourceService.restoreResource({
          subject,
          resourceId: change.resourceId,
          amount: missingAmount,
          reasonCode
        });
      }
      case 'restore_by_amount': {
        if (change.amount === 0) {
          return buildNoopRestoredResourceResult({ row, reasonCode });
        }

        return this.deps.resourceService.restoreResource({
          subject,
          resourceId: change.resourceId,
          amount: change.amount,
          reasonCode
        });
      }
      case 'set_to_value':
        return this.deps.resourceService.setResourceValue({
          subject,
          resourceId: change.resourceId,
          value: change.value,
          reasonCode
        });
      default:
        throw new Error('Unknown recovery resource change');
    }
  }

  private applyEffectChanges(
    subject: RuntimeSubjectRef,
    reasonCode: string,
    recovery: RecoveryDefinition
  ): RemoveEffectResult[] {
    const effectChanges: RemoveEffectResult[] = [];

    for (const change of recovery.effectChanges) {
      const activeEffects = this.deps.effectService
        .listEffects(subject)
        .filter((effect) => effect.effectId === change.effectId);

      for (const effect of activeEffects) {
        effectChanges.push(
          this.deps.effectService.removeEffect({
            effectStateId: effect.id,
            reasonCode
          })
        );
      }
    }

    return effectChanges;
  }

  private getRuntimeResourceRow(subject: RuntimeSubjectRef, resourceId: string) {
    const row = this.deps.resourceService
      .listResources(subject)
      .find((entry) => entry.resourceId === resourceId);

    if (!row) {
      throw new Error(
        `Missing runtime resource row for subject ${formatSubject(subject)} and resource ${resourceId}`
      );
    }

    return row;
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createRecoveryService(deps: RecoveryServiceDeps): RecoveryStateService {
  return new RecoveryStateService(deps);
}

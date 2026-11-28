import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { EffectStateService, type RemoveEffectResult } from './effect-state.service';
import {
  ResourceStateService,
  type ResourceMutationResult,
  normalizeReasonCode
} from './resource-state.service';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import type {
  EffectDefinition,
  RecoveryDefinition,
  RecoveryResourceChange,
  ResourceDefinition
} from '../../domain/character-state.types';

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
 * Applies a recovery from the definitions of the campaign's pinned module to a subject: checks the
 * elapsed time and interruption against its requirements, then changes its resources and removes
 * its effects in one transaction. A recovery that names a resource or effect the module does not
 * define is refused before anything else.
 */
@Injectable()
export class RecoveryStateService {
  constructor(
    private readonly systems: CharactersSystemSource,
    private readonly resourceService: ResourceStateService,
    private readonly effectService: EffectStateService,
    private readonly transaction: TransactionRunner
  ) {}

  applyRecovery(
    campaign: CampaignContext,
    { subject, recoveryId, context, reasonCode }: ApplyRecoveryInput
  ): RecoveryApplicationResult {
    const recoveryDefinitions = this.recoveryDefinitions(campaign);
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

    return this.transaction.run(() => {
      const resourceChanges = recovery.resourceChanges.map((change) =>
        this.applyResourceChange(campaign, subject, normalizedReasonCode, change)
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

  /** The module's recoveries by id, once each names only resources and effects it defines. */
  private recoveryDefinitions(campaign: CampaignContext): Map<string, RecoveryDefinition> {
    const system = this.systems.get(campaign.system);

    assertRecoveryTargetsKnown({
      recoveries: system.resources.recoveries,
      resourceDefinitions: system.resources.resources,
      effectDefinitions: system.effects.effects
    });
    return buildRecoveryDefinitionMap(system.resources.recoveries);
  }

  private applyResourceChange(
    campaign: CampaignContext,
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

        return this.resourceService.restoreResource(campaign, {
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

        return this.resourceService.restoreResource(campaign, {
          subject,
          resourceId: change.resourceId,
          amount: change.amount,
          reasonCode
        });
      }
      case 'set_to_value':
        return this.resourceService.setResourceValue(campaign, {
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
      const activeEffects = this.effectService
        .listEffects(subject)
        .filter((effect) => effect.effectId === change.effectId);

      for (const effect of activeEffects) {
        effectChanges.push(
          this.effectService.removeEffect({
            effectStateId: effect.id,
            reasonCode
          })
        );
      }
    }

    return effectChanges;
  }

  private getRuntimeResourceRow(subject: RuntimeSubjectRef, resourceId: string) {
    const row = this.resourceService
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

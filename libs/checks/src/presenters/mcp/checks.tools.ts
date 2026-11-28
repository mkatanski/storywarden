import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import type { EventLogRepository } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CheckResult } from '../../domain/check.types';
import type { ChecksService } from '../../application/checks.service';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';

const checkVisibilitySchema = z.enum(['public', 'hidden']);

const rollEdgeSchema = z.object({
  advantageCount: z.number().int().min(0),
  disadvantageCount: z.number().int().min(0)
});

const participantRequestInputSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.enum(['rolled', 'hidden_roll']),
    seed: z.number().int(),
    edge: rollEdgeSchema.optional()
  }),
  z.object({
    source: z.literal('passive'),
    reasonCode: nonEmptyStringInputSchema
  }),
  z.object({
    source: z.literal('auto'),
    reasonCode: nonEmptyStringInputSchema
  })
]);

const checkModifierSchema = z.object({
  label: z.string().min(1),
  value: z.number(),
  source: z.enum(['profile', 'module_sheet', 'derived_cache', 'ad_hoc'])
});

const checkRollSchema = z.object({
  notation: z.enum(['1d20', '2d20']),
  seed: z.number().int(),
  rolls: z.array(z.number().int()),
  kept: z.array(z.number().int()),
  dropped: z.array(z.number().int()).optional(),
  modifier: z.number(),
  total: z.number(),
  naturalD20: z.number().int()
});

const difficultyTargetOutputSchema = z.object({
  kind: z.literal('dc'),
  value: z.number(),
  label: z.string().min(1).optional(),
  visibility: checkVisibilitySchema
});

const difficultyTargetInputSchema = z.object({
  kind: z.literal('dc'),
  value: z.number(),
  label: nonEmptyStringInputSchema.optional(),
  visibility: checkVisibilitySchema
});

const attackTargetSchema = z.object({
  kind: z.enum(['armor_class', 'dc']),
  value: z.number(),
  visibility: checkVisibilitySchema
});

const opposedTotalTargetSchema = z.object({
  kind: z.literal('opposed_total'),
  participant: z.literal('opponent'),
  value: z.number(),
  visibility: checkVisibilitySchema
});

export const checkResultSchema = z.object({
  kind: z.enum(['check', 'save', 'attack', 'contest']),
  profileId: z.string().min(1),
  sourceOfResolution: z.enum(['rolled', 'hidden_roll', 'passive', 'auto']),
  rollVisibility: checkVisibilitySchema,
  classification: z.enum(['success', 'success_with_cost', 'failure']),
  appliedRollMode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  reasonCode: z.string().min(1).optional(),
  actorSubject: runtimeSubjectRefOutputSchema,
  opponentSubject: runtimeSubjectRefOutputSchema.optional(),
  rolls: z.array(checkRollSchema),
  modifiers: z.array(checkModifierSchema),
  opponentModifiers: z.array(checkModifierSchema).optional(),
  total: z.number(),
  target: z.union([difficultyTargetOutputSchema, attackTargetSchema, opposedTotalTargetSchema]),
  specialFlags: z.array(z.enum(['nat_1', 'nat_20']))
});

const requestedClassificationSchema = z.literal('success_with_cost').optional();

const resolveCheckInput = z.object({
  profileId: nonEmptyStringInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  actor: participantRequestInputSchema,
  target: difficultyTargetInputSchema,
  requestedClassification: requestedClassificationSchema
});

const resolveSaveInput = z.object({
  profileId: nonEmptyStringInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  actor: participantRequestInputSchema,
  target: difficultyTargetInputSchema,
  requestedClassification: requestedClassificationSchema
});

const resolveAttackInput = z.object({
  profileId: nonEmptyStringInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  opponentSubject: runtimeSubjectRefInputSchema.optional(),
  actor: participantRequestInputSchema,
  targetOverride: attackTargetSchema.optional(),
  targetVisibility: checkVisibilitySchema.optional(),
  requestedClassification: requestedClassificationSchema
});

const resolveContestInput = z.object({
  profileId: nonEmptyStringInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  opponentSubject: runtimeSubjectRefInputSchema,
  actor: participantRequestInputSchema,
  opponent: participantRequestInputSchema,
  requestedClassification: requestedClassificationSchema
});

function checkEventVisibility(result: CheckResult) {
  return result.rollVisibility === 'hidden' || result.target.visibility === 'hidden'
    ? 'gm_hidden'
    : 'public';
}

/**
 * The tools that resolve checks, saves, attacks and contests in the session's campaign through the
 * checks service, and log each result in the session's event log, hidden from players when its
 * roll or its target is hidden.
 */
export class ChecksTools {
  constructor(
    /** The session the tools serve, as it is at the moment of the call. */
    private readonly session: () => SessionContext,
    private readonly checksService: Pick<
      ChecksService,
      'resolveCheck' | 'resolveSave' | 'resolveAttack' | 'resolveContest'
    >,
    private readonly eventLog: Pick<EventLogRepository, 'append'>
  ) {}

  @Tool({
    name: 'resolve_check',
    description: 'Resolve a module-defined check deterministically.',
    input: resolveCheckInput,
    output: checkResultSchema
  })
  resolveCheck(
    input: z.output<typeof resolveCheckInput>
  ): Promise<z.output<typeof checkResultSchema>> {
    return promiseTry(() => {
      const session = this.session();

      return this.logResult(session, this.checksService.resolveCheck(session, input));
    });
  }

  @Tool({
    name: 'resolve_save',
    description: 'Resolve a module-defined save deterministically.',
    input: resolveSaveInput,
    output: checkResultSchema
  })
  resolveSave(
    input: z.output<typeof resolveSaveInput>
  ): Promise<z.output<typeof checkResultSchema>> {
    return promiseTry(() => {
      const session = this.session();

      return this.logResult(session, this.checksService.resolveSave(session, input));
    });
  }

  @Tool({
    name: 'resolve_attack',
    description: 'Resolve a module-defined attack deterministically.',
    input: resolveAttackInput,
    output: checkResultSchema
  })
  resolveAttack(
    input: z.output<typeof resolveAttackInput>
  ): Promise<z.output<typeof checkResultSchema>> {
    return promiseTry(() => {
      const session = this.session();

      return this.logResult(session, this.checksService.resolveAttack(session, input));
    });
  }

  @Tool({
    name: 'resolve_contest',
    description: 'Resolve a module-defined contest deterministically.',
    input: resolveContestInput,
    output: checkResultSchema
  })
  resolveContest(
    input: z.output<typeof resolveContestInput>
  ): Promise<z.output<typeof checkResultSchema>> {
    return promiseTry(() => {
      const session = this.session();

      return this.logResult(session, this.checksService.resolveContest(session, input));
    });
  }

  private logResult<T extends CheckResult>(session: SessionContext, result: T): T {
    this.eventLog.append(
      session.sessionId,
      'resolution_resolved',
      result,
      checkEventVisibility(result)
    );

    return result;
  }
}

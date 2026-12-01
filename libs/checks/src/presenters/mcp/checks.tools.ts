import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { ResolveAttackCommand } from '../../application/commands/resolve-attack.command';
import { ResolveCheckCommand } from '../../application/commands/resolve-check.command';
import { ResolveContestCommand } from '../../application/commands/resolve-contest.command';
import { ResolveSaveCommand } from '../../application/commands/resolve-save.command';
import type { CheckResult, CheckRoll } from '../../domain/check.types';
import { CheckVisibility } from '../../domain/value-objects/check-visibility';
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

// A rolled side takes no seed: Storywarden draws it, and the result's roll reports it.
const participantRequestInputSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.enum(['rolled', 'hidden_roll']),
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
  profileArguments: z.record(z.string(), z.string()).optional(),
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

/** The arguments of the profile's parameters, by name; a profile without parameters takes none. */
const profileArgumentsInputSchema = z.record(z.string(), nonEmptyStringInputSchema).optional();

/** How a resolve tool's description tells the GM where its profile's parameters come from. */
const PROFILE_ARGUMENTS_HINT =
  "Give each parameter of the profile a value in profileArguments; the GM instructions list the module's profiles, their parameters and the values each takes.";

const resolveCheckInput = z.object({
  profileId: nonEmptyStringInputSchema,
  profileArguments: profileArgumentsInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  actor: participantRequestInputSchema,
  target: difficultyTargetInputSchema,
  requestedClassification: requestedClassificationSchema
});

const resolveSaveInput = z.object({
  profileId: nonEmptyStringInputSchema,
  profileArguments: profileArgumentsInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  actor: participantRequestInputSchema,
  target: difficultyTargetInputSchema,
  requestedClassification: requestedClassificationSchema
});

const resolveAttackInput = z.object({
  profileId: nonEmptyStringInputSchema,
  profileArguments: profileArgumentsInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  opponentSubject: runtimeSubjectRefInputSchema.optional(),
  actor: participantRequestInputSchema,
  targetOverride: attackTargetSchema.optional(),
  targetVisibility: checkVisibilitySchema.optional(),
  requestedClassification: requestedClassificationSchema
});

const resolveContestInput = z.object({
  profileId: nonEmptyStringInputSchema,
  profileArguments: profileArgumentsInputSchema,
  actorSubject: runtimeSubjectRefInputSchema,
  opponentSubject: runtimeSubjectRefInputSchema,
  actor: participantRequestInputSchema,
  opponent: participantRequestInputSchema,
  requestedClassification: requestedClassificationSchema
});

/**
 * Whether the players must not see a result: its roll or its target is hidden, which is when the
 * event log stores it as `gm_hidden`.
 */
function isHiddenResult({ rollVisibility, target }: z.output<typeof checkResultSchema>): boolean {
  return CheckVisibility.ofEvent(rollVisibility, target.visibility) === 'gm_hidden';
}

/** What the GM sees of a roll: its dice and seed, without the version of its algorithm. */
function shownRoll({
  notation,
  seed,
  rolls,
  kept,
  dropped,
  modifier,
  total,
  naturalD20
}: CheckRoll): z.output<typeof checkRollSchema> {
  return {
    notation,
    seed,
    rolls,
    kept,
    ...(dropped === undefined ? {} : { dropped }),
    modifier,
    total,
    naturalD20
  };
}

/**
 * What the GM sees of a result. The version of the algorithm that rolled each roll stays in the
 * stored result, which the owner audit lists.
 */
function shownResult(result: CheckResult): z.output<typeof checkResultSchema> {
  return { ...result, rolls: result.rolls.map(shownRoll) };
}

/**
 * The tools that resolve checks, saves, attacks and contests in the session's campaign. Each maps
 * its parsed input and the call's session to a command and dispatches it; the command's handler
 * resolves the request and logs the result, and the tool returns what the GM sees of it. A result
 * with a hidden roll or target is hidden from the players.
 */
@Injectable()
export class ChecksTools {
  constructor(private readonly commandBus: CommandBus) {}

  @Tool({
    name: 'resolve_check',
    description: `Resolve a module-defined check. ${PROFILE_ARGUMENTS_HINT}`,
    input: resolveCheckInput,
    output: checkResultSchema,
    hidesResult: isHiddenResult
  })
  async resolveCheck(
    input: z.output<typeof resolveCheckInput>,
    session: SessionContext
  ): Promise<z.output<typeof checkResultSchema>> {
    return shownResult(await this.commandBus.execute(new ResolveCheckCommand(session, input)));
  }

  @Tool({
    name: 'resolve_save',
    description: `Resolve a module-defined save. ${PROFILE_ARGUMENTS_HINT}`,
    input: resolveSaveInput,
    output: checkResultSchema,
    hidesResult: isHiddenResult
  })
  async resolveSave(
    input: z.output<typeof resolveSaveInput>,
    session: SessionContext
  ): Promise<z.output<typeof checkResultSchema>> {
    return shownResult(await this.commandBus.execute(new ResolveSaveCommand(session, input)));
  }

  @Tool({
    name: 'resolve_attack',
    description: `Resolve a module-defined attack. ${PROFILE_ARGUMENTS_HINT}`,
    input: resolveAttackInput,
    output: checkResultSchema,
    hidesResult: isHiddenResult
  })
  async resolveAttack(
    input: z.output<typeof resolveAttackInput>,
    session: SessionContext
  ): Promise<z.output<typeof checkResultSchema>> {
    return shownResult(await this.commandBus.execute(new ResolveAttackCommand(session, input)));
  }

  @Tool({
    name: 'resolve_contest',
    description: `Resolve a module-defined contest. ${PROFILE_ARGUMENTS_HINT}`,
    input: resolveContestInput,
    output: checkResultSchema,
    hidesResult: isHiddenResult
  })
  async resolveContest(
    input: z.output<typeof resolveContestInput>,
    session: SessionContext
  ): Promise<z.output<typeof checkResultSchema>> {
    return shownResult(await this.commandBus.execute(new ResolveContestCommand(session, input)));
  }
}

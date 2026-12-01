import { z } from 'zod';
import { safeJsonPointerPathSchema } from '@storywarden/shared/util';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { profileParameterIssues, profileParameterSchema } from './profile-parameters';
import type { RollAlgorithm } from './roll-algorithm';

const numericPointerTermSchema = z
  .object({
    label: z.string().min(1),
    source: z.enum(['module_sheet', 'derived_cache']),
    scope: z.enum(['actor', 'opponent']),
    path: safeJsonPointerPathSchema,
    default: z.number().optional()
  })
  .strict();

const numericConstantTermSchema = z
  .object({
    label: z.string().min(1),
    source: z.literal('constant'),
    value: z.number()
  })
  .strict();

export const numericTermSchema = z.union([numericPointerTermSchema, numericConstantTermSchema]);

export const summedValueSchema = z
  .object({
    terms: z.array(numericTermSchema).min(1)
  })
  .strict();

const attackTargetSchema = z
  .object({
    label: z.string().min(1),
    source: z.enum(['module_sheet', 'derived_cache']),
    scope: z.literal('opponent'),
    path: safeJsonPointerPathSchema,
    default: z.number().optional(),
    targetKind: z.enum(['armor_class', 'dc'])
  })
  .strict();

const checkOrSaveProfileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['check', 'save']),
    parameters: z.array(profileParameterSchema).optional(),
    modifier: summedValueSchema,
    passive: summedValueSchema.optional()
  })
  .strict();

const attackProfileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('attack'),
    parameters: z.array(profileParameterSchema).optional(),
    modifier: summedValueSchema,
    target: attackTargetSchema
  })
  .strict();

const contestProfileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('contest'),
    parameters: z.array(profileParameterSchema).optional(),
    actorModifier: summedValueSchema,
    opponentModifier: summedValueSchema,
    ties: z.enum(['actor_wins', 'opponent_wins']),
    actorPassive: summedValueSchema.optional(),
    opponentPassive: summedValueSchema.optional()
  })
  .strict();

export const checkProfileSchema = z.union([
  checkOrSaveProfileSchema,
  attackProfileSchema,
  contestProfileSchema
]);

export const checkProfilesDocumentSchema = z
  .object({
    profiles: z.array(checkProfileSchema).min(1)
  })
  .strict()
  .superRefine((document, ctx) => {
    const seenIds = new Map<string, number>();

    document.profiles.forEach((profile, index) => {
      for (const issue of profileParameterIssues(profile)) {
        ctx.addIssue({
          code: 'custom',
          path: ['profiles', index, 'parameters'],
          message: `Resolution profile ${profile.id}: ${issue}`
        });
      }

      const firstIndex = seenIds.get(profile.id);
      if (firstIndex !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['profiles', index, 'id'],
          message: `Duplicate resolution profile id: ${profile.id}`
        });
        return;
      }

      seenIds.set(profile.id, index);
    });
  });

export type NumericTerm = z.infer<typeof numericTermSchema>;
export type SummedValue = z.infer<typeof summedValueSchema>;
export type CheckProfile = z.infer<typeof checkProfileSchema>;
export type CheckProfileKind = CheckProfile['kind'];

/** The profiles of one kind: `CheckProfileOf<'attack'>` is an attack profile. */
export type CheckProfileOf<K extends CheckProfileKind> = CheckProfile & { kind: K };

/** A runtime subject as a check reads it: its module sheet and derived cache. */
export type CheckSubject = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

export type CheckModifier = {
  label: string;
  value: number;
  source: 'profile' | 'module_sheet' | 'derived_cache' | 'ad_hoc';
};

export type RequestedClassification = 'success_with_cost';

/**
 * The arguments a request gives its profile's parameters, by parameter name: `{ ability: 'wisdom' }`
 * fills the profile's `{ability}` placeholders. A profile without parameters takes none.
 */
export type ProfileArgumentsRequest = {
  profileArguments?: Readonly<Record<string, string>>;
};

type SubjectIdentityRequest = {
  actorSubject: RuntimeSubjectRef;
  opponentSubject?: RuntimeSubjectRef;
};

type SubjectContestIdentityRequest = {
  actorSubject: RuntimeSubjectRef;
  opponentSubject: RuntimeSubjectRef;
};

/**
 * How one side of a resolution gets its total. A rolled side names no seed: the engine draws it
 * (`DrawSeed`), so no request picks what the dice show.
 */
export type ParticipantRequest =
  | {
      source: 'rolled' | 'hidden_roll';
      edge?: {
        advantageCount: number;
        disadvantageCount: number;
      };
    }
  | {
      source: 'passive';
      reasonCode: string;
    }
  | {
      source: 'auto';
      reasonCode: string;
    };

/** A participant of a contest: neither side may succeed automatically. */
export type ContestParticipantRequest = Exclude<ParticipantRequest, { source: 'auto' }>;

/**
 * Draws the seed of the next roll. The engine's seed source stands behind it, never a request; a
 * roll keeps the seed it drew and the version of the algorithm that rolled it, which together
 * roll the same dice again.
 */
export type DrawSeed = () => number;

/** Whether the players see a roll or a target; `CheckVisibility` holds the rules. */
export type CheckVisibilityLevel = 'public' | 'hidden';

export type CheckClassification = 'success' | 'success_with_cost' | 'failure';

export type CheckSpecialFlag = 'nat_1' | 'nat_20';

export type AppliedRollMode = 'normal' | 'advantage' | 'disadvantage';

/**
 * One roll of a resolution: its d20, or two with advantage or disadvantage. It keeps its seed and
 * the version of the algorithm that rolled it (`rollAlgorithm`), which together roll the same dice
 * again.
 */
export type CheckRoll = {
  notation: '1d20' | '2d20';
  seed: number;
  rollAlgorithm: RollAlgorithm;
  rolls: number[];
  kept: number[];
  dropped?: number[];
  modifier: number;
  total: number;
  naturalD20: number;
};

export type DifficultyTarget = {
  kind: 'dc';
  value: number;
  visibility: CheckVisibilityLevel;
};

export type AttackTarget = {
  kind: 'armor_class' | 'dc';
  value: number;
  visibility: CheckVisibilityLevel;
};

export type OpposedTotalTarget = {
  kind: 'opposed_total';
  participant: 'opponent';
  value: number;
  visibility: CheckVisibilityLevel;
};

export type CheckResolutionRequest = {
  profileId: string;
  actor: ParticipantRequest;
  target: DifficultyTarget;
  requestedClassification?: RequestedClassification;
} & SubjectIdentityRequest &
  ProfileArgumentsRequest;

export type SaveResolutionRequest = {
  profileId: string;
  actor: ParticipantRequest;
  target: DifficultyTarget;
  requestedClassification?: RequestedClassification;
} & SubjectIdentityRequest &
  ProfileArgumentsRequest;

export type AttackResolutionRequest = {
  profileId: string;
  actor: ParticipantRequest;
  targetOverride?: AttackTarget;
  targetVisibility?: CheckVisibilityLevel;
  requestedClassification?: RequestedClassification;
} & SubjectIdentityRequest &
  ProfileArgumentsRequest;

export type ContestResolutionRequest = {
  profileId: string;
  actor: ParticipantRequest;
  opponent: ParticipantRequest;
  requestedClassification?: RequestedClassification;
} & SubjectContestIdentityRequest &
  ProfileArgumentsRequest;

type BaseResolutionResult = {
  profileId: string;
  /** The arguments the profile's parameters took; left out for a profile without parameters. */
  profileArguments?: Record<string, string>;
  sourceOfResolution: ParticipantRequest['source'];
  rollVisibility: CheckVisibilityLevel;
  classification: CheckClassification;
  appliedRollMode?: AppliedRollMode;
  reasonCode?: string;
  actorSubject: RuntimeSubjectRef;
  rolls: CheckRoll[];
  modifiers: CheckModifier[];
  total: number;
  specialFlags: CheckSpecialFlag[];
};

export type CheckResolutionResult = BaseResolutionResult & {
  kind: 'check';
  target: DifficultyTarget;
};

export type SaveResolutionResult = BaseResolutionResult & {
  kind: 'save';
  target: DifficultyTarget;
};

export type AttackResolutionResult = BaseResolutionResult & {
  kind: 'attack';
  opponentSubject?: RuntimeSubjectRef;
  target: AttackTarget;
};

export type ContestResolutionResult = BaseResolutionResult & {
  kind: 'contest';
  opponentSubject: RuntimeSubjectRef;
  opponentModifiers: CheckModifier[];
  target: OpposedTotalTarget;
};

export type CheckResult =
  CheckResolutionResult | SaveResolutionResult | AttackResolutionResult | ContestResolutionResult;

import { z } from 'zod';

function decodePointerSegment(segment: string) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function isUnsafePointerSegment(segment: string) {
  return (
    segment === '__proto__' ||
    segment === 'constructor' ||
    segment === 'prototype'
  );
}

function validateJsonPointerPath(path: string, ctx: z.RefinementCtx) {
  if (!path.startsWith('/')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid JSON Pointer: ${path}`
    });
    return;
  }

  for (const segment of path.split('/').slice(1).map(decodePointerSegment)) {
    if (isUnsafePointerSegment(segment)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Dangerous JSON Pointer segment: ${segment}`
      });
    }
  }
}

const jsonPointerPathSchema = z.string().superRefine(validateJsonPointerPath);

const numericPointerTermSchema = z
  .object({
    label: z.string().min(1),
    source: z.enum(['module_sheet', 'derived_cache']),
    scope: z.enum(['actor', 'opponent']),
    path: jsonPointerPathSchema,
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

export const numericTermSchema = z.union([
  numericPointerTermSchema,
  numericConstantTermSchema
]);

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
    path: jsonPointerPathSchema,
    default: z.number().optional(),
    targetKind: z.enum(['armor_class', 'dc'])
  })
  .strict();

const checkOrSaveProfileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['check', 'save']),
    modifier: summedValueSchema,
    passive: summedValueSchema.optional()
  })
  .strict();

const attackProfileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('attack'),
    modifier: summedValueSchema,
    target: attackTargetSchema
  })
  .strict();

const contestProfileSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal('contest'),
    actorModifier: summedValueSchema,
    opponentModifier: summedValueSchema,
    ties: z.enum(['actor_wins', 'opponent_wins']),
    actorPassive: summedValueSchema.optional(),
    opponentPassive: summedValueSchema.optional()
  })
  .strict();

export const resolutionProfileSchema = z.union([
  checkOrSaveProfileSchema,
  attackProfileSchema,
  contestProfileSchema
]);

export const resolutionProfilesDocumentSchema = z
  .object({
    profiles: z.array(resolutionProfileSchema).min(1)
  })
  .strict()
  .superRefine((document, ctx) => {
    const seenIds = new Map<string, number>();

    document.profiles.forEach((profile, index) => {
      const firstIndex = seenIds.get(profile.id);
      if (firstIndex !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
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
export type ResolutionProfile = z.infer<typeof resolutionProfileSchema>;

export type ResolutionModifier = {
  label: string;
  value: number;
  source: 'profile' | 'module_sheet' | 'derived_cache' | 'ad_hoc';
};

export type RequestedClassification = 'success_with_cost';

export type ParticipantRequest =
  | {
      source: 'rolled' | 'hidden_roll';
      seed: number;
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

export type ResolutionVisibility = 'public' | 'hidden';

export type ResolutionClassification =
  | 'success'
  | 'success_with_cost'
  | 'failure';

export type ResolutionSpecialFlag = 'nat_1' | 'nat_20';

export type AppliedRollMode = 'normal' | 'advantage' | 'disadvantage';

export type ResolutionRoll = {
  notation: '1d20' | '2d20';
  seed: number;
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
  visibility: ResolutionVisibility;
};

export type AttackTarget = {
  kind: 'armor_class' | 'dc';
  value: number;
  visibility: ResolutionVisibility;
};

export type OpposedTotalTarget = {
  kind: 'opposed_total';
  participant: 'opponent';
  value: number;
  visibility: ResolutionVisibility;
};

export type CheckResolutionRequest = {
  profileId: string;
  actorCharacterId: string;
  actor: ParticipantRequest;
  target: DifficultyTarget;
  requestedClassification?: RequestedClassification;
};

export type SaveResolutionRequest = {
  profileId: string;
  actorCharacterId: string;
  actor: ParticipantRequest;
  target: DifficultyTarget;
  requestedClassification?: RequestedClassification;
};

export type AttackResolutionRequest = {
  profileId: string;
  actorCharacterId: string;
  opponentCharacterId?: string;
  actor: ParticipantRequest;
  targetOverride?: AttackTarget;
  targetVisibility?: ResolutionVisibility;
  requestedClassification?: RequestedClassification;
};

export type ContestResolutionRequest = {
  profileId: string;
  actorCharacterId: string;
  opponentCharacterId: string;
  actor: ParticipantRequest;
  opponent: ParticipantRequest;
  requestedClassification?: RequestedClassification;
};

type BaseResolutionResult = {
  profileId: string;
  sourceOfResolution: ParticipantRequest['source'];
  rollVisibility: ResolutionVisibility;
  classification: ResolutionClassification;
  appliedRollMode?: AppliedRollMode;
  reasonCode?: string;
  actorCharacterId: string;
  rolls: ResolutionRoll[];
  modifiers: ResolutionModifier[];
  total: number;
  specialFlags: ResolutionSpecialFlag[];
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
  opponentCharacterId?: string;
  target: AttackTarget;
};

export type ContestResolutionResult = BaseResolutionResult & {
  kind: 'contest';
  opponentCharacterId: string;
  opponentModifiers: ResolutionModifier[];
  target: OpposedTotalTarget;
};

export type ResolutionResult =
  | CheckResolutionResult
  | SaveResolutionResult
  | AttackResolutionResult
  | ContestResolutionResult;

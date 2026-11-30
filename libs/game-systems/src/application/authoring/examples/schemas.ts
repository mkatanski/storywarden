import { z } from 'zod';
import { combatCommandSchema } from '@storywarden/combat';

const exampleStringSchema = z.string().min(1);
const exampleObjectSchema = z.record(z.string(), z.unknown());
const exampleRuntimeSubjectRefSchema = z
  .object({
    kind: z.literal('character'),
    id: exampleStringSchema
  })
  .strict();
// An example's roll names its seed, so the example has one fixed outcome. No tool takes a seed:
// the example harness hands it to the engine's seed source, never in the request.
const participantRequestSchema = z.union([
  z
    .object({
      source: z.enum(['rolled', 'hidden_roll']),
      seed: z.number(),
      edge: z
        .object({
          advantageCount: z.number(),
          disadvantageCount: z.number()
        })
        .strict()
        .optional()
    })
    .strict(),
  z
    .object({
      source: z.literal('passive'),
      reasonCode: exampleStringSchema
    })
    .strict(),
  z
    .object({
      source: z.literal('auto'),
      reasonCode: exampleStringSchema
    })
    .strict()
]);

const exampleCharacterSchema = z
  .object({
    id: exampleStringSchema,
    role: z.enum(['actor', 'opponent']).default('actor'),
    moduleSheet: exampleObjectSchema,
    // An example seeds the derived cache directly, because check terms with `source: derived_cache`
    // read it. It is not a derived-value engine: it only seeds the values the runtime reads.
    derivedCache: exampleObjectSchema.default({})
  })
  .strict();

const exampleBaseSchema = z
  .object({
    id: exampleStringSchema,
    ruleIds: z.array(exampleStringSchema).default([]),
    characters: z.array(exampleCharacterSchema).default([]),
    expect: exampleObjectSchema
  })
  .strict();

const resolutionRequestBaseSchema = z
  .object({
    profileId: exampleStringSchema,
    profileArguments: z.record(z.string(), exampleStringSchema).optional(),
    actorSubject: exampleRuntimeSubjectRefSchema,
    actor: participantRequestSchema,
    requestedClassification: z.literal('success_with_cost').optional()
  })
  .strict();

const resolutionCheckOrSaveRequestSchema = z
  .object({
    method: z.enum(['check', 'save']),
    payload: resolutionRequestBaseSchema.extend({
      target: exampleObjectSchema
    })
  })
  .strict();

const resolutionAttackRequestSchema = z
  .object({
    method: z.literal('attack'),
    payload: resolutionRequestBaseSchema.extend({
      opponentSubject: exampleRuntimeSubjectRefSchema.optional(),
      targetOverride: exampleObjectSchema.optional(),
      targetVisibility: z.enum(['public', 'hidden']).optional()
    })
  })
  .strict()
  .superRefine((example, ctx) => {
    if (example.payload.opponentSubject || example.payload.targetOverride) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      path: ['payload', 'opponentSubject'],
      message: 'Attack examples require opponentSubject or targetOverride'
    });
  });

const resolutionContestRequestSchema = z
  .object({
    method: z.literal('contest'),
    payload: resolutionRequestBaseSchema.extend({
      opponentSubject: exampleRuntimeSubjectRefSchema,
      opponent: participantRequestSchema
    })
  })
  .strict();

const characterExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('character'),
  request: z
    .object({
      sheet: exampleObjectSchema
    })
    .strict()
});

const resolutionExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('resolution'),
  request: z.discriminatedUnion('method', [
    resolutionCheckOrSaveRequestSchema,
    resolutionAttackRequestSchema,
    resolutionContestRequestSchema
  ])
});

const resourceSpendRequestSchema = z
  .object({
    method: z.literal('spend'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        resourceId: exampleStringSchema,
        amount: z.number(),
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const resourceRestoreRequestSchema = z
  .object({
    method: z.literal('restore'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        resourceId: exampleStringSchema,
        amount: z.number(),
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const resourceSetRequestSchema = z
  .object({
    method: z.literal('set'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        resourceId: exampleStringSchema,
        value: z.number(),
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const resourceExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('resource'),
  request: z.discriminatedUnion('method', [
    resourceSpendRequestSchema,
    resourceRestoreRequestSchema,
    resourceSetRequestSchema
  ])
});

const effectApplyRequestSchema = z
  .object({
    method: z.literal('apply'),
    payload: z
      .object({
        characterId: exampleStringSchema,
        effectId: exampleStringSchema,
        reasonCode: exampleStringSchema,
        state: exampleObjectSchema.optional()
      })
      .strict()
  })
  .strict();

const effectRemoveRequestSchema = z
  .object({
    method: z.literal('remove'),
    payload: z
      .object({
        effectStateId: exampleStringSchema,
        reasonCode: exampleStringSchema
      })
      .strict()
  })
  .strict();

const effectExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('effect'),
  request: z.discriminatedUnion('method', [effectApplyRequestSchema, effectRemoveRequestSchema])
});

const recoveryExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('recovery'),
  request: z
    .object({
      method: z.literal('apply'),
      payload: z
        .object({
          characterId: exampleStringSchema,
          recoveryId: exampleStringSchema,
          context: exampleObjectSchema,
          reasonCode: exampleStringSchema
        })
        .strict()
    })
    .strict()
});

const cadenceExampleSchema = exampleBaseSchema.extend({
  kind: z.literal('cadence'),
  request: z
    .object({
      command: combatCommandSchema
    })
    .strict()
});

export const moduleExampleSchema = z.discriminatedUnion('kind', [
  characterExampleSchema,
  resolutionExampleSchema,
  resourceExampleSchema,
  effectExampleSchema,
  recoveryExampleSchema,
  cadenceExampleSchema
]);

export type ModuleExample = z.infer<typeof moduleExampleSchema>;

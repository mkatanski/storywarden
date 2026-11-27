import { z } from 'zod';

const definitionIdSchema = z.string().trim().min(1);

export const capabilityFamilyIdSchema = z.enum([
  'rules_compendium_access',
  'advancement_derived_actor_state',
  'owned_runtime_collections',
  'entity_instantiation'
]);

export type CapabilityFamilyId = z.infer<typeof capabilityFamilyIdSchema>;

export const advancementDerivedActorStateCapabilitySchema = z
  .object({
    provider: definitionIdSchema,
    config: z.string().trim().min(1)
  })
  .strict();

export const capabilityDeclarationSchema = z
  .object({
    families: z.array(capabilityFamilyIdSchema).default([]),
    advancementDerivedActorState: advancementDerivedActorStateCapabilitySchema.optional()
  })
  .strict()
  .superRefine((input, ctx) => {
    const seen = new Set<CapabilityFamilyId>();

    for (const [index, family] of input.families.entries()) {
      if (seen.has(family)) {
        ctx.addIssue({
          code: 'custom',
          path: ['families', index],
          message: `Duplicate capability family id: ${family}`
        });
        continue;
      }

      seen.add(family);
    }

    const hasFamily = seen.has('advancement_derived_actor_state');

    if (input.advancementDerivedActorState && !hasFamily) {
      ctx.addIssue({
        code: 'custom',
        path: ['advancementDerivedActorState'],
        message: 'advancementDerivedActorState requires the advancement_derived_actor_state family'
      });
    }

    if (hasFamily && !input.advancementDerivedActorState) {
      ctx.addIssue({
        code: 'custom',
        path: ['advancementDerivedActorState'],
        message: 'advancement_derived_actor_state requires advancementDerivedActorState config'
      });
    }
  });

export type CapabilityDeclaration = z.infer<typeof capabilityDeclarationSchema>;

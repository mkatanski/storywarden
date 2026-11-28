import { z } from 'zod';

const definitionIdSchema = z.string().trim().min(1);

/**
 * A definition in the active module pack, named by its kind and its id. Rules records link to each
 * other this way, and the characters' owned items, prepared powers and advancement outputs point
 * at the pack's definitions the same way.
 */
export const packScopedRefSchema = z
  .object({
    kind: definitionIdSchema,
    id: definitionIdSchema
  })
  .strict();

export type PackScopedRef = z.infer<typeof packScopedRefSchema>;

import { z } from 'zod';

export const runtimeSubjectKindSchema = z.enum(['character', 'encounter_entity']);

export const runtimeSubjectRefSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('character'),
      id: z.string().min(1)
    })
    .strict(),
  z
    .object({
      kind: z.literal('encounter_entity'),
      id: z.string().min(1)
    })
    .strict()
]);

export type RuntimeSubjectKind = z.infer<typeof runtimeSubjectKindSchema>;
export type RuntimeSubjectRef = z.infer<typeof runtimeSubjectRefSchema>;

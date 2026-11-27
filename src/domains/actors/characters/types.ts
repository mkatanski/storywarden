import { z } from 'zod';

export const runtimeCharacterSchema = z.object({
  id: z.string().min(1),
  campaignId: z.string().min(1),
  systemModuleId: z.string().min(1),
  systemModuleVersion: z.string().min(1),
  kind: z.string().min(1),
  sheetVersion: z.number().int().min(1),
  sourceLibraryId: z.string().min(1).optional(),
  moduleSheet: z.record(z.string(), z.unknown()),
  derivedCache: z.record(z.string(), z.unknown()).default({})
});

export type RuntimeCharacter = z.infer<typeof runtimeCharacterSchema>;

export type CharacterSummary = {
  id: string;
  kind: string;
  displayName: string;
  summary: string[];
  sourceLibraryId?: string;
};

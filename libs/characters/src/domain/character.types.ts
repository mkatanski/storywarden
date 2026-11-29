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

/**
 * A character template a campaign can import, named as the module names a character: from the
 * system module's bundled templates, or from the data library.
 */
export type CharacterTemplateSummary = {
  id: string;
  source: 'bundled' | 'library';
  displayName: string;
  summary: string[];
};

/** A template file that does not read, by its id and source, with an error that names the file. */
export type UnreadableCharacterTemplate = Pick<CharacterTemplateSummary, 'id' | 'source'> & {
  error: string;
};

/** The templates a campaign can import, and the template files that do not read. */
export type CharacterTemplateListing = {
  templates: CharacterTemplateSummary[];
  unreadable: UnreadableCharacterTemplate[];
};

/**
 * A runtime character as the repository stores it: its sheets parsed into `moduleSheet` and
 * `derivedCache`, next to the serialized columns they were read from.
 */
export type StoredRuntimeCharacter = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: string;
  sheetVersion: number;
  sourceLibraryId: string | undefined;
  moduleSheetJson: string;
  derivedCacheJson: string;
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

/** One runtime character's id, as `CharacterRepository.listByCampaign` returns it. */
export type CharacterIdRow = { id: string };

/** A runtime character as the character services write and reconcile it. */
export type RuntimeCharacterRecord = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: string;
  sheetVersion: number;
  sourceLibraryId?: string;
  moduleSheet: Record<string, unknown>;
  derivedCache?: Record<string, unknown>;
};

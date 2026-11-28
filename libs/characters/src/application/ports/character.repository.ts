import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../domain/character.types';

/** Input of `CharacterRepository.upsert`. */
export type UpsertRuntimeCharacterInput = {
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

/**
 * The runtime characters of every campaign: each one's module sheet, sheet version and derived
 * cache, pinned to the system module version it was created under.
 */
export abstract class CharacterRepository {
  /** Inserts the character, or replaces the stored one with the same id. */
  abstract upsert(input: UpsertRuntimeCharacterInput): void;
  abstract get(id: string): StoredRuntimeCharacter | null;
  /** The ids of the campaign's characters, oldest first. */
  abstract listByCampaign(campaignId: string): CharacterIdRow[];
  /** The summaries stored in each character's derived cache, oldest character first. */
  abstract listSummaries(campaignId: string): CharacterSummary[];
}

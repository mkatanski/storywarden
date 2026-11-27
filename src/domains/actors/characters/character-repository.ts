import type { GameDb } from '#infra/db/database.js';
import type { CharacterSummary } from './types.js';
import {
  CharacterCommands,
  type UpsertRuntimeCharacterInput
} from './character-repository/commands.js';
import { CharacterQueries, type CharacterIdRow } from './character-repository/queries.js';
import type { StoredRuntimeCharacter } from './character-repository/rows.js';

export type { UpsertRuntimeCharacterInput } from './character-repository/commands.js';
export type { CharacterIdRow } from './character-repository/queries.js';
export type { StoredRuntimeCharacter } from './character-repository/rows.js';

/**
 * The runtime characters of every campaign: each one's module sheet, sheet version and derived
 * cache, pinned to the system module version it was created under.
 */
export interface CharacterRepository {
  /** Inserts the character, or replaces the stored one with the same id. */
  upsert(input: UpsertRuntimeCharacterInput): void;
  get(id: string): StoredRuntimeCharacter | null;
  /** The ids of the campaign's characters, oldest first. */
  listByCampaign(campaignId: string): CharacterIdRow[];
  /** The summaries stored in each character's derived cache, oldest character first. */
  listSummaries(campaignId: string): CharacterSummary[];
}

export class SqliteCharacterRepository implements CharacterRepository {
  private readonly queries: CharacterQueries;
  private readonly commands: CharacterCommands;

  constructor(db: GameDb) {
    this.queries = new CharacterQueries(db);
    this.commands = new CharacterCommands(db);
  }

  upsert(input: UpsertRuntimeCharacterInput): void {
    this.commands.upsert(input);
  }

  get(id: string): StoredRuntimeCharacter | null {
    return this.queries.get(id);
  }

  listByCampaign(campaignId: string): CharacterIdRow[] {
    return this.queries.listIdsByCampaign(campaignId);
  }

  listSummaries(campaignId: string): CharacterSummary[] {
    return this.queries.listSummaries(campaignId);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createCharacterRepository(db: GameDb): CharacterRepository {
  return new SqliteCharacterRepository(db);
}

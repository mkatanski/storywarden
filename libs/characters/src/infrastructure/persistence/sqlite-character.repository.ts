import type { GameDb } from '@storywarden/core/database';
import type { CharacterSummary } from '../../domain/character.types';
import {
  CharacterCommands,
  type UpsertRuntimeCharacterInput
} from './sqlite-character-repository/commands';
import { CharacterQueries, type CharacterIdRow } from './sqlite-character-repository/queries';
import type { StoredRuntimeCharacter } from './sqlite-character-repository/rows';

export type { UpsertRuntimeCharacterInput } from './sqlite-character-repository/commands';
export type { CharacterIdRow } from './sqlite-character-repository/queries';
export type { StoredRuntimeCharacter } from './sqlite-character-repository/rows';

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

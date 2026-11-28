import { Injectable } from '@nestjs/common';
import { GameDatabase } from '@storywarden/core/database';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../domain/character.types';
import {
  CharacterRepository,
  type UpsertRuntimeCharacterInput
} from '../../application/ports/character.repository';
import { CharacterCommands } from './sqlite-character-repository/commands';
import { CharacterQueries } from './sqlite-character-repository/queries';

/** The runtime characters in the `runtime_characters` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteCharacterRepository extends CharacterRepository {
  private readonly queries: CharacterQueries;
  private readonly commands: CharacterCommands;

  constructor(database: GameDatabase) {
    super();
    this.queries = new CharacterQueries(database.connection);
    this.commands = new CharacterCommands(database.connection);
  }

  override upsert(input: UpsertRuntimeCharacterInput): void {
    this.commands.upsert(input);
  }

  override get(id: string): StoredRuntimeCharacter | null {
    return this.queries.get(id);
  }

  override listByCampaign(campaignId: string): CharacterIdRow[] {
    return this.queries.listIdsByCampaign(campaignId);
  }

  override listSummaries(campaignId: string): CharacterSummary[] {
    return this.queries.listSummaries(campaignId);
  }
}

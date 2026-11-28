import { Injectable } from '@nestjs/common';
import { DrizzleDatabase } from '@storywarden/core/database';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../domain/character.types';
import {
  CharacterRepository,
  type UpsertRuntimeCharacterInput
} from '../../application/ports/character.repository';
import { CharacterCommands } from './drizzle-character-repository/commands';
import { CharacterQueries } from './drizzle-character-repository/queries';

/** The runtime characters in the `runtime_characters` table, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleCharacterRepository extends CharacterRepository {
  private readonly queries: CharacterQueries;
  private readonly commands: CharacterCommands;

  constructor(database: DrizzleDatabase) {
    super();
    this.queries = new CharacterQueries(database.db);
    this.commands = new CharacterCommands(database.db);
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

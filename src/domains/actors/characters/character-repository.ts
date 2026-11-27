import type { GameDb } from '#infra/db/database.js';
import type { CharacterSummary } from '#shared/core-types.js';
import {
  upsertRuntimeCharacter,
  type UpsertRuntimeCharacterInput
} from './character-repository/commands.js';
import { prepareCharacterQueries } from './character-repository/queries.js';

export function createCharacterRepository(db: GameDb) {
  const queries = prepareCharacterQueries(db);

  return {
    upsert(input: UpsertRuntimeCharacterInput) {
      upsertRuntimeCharacter(db, input);
    },
    get(id: string) {
      return queries.getRuntimeCharacter(id);
    },
    listByCampaign(campaignId: string) {
      return queries.listCharacterIdsByCampaign(campaignId);
    },
    listSummaries(campaignId: string): CharacterSummary[] {
      return queries.listCharacterSummaries(campaignId);
    }
  };
}

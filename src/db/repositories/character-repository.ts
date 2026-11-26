import type { GameDb } from '../database.js';
import type { CharacterSummary } from '../../core/types.js';
import { upsertRuntimeCharacter, type UpsertRuntimeCharacterInput } from './character/commands.js';
import { prepareCharacterQueries } from './character/queries.js';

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

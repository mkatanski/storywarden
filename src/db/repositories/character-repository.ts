import type { GameDb } from '../database.js';
import type { CharacterSummary } from '../../core/types.js';
import { upsertRuntimeCharacter, type UpsertRuntimeCharacterInput } from './character/commands.js';
import {
  getRuntimeCharacter,
  listCharacterIdsByCampaign,
  listCharacterSummaries
} from './character/queries.js';

export function createCharacterRepository(db: GameDb) {
  return {
    upsert(input: UpsertRuntimeCharacterInput) {
      upsertRuntimeCharacter(db, input);
    },
    get(id: string) {
      return getRuntimeCharacter(db, id);
    },
    listByCampaign(campaignId: string) {
      return listCharacterIdsByCampaign(db, campaignId);
    },
    listSummaries(campaignId: string): CharacterSummary[] {
      return listCharacterSummaries(db, campaignId);
    }
  };
}

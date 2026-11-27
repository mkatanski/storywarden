import { describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import { CharacterScope } from '#domains/actors/characters/character-scope.js';
import { SqliteCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';

function createSeededScope() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaigns = new SqliteCampaignRepository(db);
  const characters = new SqliteCharacterRepository(db);

  const campaignId = campaigns.create({
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Scoped',
    playMode: 'solo'
  });
  const otherCampaignId = campaigns.create({
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Other',
    playMode: 'solo'
  });
  const seed = (input: {
    id: string;
    kind?: string;
    campaignId?: string;
    systemModuleVersion?: string;
  }) => {
    characters.upsert({
      id: input.id,
      campaignId: input.campaignId ?? campaignId,
      systemModuleId: SYSTEM_MODULE_ID,
      systemModuleVersion: input.systemModuleVersion ?? SYSTEM_MODULE_VERSION,
      kind: input.kind ?? 'player',
      sheetVersion: 1,
      moduleSheet: {}
    });
  };

  seed({ id: 'pc-b' });
  seed({ id: 'npc-a', kind: 'npc' });
  seed({ id: 'pc-old', systemModuleVersion: '0.1.0' });
  seed({ id: 'pc-other', campaignId: otherCampaignId });

  const scope = new CharacterScope(characters, {
    campaignId,
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });

  return { characters, campaignId, scope };
}

describe('CharacterScope', () => {
  it('lists scoped characters in repository order', () => {
    const { characters, campaignId, scope } = createSeededScope();
    const scopedIds = new Set(['pc-b', 'npc-a']);
    const expectedIds = characters
      .listByCampaign(campaignId)
      .map(({ id }) => id)
      .filter((id) => scopedIds.has(id));

    expect(expectedIds).toHaveLength(2);
    expect(scope.list().map((character) => character.id)).toEqual(expectedIds);
  });

  it('lists scoped summaries in summary order', () => {
    const { characters, campaignId, scope } = createSeededScope();
    const scopedIds = new Set(['pc-b', 'npc-a']);
    const expectedIds = characters
      .listSummaries(campaignId)
      .map(({ id }) => id)
      .filter((id) => scopedIds.has(id));

    expect(expectedIds).toHaveLength(2);
    expect(scope.listSummaries().map((summary) => summary.id)).toEqual(expectedIds);
  });

  it('lists only scoped player characters as playable', () => {
    const { scope } = createSeededScope();

    expect(scope.listPlayableSummaries().map((summary) => summary.id)).toEqual(['pc-b']);
  });

  it('finds scoped characters and hides characters pinned to another module version', () => {
    const { scope } = createSeededScope();

    expect(scope.find('pc-old')).toBeNull();
    expect(scope.find('pc-other')).toBeNull();
    expect(scope.find('pc-b')?.id).toBe('pc-b');
  });

  it('requires a scoped character by id', () => {
    const { scope } = createSeededScope();

    expect(scope.require('npc-a').id).toBe('npc-a');
    expect(() => scope.require('pc-old')).toThrow('Character not found: pc-old');
  });

  it('includes only records that exist and match the scope', () => {
    const { characters, scope } = createSeededScope();

    expect(scope.includes(characters.get('pc-b'))).toBe(true);
    expect(scope.includes(characters.get('pc-old'))).toBe(false);
    expect(scope.includes(null)).toBe(false);
  });
});

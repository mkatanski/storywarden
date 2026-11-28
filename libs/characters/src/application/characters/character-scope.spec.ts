import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CharacterScope } from './character-scope';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { drizzleDatabaseOn, seedCampaign } from '@storywarden/core/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { charactersCampaign } from '../../testing/characters-contexts';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';

function createSeededScope() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const characters = new DrizzleCharacterRepository(drizzleDatabaseOn(db));

  const campaignId = seedCampaign(db, {
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Scoped',
    playMode: 'solo'
  });
  const otherCampaignId = seedCampaign(db, {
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

  const scope = new CharacterScope(characters);
  const campaign = charactersCampaign(campaignId, {
    system: { systemModuleId: SYSTEM_MODULE_ID, systemModuleVersion: SYSTEM_MODULE_VERSION }
  });

  return { characters, campaignId, campaign, scope };
}

describe('CharacterScope', () => {
  it('lists scoped characters in repository order', () => {
    const { characters, campaignId, campaign, scope } = createSeededScope();
    const scopedIds = new Set(['pc-b', 'npc-a']);
    const expectedIds = characters
      .listByCampaign(campaignId)
      .map(({ id }) => id)
      .filter((id) => scopedIds.has(id));

    expect(expectedIds).toHaveLength(2);
    expect(scope.list(campaign).map((character) => character.id)).toEqual(expectedIds);
  });

  it('lists scoped summaries in summary order', () => {
    const { characters, campaignId, campaign, scope } = createSeededScope();
    const scopedIds = new Set(['pc-b', 'npc-a']);
    const expectedIds = characters
      .listSummaries(campaignId)
      .map(({ id }) => id)
      .filter((id) => scopedIds.has(id));

    expect(expectedIds).toHaveLength(2);
    expect(scope.listSummaries(campaign).map((summary) => summary.id)).toEqual(expectedIds);
  });

  it('lists only scoped player characters as playable', () => {
    const { campaign, scope } = createSeededScope();

    expect(scope.listPlayableSummaries(campaign).map((summary) => summary.id)).toEqual(['pc-b']);
  });

  it('finds scoped characters and hides characters pinned to another module version', () => {
    const { campaign, scope } = createSeededScope();

    expect(scope.find(campaign, 'pc-old')).toBeNull();
    expect(scope.find(campaign, 'pc-other')).toBeNull();
    expect(scope.find(campaign, 'pc-b')?.id).toBe('pc-b');
  });

  it('requires a scoped character by id', () => {
    const { campaign, scope } = createSeededScope();

    expect(scope.require(campaign, 'npc-a').id).toBe('npc-a');
    expect(() => scope.require(campaign, 'pc-old')).toThrow('Character not found: pc-old');
  });

  it('includes only records that exist and match the scope', () => {
    const { characters, campaign, scope } = createSeededScope();

    expect(scope.includes(campaign, characters.get('pc-b'))).toBe(true);
    expect(scope.includes(campaign, characters.get('pc-old'))).toBe(false);
    expect(scope.includes(campaign, null)).toBe(false);
  });
});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { createCharacterScope } from '../../src/runtime/character-scope.js';
import { openStorage, type Storage } from '../../src/runtime/storage.js';

const SYSTEM_MODULE_ID = 'example-fantasy';
const SYSTEM_MODULE_VERSION = '0.2.0';

const tempDirs: string[] = [];
const openStorages: Storage[] = [];

async function createSeededStorage() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-runtime-scope-'));
  tempDirs.push(dir);

  const storage = openStorage(path.join(dir, 'codex-dm.sqlite'));
  openStorages.push(storage);

  const campaignId = storage.repos.campaigns.create({
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Scoped',
    playMode: 'solo'
  });
  const otherCampaignId = storage.repos.campaigns.create({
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
    storage.repos.characters.upsert({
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

  const scope = createCharacterScope({
    characters: storage.repos.characters,
    campaignId,
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION
  });

  return { storage, campaignId, scope };
}

afterEach(async () => {
  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCharacterScope', () => {
  it('lists scoped characters in repository order', async () => {
    const { storage, campaignId, scope } = await createSeededStorage();
    const scopedIds = new Set(['pc-b', 'npc-a']);
    const expectedIds = storage.repos.characters
      .listByCampaign(campaignId)
      .map(({ id }) => id)
      .filter((id) => scopedIds.has(id));

    expect(expectedIds).toHaveLength(2);
    expect(scope.list().map((character) => character.id)).toEqual(expectedIds);
  });

  it('lists scoped summaries in summary order', async () => {
    const { storage, campaignId, scope } = await createSeededStorage();
    const scopedIds = new Set(['pc-b', 'npc-a']);
    const expectedIds = storage.repos.characters
      .listSummaries(campaignId)
      .map(({ id }) => id)
      .filter((id) => scopedIds.has(id));

    expect(expectedIds).toHaveLength(2);
    expect(scope.listSummaries().map((summary) => summary.id)).toEqual(expectedIds);
  });

  it('lists only scoped player characters as playable', async () => {
    const { scope } = await createSeededStorage();

    expect(scope.listPlayableSummaries().map((summary) => summary.id)).toEqual(['pc-b']);
  });

  it('finds scoped characters and hides characters pinned to another module version', async () => {
    const { scope } = await createSeededStorage();

    expect(scope.find('pc-old')).toBeNull();
    expect(scope.find('pc-other')).toBeNull();
    expect(scope.find('pc-b')?.id).toBe('pc-b');
  });

  it('requires a scoped character by id', async () => {
    const { scope } = await createSeededStorage();

    expect(scope.require('npc-a').id).toBe('npc-a');
    expect(() => scope.require('pc-old')).toThrow('Character not found: pc-old');
  });

  it('includes only records that exist and match the scope', async () => {
    const { storage, scope } = await createSeededStorage();

    expect(scope.includes(storage.repos.characters.get('pc-b'))).toBe(true);
    expect(scope.includes(storage.repos.characters.get('pc-old'))).toBe(false);
    expect(scope.includes(null)).toBe(false);
  });
});

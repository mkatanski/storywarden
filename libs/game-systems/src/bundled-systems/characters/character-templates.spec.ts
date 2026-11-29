import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { ListCharacterTemplatesQuery } from '@storywarden/characters';
import { charactersCampaign } from '@storywarden/characters/testing';
import { seedCampaign } from '@storywarden/core/testing';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { closeCharactersModules, openCharactersModule } from '../../testing/characters-module';
import { builtInAdvancementProviders } from '../../testing/providers';

const dataDirs: string[] = [];

afterEach(async () => {
  await closeCharactersModules();
  for (const dir of dataDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Writes a template into the data library of `dnd5e-basic`, as a player copies one there. */
function writeLibraryTemplate(dataDir: string, fileName: string, name: string) {
  const libraryRoot = path.join(dataDir, 'characters', 'library', 'dnd5e-basic');
  mkdirSync(libraryRoot, { recursive: true });
  writeFileSync(path.join(libraryRoot, fileName), `identity:\n  name: ${name}\n`, 'utf8');
}

/** `CharactersModule` over `dnd5e-basic@1.0.0`, with a campaign pinned to it. */
async function openDnd5eCampaign() {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-character-templates-'));
  dataDirs.push(dataDir);
  const system = loadSystemModule(
    new URL('../../../../../systems/dnd5e-basic/1.0.0/', import.meta.url),
    builtInAdvancementProviders
  );
  const { db, queryBus } = await openCharactersModule({ dataDir, system });
  const pin = { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' };
  const campaign = charactersCampaign(seedCampaign(db, pin), { system: pin });

  return { dataDir, campaign, queryBus };
}

describe('ListCharacterTemplatesQuery', () => {
  it("lists the pinned module's bundled templates by id, named through the module's mappings", async () => {
    const { campaign, queryBus } = await openDnd5eCampaign();

    const templates = await queryBus.execute(new ListCharacterTemplatesQuery(campaign));

    expect(templates).toEqual([
      {
        id: 'briarbridge-cleric',
        source: 'bundled',
        displayName: 'Elian Voss',
        summary: ['Cleric', 'Dwarf', 'Acolyte']
      },
      {
        id: 'ironvale-fighter',
        source: 'bundled',
        displayName: 'Rowan Ironvale',
        summary: ['Fighter', 'Human', 'Soldier']
      }
    ]);
  });

  it('adds the data library templates of the module after the bundled ones, except those a bundled id hides', async () => {
    const { dataDir, campaign, queryBus } = await openDnd5eCampaign();
    writeLibraryTemplate(dataDir, 'ashen-ranger.yaml', 'Ashen Ranger');
    writeLibraryTemplate(dataDir, 'ironvale-fighter.yaml', 'Hidden Copy');
    writeLibraryTemplate(dataDir, 'notes.txt', 'Not a template');

    const templates = await queryBus.execute(new ListCharacterTemplatesQuery(campaign));

    expect(templates.map(({ id, source, displayName }) => ({ id, source, displayName }))).toEqual([
      { id: 'briarbridge-cleric', source: 'bundled', displayName: 'Elian Voss' },
      { id: 'ironvale-fighter', source: 'bundled', displayName: 'Rowan Ironvale' },
      { id: 'ashen-ranger', source: 'library', displayName: 'Ashen Ranger' }
    ]);
  });
});

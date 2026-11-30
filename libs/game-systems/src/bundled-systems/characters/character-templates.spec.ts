import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  CharacterTemplateNotFoundError,
  ImportCharacterCommand,
  ListCharacterTemplatesQuery
} from '@storywarden/characters';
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

/** The data library's folder of `dnd5e-basic` templates. */
function libraryRootIn(dataDir: string) {
  return path.join(dataDir, 'characters', 'library', 'dnd5e-basic');
}

/** Writes `contents` into the data library of `dnd5e-basic`, as a player copies a file there. */
function writeLibraryFile(dataDir: string, fileName: string, contents: string) {
  mkdirSync(libraryRootIn(dataDir), { recursive: true });
  writeFileSync(path.join(libraryRootIn(dataDir), fileName), contents, 'utf8');
}

/** Writes a template named `name` into the data library of `dnd5e-basic`. */
function writeLibraryTemplate(dataDir: string, fileName: string, name: string) {
  writeLibraryFile(dataDir, fileName, `identity:\n  name: ${name}\n`);
}

/** `CharactersModule` over `dnd5e-basic@1.0.0`, with a campaign pinned to it. */
async function openDnd5eCampaign() {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'storywarden-character-templates-'));
  dataDirs.push(dataDir);
  const system = loadSystemModule(
    new URL('../../../../../systems/dnd5e-basic/1.0.0/', import.meta.url),
    builtInAdvancementProviders
  );
  const { db, commandBus, queryBus } = await openCharactersModule({ dataDir, system });
  const pin = { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' };
  const campaign = charactersCampaign(seedCampaign(db, pin), { system: pin });

  return { dataDir, campaign, commandBus, queryBus };
}

describe('ListCharacterTemplatesQuery', () => {
  it("lists the pinned module's bundled templates by id, named through the module's mappings", async () => {
    const { campaign, queryBus } = await openDnd5eCampaign();

    const { templates, unreadable } = await queryBus.execute(
      new ListCharacterTemplatesQuery(campaign)
    );

    expect(unreadable).toEqual([]);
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

    const { templates } = await queryBus.execute(new ListCharacterTemplatesQuery(campaign));

    expect(templates.map(({ id, source, displayName }) => ({ id, source, displayName }))).toEqual([
      { id: 'briarbridge-cleric', source: 'bundled', displayName: 'Elian Voss' },
      { id: 'ironvale-fighter', source: 'bundled', displayName: 'Rowan Ironvale' },
      { id: 'ashen-ranger', source: 'library', displayName: 'Ashen Ranger' }
    ]);
  });

  it('lists a template file that does not read apart, naming the file, and the other templates still', async () => {
    const { dataDir, campaign, queryBus } = await openDnd5eCampaign();
    writeLibraryTemplate(dataDir, 'ashen-ranger.yaml', 'Ashen Ranger');
    writeLibraryFile(dataDir, 'broken.yaml', 'identity: [unclosed\n');
    writeLibraryFile(dataDir, 'listed.yaml', '- not\n- an object\n');

    const { templates, unreadable } = await queryBus.execute(
      new ListCharacterTemplatesQuery(campaign)
    );

    expect(templates.map(({ id }) => id)).toEqual([
      'briarbridge-cleric',
      'ironvale-fighter',
      'ashen-ranger'
    ]);
    expect(unreadable).toEqual([
      {
        id: 'broken',
        source: 'library',
        error: expect.stringContaining(
          `Cannot read YAML file ${path.join(libraryRootIn(dataDir), 'broken.yaml')}: `
        )
      },
      {
        id: 'listed',
        source: 'library',
        error: `YAML file must contain an object document: ${path.join(libraryRootIn(dataDir), 'listed.yaml')}`
      }
    ]);
  });

  it('names the file when a template the campaign imports does not read, and the id when none has it', async () => {
    const { dataDir, campaign, commandBus } = await openDnd5eCampaign();
    writeLibraryFile(dataDir, 'broken.yaml', 'identity: [unclosed\n');

    await expect(
      commandBus.execute(new ImportCharacterCommand(campaign, null, 'broken'))
    ).rejects.toThrow(
      `Cannot read YAML file ${path.join(libraryRootIn(dataDir), 'broken.yaml')}: `
    );
    await expect(
      commandBus.execute(new ImportCharacterCommand(campaign, null, 'nobody'))
    ).rejects.toThrow(CharacterTemplateNotFoundError);
  });
});

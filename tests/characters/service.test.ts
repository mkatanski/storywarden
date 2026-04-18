import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterService } from '../../src/characters/service.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';

describe('createCharacterService', () => {
  it('imports from library, exports YAML, reloads edits, and derives summaries', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const repo = createCharacterRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );
    const stagedLibraryPath = path.join(
      dataDir,
      'characters',
      'library',
      'example-fantasy',
      'apprentice-scout.yaml'
    );

    mkdirSync(path.dirname(stagedLibraryPath), { recursive: true });
    writeFileSync(
      stagedLibraryPath,
      readFileSync(
        fileURLToPath(
          new URL('../../characters/library/example-fantasy/apprentice-scout.yaml', import.meta.url)
        ),
        'utf8'
      ),
      'utf8'
    );

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('legacy_pc', campaignId, 'Rook', 2, 8, 8);

    const service = createCharacterService({
      dataDir,
      repo,
      system
    });

    const characterId = service.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });

    expect(service.listSummaries(campaignId)).toEqual([
      {
        id: characterId,
        kind: 'player',
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice'],
        sourceLibraryId: 'apprentice-scout'
      },
      {
        id: 'legacy_pc',
        kind: 'legacy',
        displayName: 'Rook',
        summary: ['Level 2', 'HP 8/8']
      }
    ]);

    const exported = service.exportCharacter({ campaignId, characterId });
    expect(readFileSync(exported.filePath, 'utf8')).toContain('identity:');

    writeFileSync(
      exported.filePath,
      [
        'identity:',
        '  name: Tamsin Vale',
        '  archetype: Scout',
        'narrative:',
        '  origin: River watch',
        'mechanics:',
        '  core:',
        '    focus: awareness',
        'resources:',
        '  stamina:',
        '    current: 6',
        '    max: 6'
      ].join('\n'),
      'utf8'
    );

    service.reloadCharacter({ campaignId, characterId });

    expect(service.listSummaries(campaignId)[0]?.summary).toEqual([
      'Scout',
      'River watch'
    ]);
  });
});

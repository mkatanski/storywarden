import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { GameDatabase } from '@storywarden/core/database';
import { EventLogRepository, ExplanationRepository, TurnRepository } from '@storywarden/audit';
import { RulesRepository } from '@storywarden/rules';
import {
  AdvancementProviders,
  CharacterRepository,
  CharacterScope,
  CharacterService
} from '@storywarden/characters';
import { GameSystemRegistry } from '@storywarden/game-systems';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { createPlayApplication } from '../../play-application';
import { AppScope } from './app.scope';

const tempDirs: string[] = [];
const openApps: INestApplicationContext[] = [];

async function createContext() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-app-scope-'));
  tempDirs.push(dir);

  const app = await createPlayApplication({
    env: {},
    dataFile: path.join(dir, 'codex-dm.sqlite'),
    systemsRoot: REPO_SYSTEMS_ROOT
  });
  openApps.push(app);

  return { app, dir };
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AppScope', () => {
  it("builds on the application context's connection, next to its data dir", async () => {
    const { app, dir } = await createContext();
    const appScope = AppScope.fromContext(app);
    const campaignId = appScope.campaign.campaigns.create({
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      name: 'Storage',
      playMode: 'solo'
    });

    expect(appScope.db).toBe(app.get<GameDatabase>(GameDatabase).connection);
    expect(appScope.dataFile).toBe(path.join(dir, 'codex-dm.sqlite'));
    expect(appScope.dataDir).toBe(dir);
    expect(appScope.campaign.campaigns.get(campaignId)?.name).toBe('Storage');
  });

  it('reads the audit and rules repositories from the application context', async () => {
    const { app } = await createContext();
    const appScope = AppScope.fromContext(app);

    expect(appScope.eventLog).toBe(app.get<EventLogRepository>(EventLogRepository));
    expect(appScope.turns).toBe(app.get<TurnRepository>(TurnRepository));
    expect(appScope.explanations).toBe(app.get<ExplanationRepository>(ExplanationRepository));
    expect(appScope.rules).toBe(app.get<RulesRepository>(RulesRepository));
  });

  it('reads the game systems registry and the advancement providers from the application context', async () => {
    const { app } = await createContext();
    const appScope = AppScope.fromContext(app);

    expect(appScope.systems).toBe(app.get<GameSystemRegistry>(GameSystemRegistry));
    expect(appScope.advancementProviders).toBe(
      app.get<AdvancementProviders>(AdvancementProviders).registry
    );
  });

  it('reads the providers of the characters context from the application context', async () => {
    const { app } = await createContext();
    const { characters } = AppScope.fromContext(app);

    expect(characters.characters).toBe(app.get<CharacterRepository>(CharacterRepository));
    expect(characters.characterScope).toBe(app.get(CharacterScope));
    expect(characters.characterService).toBe(app.get(CharacterService));
  });

  it("rolls back a failed transaction of the context's transaction runner", async () => {
    const { app } = await createContext();
    const appScope = AppScope.fromContext(app);
    let campaignId = '';

    expect(() =>
      appScope.transaction.run(() => {
        campaignId = appScope.campaign.campaigns.create({
          systemModuleId: 'example-fantasy',
          systemModuleVersion: '0.2.0',
          name: 'Rolled back',
          playMode: 'solo'
        });
        throw new Error('abort');
      })
    ).toThrow('abort');

    expect(campaignId).not.toBe('');
    expect(appScope.campaign.campaigns.get(campaignId)).toBeNull();
  });

  it('leaves the connection to the context, which closes it', async () => {
    const { app } = await createContext();
    const appScope = AppScope.fromContext(app);

    await app.close();

    expect(appScope.db.open).toBe(false);
  });
});

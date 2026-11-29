import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { StorywardenService } from '@storywarden/play';
import { McpServerEntry, testAppPaths } from '@storywarden/play/testing';
import { TuiModule } from './tui.module';

const tempDirs: string[] = [];
const openModules: TestingModule[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-tui-module-'));
  tempDirs.push(dir);
  return dir;
}

/**
 * The TUI's root module with the paths a bundle resolves, on a Linux machine whose home folder is
 * a fresh folder, initialized as the TUI's application context is, so the buses know the handlers.
 * By default the environment names a fresh data directory.
 */
async function compileTuiModule(env?: Record<string, string>) {
  const machine = { platform: 'linux', homeDir: await createTempDir() } as const;
  const moduleRef = await Test.createTestingModule({
    imports: [
      TuiModule.forRoot(
        { OPENAI_API_KEY: 'test-key', ...(env ?? { CODEX_DM_DATA_DIR: await createTempDir() }) },
        testAppPaths,
        machine
      )
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps, as the app's context does.
  await moduleRef.init();
  return { moduleRef, homeDir: machine.homeDir };
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('TuiModule', () => {
  it('provides the facade on the system modules and the MCP server bundle the TUI resolved', async () => {
    const { moduleRef } = await compileTuiModule();
    const storywarden = moduleRef.get(StorywardenService).open();

    expect(
      (await storywarden.listSystems()).map((system) => `${system.id}@${system.version}`)
    ).toEqual(['dnd5e-basic@1.0.0', 'example-fantasy@0.2.0', 'reference-adventure@0.1.0']);
    await expect(storywarden.listCampaigns()).resolves.toEqual([]);
    expect(moduleRef.get(McpServerEntry).path).toBe(testAppPaths.mcpServerEntry);
  });

  it("opens the database in the data directory of the user's machine when the environment names none", async () => {
    const { homeDir } = await compileTuiModule({});

    expect(existsSync(path.join(homeDir, '.local/share/Storywarden/codex-dm.sqlite'))).toBe(true);
  });

  it('closes the connection the facade reads when its context closes, and closing twice is safe', async () => {
    const { moduleRef } = await compileTuiModule();
    const storywarden = moduleRef.get(StorywardenService).open();

    await moduleRef.close();

    await expect(storywarden.listCampaigns()).rejects.toThrow(
      'The database connection is not open'
    );
    await expect(moduleRef.close()).resolves.toBeUndefined();
  });
});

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

/**
 * The TUI's root module on a fresh data directory, with the paths a bundle resolves, initialized
 * as the TUI's application context is, so the buses know the handlers.
 */
async function compileTuiModule() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-tui-module-'));
  tempDirs.push(dataDir);
  const moduleRef = await Test.createTestingModule({
    imports: [
      TuiModule.forRoot({ OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir }, testAppPaths)
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps, as the app's context does.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('TuiModule', () => {
  it('provides the facade on the system modules and the MCP server bundle the TUI resolved', async () => {
    const moduleRef = await compileTuiModule();
    const storywarden = moduleRef.get(StorywardenService).open();

    expect(
      (await storywarden.listSystems()).map((system) => `${system.id}@${system.version}`)
    ).toEqual(['dnd5e-basic@1.0.0', 'example-fantasy@0.2.0', 'reference-adventure@0.1.0']);
    await expect(storywarden.listCampaigns()).resolves.toEqual([]);
    expect(moduleRef.get(McpServerEntry).path).toBe(testAppPaths.mcpServerEntry);
  });

  it('closes the connection the facade reads when its context closes, and closing twice is safe', async () => {
    const moduleRef = await compileTuiModule();
    const storywarden = moduleRef.get(StorywardenService).open();

    await moduleRef.close();

    await expect(storywarden.listCampaigns()).rejects.toThrow(
      'The database connection is not open'
    );
    await expect(moduleRef.close()).resolves.toBeUndefined();
  });
});

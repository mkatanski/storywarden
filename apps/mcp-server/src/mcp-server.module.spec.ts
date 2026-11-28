import path from 'node:path';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { McpServerProcessOptions } from '@storywarden/play';
import { McpServerArgs } from './mcp-server-args';
import { McpServerModule } from './mcp-server.module';
import { SessionTools } from './session-tools';
import { StdioServer } from './stdio-server';
import { cleanupTempDirs, seedCampaignSession } from './testing/session-fixture';

const openModules: TestingModule[] = [];

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
  await cleanupTempDirs();
});

/** The root module for `args`, compiled as the process creates its application context. */
async function compile(args: McpServerProcessOptions) {
  const moduleRef = await Test.createTestingModule({
    imports: [McpServerModule.forSession(args)]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps, as the app's context does.
  await moduleRef.init();
  return moduleRef;
}

describe('McpServerModule', () => {
  it("creates the application context of one session, with the server's providers", async () => {
    const args = await seedCampaignSession();
    const moduleRef = await compile(args);

    expect(moduleRef.get(McpServerArgs)).toEqual(new McpServerArgs(args));
    expect(moduleRef.get(SessionTools)).toBeInstanceOf(SessionTools);
    expect(moduleRef.get(StdioServer)).toBeInstanceOf(StdioServer);
  });

  it('serves every tool of the session with a turn context file, and all but one without', async () => {
    const args = await seedCampaignSession();
    const turnContextFile = path.join(path.dirname(args.dataFile), 'turn-context.json');

    expect(
      (await (await compile({ ...args, turnContextFile })).get(SessionTools).open()).tools
    ).toHaveLength(57);
    expect((await (await compile(args)).get(SessionTools).open()).tools).toHaveLength(56);
  });
});

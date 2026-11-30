import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { AgentRuntime, UnconfiguredAgentRuntime } from '@storywarden/core/ai';
import { DatabaseOptions } from '@storywarden/core/database';
import { HostToolRegistries } from '@storywarden/play';
import type { McpServerPaths } from './mcp-server-args';
import { MCP_SERVER_RUNS_NO_GM, McpServerModule } from './mcp-server.module';
import { StdioServer } from './stdio-server';
import { cleanupTempDirs, createServerPaths } from './testing/session-fixture';

const openModules: TestingModule[] = [];

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
  await cleanupTempDirs();
});

/** The root module for `paths`, compiled as the process creates its application context. */
async function compile(paths: McpServerPaths) {
  const moduleRef = await Test.createTestingModule({
    imports: [McpServerModule.forRoot(paths)]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps, as the app's context does.
  await moduleRef.init();
  return moduleRef;
}

describe('McpServerModule', () => {
  it("creates the server's application context on the database of its paths", async () => {
    const paths = await createServerPaths();
    const moduleRef = await compile(paths);

    expect(moduleRef.get(StdioServer)).toBeInstanceOf(StdioServer);
    expect(moduleRef.get(HostToolRegistries)).toBeInstanceOf(HostToolRegistries);
    expect(moduleRef.get(DatabaseOptions).file).toBe(paths.dataFile);
  });

  it("runs play on no AI provider's runtime, which says the client's model is the GM", async () => {
    const runtime = (await compile(await createServerPaths())).get(AgentRuntime);

    expect(runtime).toBeInstanceOf(UnconfiguredAgentRuntime);
    await expect(
      runtime.generate({ input: 'Draft a campaign.', output: z.object({ title: z.string() }) })
    ).rejects.toThrow(MCP_SERVER_RUNS_NO_GM);
  });

  it("serves play's host tools and every session tool to each connection", async () => {
    const { tools } = (await compile(await createServerPaths())).get(HostToolRegistries).connect();

    expect(tools).toHaveLength(87);
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['create_campaign', 'open_session', 'record_narrative_influence'])
    );
  });
});

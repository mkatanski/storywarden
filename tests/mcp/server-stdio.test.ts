import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '../support/expect.js';
import type { AppConfig } from '../../src/core/types.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createCodexGmRuntime } from '../../src/gm/codex-gm.js';

/**
 * Unlike `server.test.ts`, nothing here is mocked: the test launches the MCP server with the
 * exact command the GM runtime hands to Codex and talks to it through the real MCP SDK client.
 * It catches failures that only show up in the SDK itself, such as tool schemas that cannot be
 * converted to JSON Schema.
 */

const CAMPAIGN_ID = 'campaign-stdio';
const SESSION_ID = 'session-stdio';

const config: AppConfig = {
  provider: 'codex_subscription',
  openAiApiKey: undefined,
  model: 'gpt-6.2-sol',
  modelReasoningEffort: 'medium',
  dataDir: '.codex-dm-data'
};

const mcpLaunchConfigSchema = z.object({
  mcp_servers: z.object({
    codex_dm: z.object({
      command: z.string(),
      args: z.array(z.string())
    })
  })
});

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createSeededDataDir() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-mcp-stdio-'));
  tempDirs.push(dataDir);

  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);
  createCampaignRepository(db).ensure({
    id: CAMPAIGN_ID,
    name: 'MCP stdio smoke',
    playMode: 'solo',
    systemModuleId: 'dnd5e-basic',
    systemModuleVersion: '1.0.0'
  });
  createSessionRepository(db).ensure({
    id: SESSION_ID,
    campaignId: CAMPAIGN_ID,
    title: 'MCP stdio smoke'
  });
  db.close();

  return dataDir;
}

function captureMcpLaunchConfig(dataDir: string) {
  let launchConfig: unknown;

  createCodexGmRuntime(
    config,
    {
      campaignId: CAMPAIGN_ID,
      dataDir,
      sessionId: SESSION_ID,
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0'
    },
    (_config, overrides) => {
      launchConfig = overrides?.config;

      return {
        startThread: () => ({
          run: () => Promise.reject(new Error('The stdio test never starts a Codex turn'))
        })
      };
    }
  );

  return mcpLaunchConfigSchema.parse(launchConfig).mcp_servers.codex_dm;
}

describe('MCP server over stdio', () => {
  it('lists every tool and answers a tool call through the real MCP SDK', async () => {
    const dataDir = await createSeededDataDir();
    const { command, args } = captureMcpLaunchConfig(dataDir);
    const transport = new StdioClientTransport({ command, args, stderr: 'pipe' });
    const client = new Client({ name: 'codex-dm-stdio-test', version: '0.0.0' });

    await client.connect(transport);

    try {
      const { tools } = await client.listTools();
      const toolNames = tools.map((tool) => tool.name);

      expect(toolNames).toEqual(
        expect.arrayContaining([
          'roll_dice',
          'remove_effect',
          'expire_effects',
          'apply_recovery',
          'register_narrative_ref',
          'record_narrative_influence'
        ])
      );
      for (const tool of tools) {
        expect(tool.inputSchema.type).toBe('object');
      }

      const result = await client.callTool({
        name: 'roll_dice',
        arguments: { notation: '2d6+1', seed: 42 }
      });

      expect(result.isError ?? false).toBe(false);
      expect(result.structuredContent).toEqual({
        notation: '2d6+1',
        rolls: [3, 5],
        modifier: 1,
        total: 9
      });
    } finally {
      await client.close();
    }
  });
});

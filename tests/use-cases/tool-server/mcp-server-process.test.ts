import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import {
  buildMcpServerLaunch,
  parseMcpServerArgs,
  type McpServerProcessOptions
} from '#use-cases/tool-server/launch.js';
import {
  readTurnContextMetadata,
  writeTurnContext
} from '#use-cases/tool-server/turn-context-file.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const options: McpServerProcessOptions = {
  campaignId: 'campaign-1',
  dataFile: '/tmp/data/codex-dm.sqlite',
  systemsRoot: '/tmp/systems',
  systemId: 'dnd5e',
  systemVersion: '0.2.0',
  sessionId: 'session-1',
  turnContextFile: '/tmp/data/runtime/campaign-1/session-1/turn-context.json'
};

describe('MCP server process helpers', () => {
  it('parses back the arguments the launch builder writes', () => {
    const launch = buildMcpServerLaunch(options);

    expect(parseMcpServerArgs(launch.args.slice(3))).toEqual(options);
  });

  it('launches the real entrypoint through tsx', () => {
    const launch = buildMcpServerLaunch(options);

    expect(launch.command).toBe(process.execPath);
    expect(launch.args[0]).toBe('--import');
    expect(launch.args[2]?.endsWith(path.join('src', 'apps', 'mcp-server', 'main.ts'))).toBe(true);
    expect(existsSync(launch.args[2] ?? '')).toBe(true);
    expect(launch.name).toBe('codex_dm');
  });

  it('defaults the systems root to the bundled systems directory', () => {
    const launch = buildMcpServerLaunch({
      campaignId: options.campaignId,
      dataFile: options.dataFile,
      systemId: options.systemId,
      systemVersion: options.systemVersion,
      sessionId: options.sessionId
    });

    expect(parseMcpServerArgs(launch.args.slice(3)).systemsRoot).toBe(DEFAULT_SYSTEMS_ROOT);
  });

  it('writes and reads turn metadata', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-turn-context-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'nested', 'turn-context.json');

    await writeTurnContext(file, { turnId: 't', policyVersionId: 2 });
    expect(readTurnContextMetadata(file)).toEqual({ turnId: 't', policyVersionId: 2 });

    await writeTurnContext(file, null);
    expect(await fs.readFile(file, 'utf8')).toBe('{}');
    expect(readTurnContextMetadata(file)).toBeUndefined();
  });

  it('rejects a flag without a value', () => {
    expect(() => parseMcpServerArgs(['--campaign-id'])).toThrow(
      'Missing value for argument: --campaign-id'
    );
  });
});

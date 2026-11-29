import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { BUILT_MCP_SERVER_ENTRY } from '../../testing/app-paths';
import { expect } from '@storywarden/shared/testing';
import {
  buildMcpServerLaunch,
  parseMcpServerArgs,
  type McpServerPathDefaults,
  type McpServerProcessOptions
} from './launch';
import { readTurnContextMetadata, writeTurnContext } from '../../infrastructure/turn-context-file';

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

const DEFAULT_DATA_FILE = '/home/ana/.local/share/Storywarden/codex-dm.sqlite';
const DEFAULT_SYSTEMS_ROOT = '/opt/storywarden/systems/';

const defaults: McpServerPathDefaults = {
  dataFile: () => DEFAULT_DATA_FILE,
  systemsRoot: () => DEFAULT_SYSTEMS_ROOT
};

/** Defaults that fail when called, for arguments that must not need them. */
const unusedDefaults: McpServerPathDefaults = {
  dataFile: () => {
    throw new Error('The default data file was resolved');
  },
  systemsRoot: () => {
    throw new Error('The default systems root was resolved');
  }
};

/** The arguments of one session, without the paths. */
const sessionArgs = [
  '--stdio',
  '--campaign-id',
  'campaign-1',
  '--system-id',
  'dnd5e',
  '--system-version',
  '0.2.0',
  '--session-id',
  'session-1'
];

describe('MCP server process helpers', () => {
  it('parses back the arguments the launch builder writes', () => {
    const launch = buildMcpServerLaunch(BUILT_MCP_SERVER_ENTRY, options);

    expect(parseMcpServerArgs(launch.args.slice(1))).toEqual(options);
  });

  it('takes the default database file and systems root when the arguments leave them out', () => {
    expect(parseMcpServerArgs(sessionArgs, defaults)).toEqual({
      campaignId: 'campaign-1',
      dataFile: DEFAULT_DATA_FILE,
      systemsRoot: DEFAULT_SYSTEMS_ROOT,
      systemId: 'dnd5e',
      systemVersion: '0.2.0',
      sessionId: 'session-1'
    });
  });

  it('prefers the paths the arguments name, and resolves no default for them', () => {
    const launch = buildMcpServerLaunch(BUILT_MCP_SERVER_ENTRY, options);

    expect(parseMcpServerArgs(launch.args.slice(1), unusedDefaults)).toEqual(options);
  });

  it('resolves the default only of the path the arguments leave out', () => {
    expect(
      parseMcpServerArgs([...sessionArgs, '--data-file', '/srv/storywarden/codex-dm.sqlite'], {
        ...unusedDefaults,
        systemsRoot: () => DEFAULT_SYSTEMS_ROOT
      })
    ).toMatchObject({
      dataFile: '/srv/storywarden/codex-dm.sqlite',
      systemsRoot: DEFAULT_SYSTEMS_ROOT
    });
  });

  it('names the arguments that are missing', () => {
    expect(() => parseMcpServerArgs(['--stdio', '--campaign-id', 'campaign-1'], defaults)).toThrow(
      'Missing arguments: --system-id, --system-version, --session-id'
    );
  });

  it('requires the paths too when there are no defaults', () => {
    expect(() => parseMcpServerArgs(sessionArgs)).toThrow(
      'Missing arguments: --data-file, --systems-root'
    );
  });

  it('runs the built server with the current Node binary', () => {
    const launch = buildMcpServerLaunch(BUILT_MCP_SERVER_ENTRY, options);

    expect(launch.command).toBe(process.execPath);
    expect(launch.args[0]).toBe(BUILT_MCP_SERVER_ENTRY);
    expect(existsSync(launch.args[0] ?? '')).toBe(true);
    expect(launch.name).toBe('codex_dm');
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

import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { McpServerProcessOptions } from './mcp-server-args';
import { parseMcpServerArgs, type McpServerPathDefaults } from './parse-mcp-server-args';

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

const options: McpServerProcessOptions = {
  campaignId: 'campaign-1',
  dataFile: '/tmp/data/codex-dm.sqlite',
  systemsRoot: '/tmp/systems',
  systemId: 'dnd5e',
  systemVersion: '0.2.0',
  sessionId: 'session-1'
};

/** The arguments of one session with both paths. */
const allArgs = [...sessionArgs, '--data-file', options.dataFile, '--systems-root', '/tmp/systems'];

describe('parseMcpServerArgs', () => {
  it('reads every argument', () => {
    expect(parseMcpServerArgs(allArgs)).toEqual(options);
  });

  it('takes the default database file and systems root when the arguments leave them out', () => {
    expect(parseMcpServerArgs(sessionArgs, defaults)).toEqual({
      ...options,
      dataFile: DEFAULT_DATA_FILE,
      systemsRoot: DEFAULT_SYSTEMS_ROOT
    });
  });

  it('prefers the paths the arguments name, and resolves no default for them', () => {
    expect(parseMcpServerArgs(allArgs, unusedDefaults)).toEqual(options);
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

  it('rejects a flag without a value', () => {
    expect(() => parseMcpServerArgs(['--campaign-id'])).toThrow(
      'Missing value for argument: --campaign-id'
    );
  });

  it('rejects an argument it does not know, such as the removed turn context file', () => {
    expect(() =>
      parseMcpServerArgs([...allArgs, '--turn-context-file', '/tmp/turn-context.json'])
    ).toThrow('Unknown argument: --turn-context-file');
  });
});

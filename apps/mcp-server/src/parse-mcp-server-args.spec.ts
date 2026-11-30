import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { parseMcpServerArgs, type McpServerPathDefaults } from './parse-mcp-server-args';

const DEFAULT_DATA_FILE = '/home/ana/.local/share/Storywarden/storywarden.sqlite';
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

const paths = { dataFile: '/tmp/data/storywarden.sqlite', systemsRoot: '/tmp/systems' };

/** Both paths, as the Claude Desktop extension's manifest may pass the systems root. */
const pathArgs = ['--data-file', paths.dataFile, '--systems-root', paths.systemsRoot];

describe('parseMcpServerArgs', () => {
  it('needs no argument: it takes the default database file and systems root', () => {
    expect(parseMcpServerArgs([], defaults)).toEqual({
      dataFile: DEFAULT_DATA_FILE,
      systemsRoot: DEFAULT_SYSTEMS_ROOT
    });
    expect(parseMcpServerArgs(['--stdio'], defaults)).toEqual({
      dataFile: DEFAULT_DATA_FILE,
      systemsRoot: DEFAULT_SYSTEMS_ROOT
    });
  });

  it('prefers the paths the arguments name, and resolves no default for them', () => {
    expect(parseMcpServerArgs(['--stdio', ...pathArgs], unusedDefaults)).toEqual(paths);
  });

  it('resolves the default only of the path the arguments leave out', () => {
    expect(
      parseMcpServerArgs(['--systems-root', '/ext/systems'], {
        ...unusedDefaults,
        dataFile: () => DEFAULT_DATA_FILE
      })
    ).toEqual({ dataFile: DEFAULT_DATA_FILE, systemsRoot: '/ext/systems' });
  });

  it('rejects a flag without a value', () => {
    expect(() => parseMcpServerArgs(['--data-file'], defaults)).toThrow(
      'Missing value for argument: --data-file'
    );
  });

  it.each([
    '--campaign-id',
    '--session-id',
    '--system-id',
    '--system-version',
    '--turn-context-file'
  ])('rejects %s, an argument of the removed one-session process', (argument) => {
    expect(() => parseMcpServerArgs([argument, 'x'], defaults)).toThrow(
      `Unknown argument: ${argument}`
    );
  });
});

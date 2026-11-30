import { describe, expect, it } from 'vitest';
import { databaseFileIn, resolveDatabaseFile, resolveDataDir, type UserMachine } from './data-dir';

const mac: UserMachine = { platform: 'darwin', homeDir: '/Users/ana' };
const linux: UserMachine = { platform: 'linux', homeDir: '/home/ana' };
const windows: UserMachine = { platform: 'win32', homeDir: 'C:\\Users\\ana' };

describe('resolveDataDir', () => {
  it("defaults to Storywarden in the user's Application Support folder on macOS", () => {
    expect(resolveDataDir({}, mac)).toBe('/Users/ana/Library/Application Support/Storywarden');
  });

  it('defaults to Storywarden in XDG_DATA_HOME on Linux', () => {
    expect(resolveDataDir({ XDG_DATA_HOME: '/data/ana' }, linux)).toBe('/data/ana/Storywarden');
  });

  it('falls back to ~/.local/share on Linux when XDG_DATA_HOME is unset, blank or relative', () => {
    for (const env of [{}, { XDG_DATA_HOME: ' ' }, { XDG_DATA_HOME: 'data' }]) {
      expect(resolveDataDir(env, linux)).toBe('/home/ana/.local/share/Storywarden');
    }
  });

  it('uses the XDG layout on the other Unix platforms', () => {
    expect(resolveDataDir({}, { platform: 'freebsd', homeDir: '/home/ana' })).toBe(
      '/home/ana/.local/share/Storywarden'
    );
  });

  it('defaults to Storywarden in APPDATA on Windows', () => {
    expect(resolveDataDir({ APPDATA: 'D:\\Roaming' }, windows)).toBe('D:\\Roaming\\Storywarden');
  });

  it('falls back to the roaming AppData folder under the home folder on Windows when APPDATA is unset', () => {
    expect(resolveDataDir({}, windows)).toBe('C:\\Users\\ana\\AppData\\Roaming\\Storywarden');
  });

  it('takes STORYWARDEN_DATA_DIR over the default, trimmed and as it is given', () => {
    expect(resolveDataDir({ STORYWARDEN_DATA_DIR: ' /srv/storywarden ' }, mac)).toBe(
      '/srv/storywarden'
    );
    expect(resolveDataDir({ STORYWARDEN_DATA_DIR: '.storywarden-data' }, linux)).toBe(
      '.storywarden-data'
    );
  });

  it('needs no machine when STORYWARDEN_DATA_DIR names the folder', () => {
    expect(resolveDataDir({ STORYWARDEN_DATA_DIR: '/srv/storywarden' })).toBe('/srv/storywarden');
  });

  it('fails without STORYWARDEN_DATA_DIR and without a machine to find the default for', () => {
    expect(() => resolveDataDir({ STORYWARDEN_DATA_DIR: ' ' })).toThrow(
      'STORYWARDEN_DATA_DIR is not set, and without the platform and home folder there is no default data directory'
    );
  });
});

describe('databaseFileIn', () => {
  it('names storywarden.sqlite in the data directory', () => {
    expect(databaseFileIn('/srv/storywarden')).toBe('/srv/storywarden/storywarden.sqlite');
  });
});

describe('resolveDatabaseFile', () => {
  it('is storywarden.sqlite in the data directory resolveDataDir finds', () => {
    expect(resolveDatabaseFile({}, linux)).toBe(
      '/home/ana/.local/share/Storywarden/storywarden.sqlite'
    );
    expect(resolveDatabaseFile({ STORYWARDEN_DATA_DIR: '/srv/storywarden' })).toBe(
      '/srv/storywarden/storywarden.sqlite'
    );
  });
});

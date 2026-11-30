import { describe, expect, it } from 'vitest';
import { loadOptionalEnvFile, type ReadTextFile } from './env-file';

const ENV_FILE = '/games/storywarden/.env';

/** An error as `fs.readFileSync` throws it, with the system error code. */
function systemError(code: string, message: string): Error {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

/** Reads from `files`, and fails as `fs.readFileSync` does for a path that is not there. */
function readFrom(files: Partial<Record<string, string>>): ReadTextFile {
  return (file) => {
    const content = files[file];

    if (content === undefined) {
      throw systemError('ENOENT', `no such file or directory, open '${file}'`);
    }

    return content;
  };
}

describe('loadOptionalEnvFile', () => {
  it('leaves the environment as it is when there is no file', () => {
    const env = { STORYWARDEN_PROVIDER: 'openai_api' };

    loadOptionalEnvFile(env, ENV_FILE, readFrom({}));

    expect(env).toEqual({ STORYWARDEN_PROVIDER: 'openai_api' });
  });

  it('adds the variables the file sets', () => {
    const env = {};

    loadOptionalEnvFile(
      env,
      ENV_FILE,
      readFrom({
        [ENV_FILE]: '# development\nSTORYWARDEN_PROVIDER=openai_api\nOPENAI_MODEL="gpt-6.2-astra"\n'
      })
    );

    expect(env).toEqual({ STORYWARDEN_PROVIDER: 'openai_api', OPENAI_MODEL: 'gpt-6.2-astra' });
  });

  it('keeps a variable the environment already sets, even a blank one', () => {
    const env = { OPENAI_MODEL: 'gpt-6.2-sol', STORYWARDEN_DATA_DIR: '' };

    loadOptionalEnvFile(
      env,
      ENV_FILE,
      readFrom({
        [ENV_FILE]:
          'OPENAI_MODEL=gpt-6.2-astra\nSTORYWARDEN_DATA_DIR=.storywarden-data\nOPENAI_REASONING_EFFORT=high\n'
      })
    );

    expect(env).toEqual({
      OPENAI_MODEL: 'gpt-6.2-sol',
      STORYWARDEN_DATA_DIR: '',
      OPENAI_REASONING_EFFORT: 'high'
    });
  });

  it('skips a line that sets no variable and loads the rest, as Node parses the file', () => {
    const env = {};

    loadOptionalEnvFile(
      env,
      ENV_FILE,
      readFrom({ [ENV_FILE]: 'not a variable\nSTORYWARDEN_PROVIDER=openai_api\n' })
    );

    expect(env).toEqual({ STORYWARDEN_PROVIDER: 'openai_api' });
  });

  it('fails with an error that names the file when the file exists but cannot be read', () => {
    const env = {};
    const unreadable: ReadTextFile = (file) => {
      throw systemError('EACCES', `permission denied, open '${file}'`);
    };

    expect(() => {
      loadOptionalEnvFile(env, ENV_FILE, unreadable);
    }).toThrow(
      `Cannot read the .env file ${ENV_FILE} (EACCES: permission denied, open '${ENV_FILE}'). The file is optional: fix it or remove it.`
    );
    expect(env).toEqual({});
  });
});

import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import type { Storage } from '#composition/index.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { createScriptedAgentRuntime } from '../../support/scripted-agent-runtime.js';
import { cleanupTempDirs, createTempDir } from './support.js';

// Records every storage the use cases open, so a test can check that it was closed again.
const { openedStorages } = vi.hoisted(() => ({ openedStorages: [] as Storage[] }));

vi.mock('#composition/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#composition/index.js')>();

  return {
    ...actual,
    openStorage(dataFile: string): Storage {
      const storage = actual.openStorage(dataFile);
      openedStorages.push(storage);
      return storage;
    }
  };
});

afterEach(async () => {
  for (const storage of openedStorages.splice(0)) {
    if (storage.db.open) {
      storage.db.close();
    }
  }

  await cleanupTempDirs();
});

function env(dataDir: string) {
  return { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
}

describe('createLiveSession', () => {
  it('opens one storage of its own, which close() closes once', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(env(dataDir), {
      agentRuntime: createScriptedAgentRuntime().runtime
    });

    expect(openedStorages.map((storage) => storage.dataFile)).toEqual([
      path.join(dataDir, 'codex-dm.sqlite')
    ]);
    expect(session.listEvents()).toEqual(expect.any(Array));

    session.close();

    expect(openedStorages[0]?.db.open).toBe(false);
    expect(() => session.listEvents()).toThrow('The database connection is not open');
    expect(() => {
      session.close();
    }).not.toThrow();
  });

  it('closes its storage when the session setup fails', async () => {
    const dataDir = await createTempDir();
    const seed = createLiveSession(env(dataDir), {
      campaignId: 'campaign-missing-policy',
      agentRuntime: createScriptedAgentRuntime().runtime
    });

    seed.close();
    // The policy file of an existing campaign is required; without it the setup fails.
    const policyFile = path.join(
      dataDir,
      'campaigns',
      'campaign-missing-policy',
      'policy',
      'policy.v1.yaml'
    );
    await fs.rm(policyFile);

    expect(() =>
      createLiveSession(env(dataDir), {
        campaignId: 'campaign-missing-policy',
        agentRuntime: createScriptedAgentRuntime().runtime
      })
    ).toThrowError(/policy\.v1\.yaml/);
    expect(openedStorages).toHaveLength(2);
    expect(openedStorages[1]?.db.open).toBe(false);
  });

  it('checks the session id before it opens anything', async () => {
    const dataDir = await createTempDir();

    expect(() =>
      createLiveSession(env(dataDir), {
        sessionId: '../escape',
        agentRuntime: createScriptedAgentRuntime().runtime
      })
    ).toThrowError(/sessionId must be a single safe path segment/);
    expect(openedStorages).toEqual([]);
    await expect(fs.access(path.join(dataDir, 'codex-dm.sqlite'))).rejects.toThrow();
  });
});

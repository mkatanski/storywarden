import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { AppScope } from '#use-cases/scopes/app-scope.js';
import { createScriptedAgentRuntime } from '../../support/scripted-agent-runtime.js';
import { cleanupTempDirs, createTempDir } from './support.js';
import { testAppPaths } from '../../support/app-paths.js';

// Records every app scope the use cases open, so a test can check that it was closed again.
const openAppScope = vi.spyOn(AppScope, 'open');

function openedAppScopes(): AppScope[] {
  return openAppScope.mock.results.flatMap((result) =>
    result.type === 'return' ? [result.value] : []
  );
}

afterEach(async () => {
  for (const appScope of openedAppScopes()) {
    appScope.close();
  }

  openAppScope.mockClear();
  await cleanupTempDirs();
});

function env(dataDir: string) {
  return { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
}

describe('createLiveSession', () => {
  it('opens one app scope of its own, which close() closes once', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(env(dataDir), {
      ...testAppPaths,
      agentRuntime: createScriptedAgentRuntime().runtime
    });

    expect(openedAppScopes().map((appScope) => appScope.dataFile)).toEqual([
      path.join(dataDir, 'codex-dm.sqlite')
    ]);
    expect(session.listEvents()).toEqual(expect.any(Array));

    session.close();

    expect(openedAppScopes()[0]?.db.open).toBe(false);
    expect(() => session.listEvents()).toThrow('The database connection is not open');
    expect(() => {
      session.close();
    }).not.toThrow();
  });

  it('closes its app scope when the session setup fails', async () => {
    const dataDir = await createTempDir();
    const seed = createLiveSession(env(dataDir), {
      ...testAppPaths,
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
        ...testAppPaths,
        campaignId: 'campaign-missing-policy',
        agentRuntime: createScriptedAgentRuntime().runtime
      })
    ).toThrow(/policy\.v1\.yaml/);
    expect(openedAppScopes()).toHaveLength(2);
    expect(openedAppScopes()[1]?.db.open).toBe(false);
  });

  it('checks the session id before it opens anything', async () => {
    const dataDir = await createTempDir();

    expect(() =>
      createLiveSession(env(dataDir), {
        ...testAppPaths,
        sessionId: '../escape',
        agentRuntime: createScriptedAgentRuntime().runtime
      })
    ).toThrow(/sessionId must be a single safe path segment/);
    expect(openAppScope).not.toHaveBeenCalled();
    await expect(fs.access(path.join(dataDir, 'codex-dm.sqlite'))).rejects.toThrow();
  });
});

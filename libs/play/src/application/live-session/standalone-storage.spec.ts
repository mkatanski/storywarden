import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createLiveSession } from '../bootstrap';
import { AppScope } from '../scopes/app.scope';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

// Records the app scope of every application context the use cases create, so a test can check
// that the context closed its connection again.
const appScopeFromContext = vi.spyOn(AppScope, 'fromContext');

function openedAppScopes(): AppScope[] {
  return appScopeFromContext.mock.results.flatMap((result) =>
    result.type === 'return' ? [result.value] : []
  );
}

afterEach(async () => {
  for (const appScope of openedAppScopes()) {
    if (appScope.db.open) {
      appScope.db.close();
    }
  }

  appScopeFromContext.mockClear();
  await cleanupTempDirs();
});

function env(dataDir: string) {
  return { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
}

describe('createLiveSession', () => {
  it('creates one application context of its own, which close() closes', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(env(dataDir), {
      ...testAppPaths,
      agentRuntime: createScriptedAgentRuntime().runtime
    });

    expect(openedAppScopes().map((appScope) => appScope.dataFile)).toEqual([
      path.join(dataDir, 'codex-dm.sqlite')
    ]);
    expect(session.listEvents()).toEqual(expect.any(Array));

    await session.close();

    expect(openedAppScopes()[0]?.db.open).toBe(false);
    expect(() => session.listEvents()).toThrow('The database connection is not open');
    await expect(session.close()).resolves.toBeUndefined();
  });

  it('closes its application context when the session setup fails', async () => {
    const dataDir = await createTempDir();
    const seed = await createLiveSession(env(dataDir), {
      ...testAppPaths,
      campaignId: 'campaign-missing-policy',
      agentRuntime: createScriptedAgentRuntime().runtime
    });

    await seed.close();
    // The policy file of an existing campaign is required; without it the setup fails.
    const policyFile = path.join(
      dataDir,
      'campaigns',
      'campaign-missing-policy',
      'policy',
      'policy.v1.yaml'
    );
    await fs.rm(policyFile);

    await expect(
      createLiveSession(env(dataDir), {
        ...testAppPaths,
        campaignId: 'campaign-missing-policy',
        agentRuntime: createScriptedAgentRuntime().runtime
      })
    ).rejects.toThrow(/policy\.v1\.yaml/);
    expect(openedAppScopes()).toHaveLength(2);
    expect(openedAppScopes()[1]?.db.open).toBe(false);
  });

  it('checks the session id before it opens anything', async () => {
    const dataDir = await createTempDir();

    await expect(
      createLiveSession(env(dataDir), {
        ...testAppPaths,
        sessionId: '../escape',
        agentRuntime: createScriptedAgentRuntime().runtime
      })
    ).rejects.toThrow(/sessionId must be a single safe path segment/);
    expect(appScopeFromContext).not.toHaveBeenCalled();
    await expect(fs.access(path.join(dataDir, 'codex-dm.sqlite'))).rejects.toThrow();
  });
});

import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { GameDatabase } from '@storywarden/core/database';
import { HostToolRegistries } from '@storywarden/play';
import { createMcpServer } from './server';
import { cleanupTempDirs, createServerPaths } from './testing/session-fixture';

// Records the application context the server creates, so a test can check that it closed the
// connection again.
const createContext = vi.spyOn(NestFactory, 'createApplicationContext');

function createdApps(): Promise<INestApplicationContext[]> {
  return Promise.all(
    createContext.mock.results.flatMap((result) => (result.type === 'return' ? [result.value] : []))
  );
}

afterEach(async () => {
  await Promise.all((await createdApps()).map((app) => app.close()));
  createContext.mockClear();
  await cleanupTempDirs();
});

async function onlyConnection() {
  const apps = await createdApps();

  expect(apps).toHaveLength(1);

  return defined(apps[0], 'application context').get<GameDatabase>(GameDatabase).connection;
}

describe('the MCP server application context', () => {
  it('serves the tools from a context that close() closes, and closing twice is safe', async () => {
    const app = await createMcpServer(await createServerPaths());

    await expect(
      app.get(HostToolRegistries).connect().execute('list_campaigns', {})
    ).resolves.toEqual({ campaigns: [] });
    expect((await onlyConnection()).isOpen).toBe(true);

    await app.close();

    expect((await onlyConnection()).isOpen).toBe(false);
    await expect(app.close()).resolves.toBeUndefined();
  });
});

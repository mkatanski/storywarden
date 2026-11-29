import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { GameDatabase } from '@storywarden/core/database';
import { createMcpServer, startMcpServer } from './server';
import { SessionTools } from './session-tools';
import { cleanupTempDirs, seedCampaignSession } from './testing/session-fixture';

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
    const app = await createMcpServer(await seedCampaignSession());

    await expect(
      (await app.get(SessionTools).open()).execute('list_characters', {})
    ).resolves.toEqual({
      characters: []
    });
    expect((await onlyConnection()).isOpen).toBe(true);

    await app.close();

    expect((await onlyConnection()).isOpen).toBe(false);
    await expect(app.close()).resolves.toBeUndefined();
  });

  it('closes its context before rethrowing when the session is missing', async () => {
    const options = await seedCampaignSession();

    await expect(startMcpServer({ ...options, sessionId: 'missing-session' })).rejects.toThrow(
      'Missing session: missing-session'
    );
    expect((await onlyConnection()).isOpen).toBe(false);
  });

  it('closes its context before rethrowing when the campaign is missing', async () => {
    const options = await seedCampaignSession();

    await expect(startMcpServer({ ...options, campaignId: 'missing-campaign' })).rejects.toThrow(
      'Missing campaign: missing-campaign'
    );
    expect((await onlyConnection()).isOpen).toBe(false);
  });
});

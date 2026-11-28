import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, type GameDb } from '@storywarden/core/database';
import { AppScope } from './app.scope';

// Records every database connection opened in this file, so a test can check that one was closed.
const { openedDatabases } = vi.hoisted(() => ({ openedDatabases: [] as GameDb[] }));

vi.mock('@storywarden/core/database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@storywarden/core/database')>();

  return {
    ...actual,
    createDatabase(filename: string): GameDb {
      const db = actual.createDatabase(filename);
      openedDatabases.push(db);
      return db;
    }
  };
});

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-app-scope-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const db of openedDatabases.splice(0)) {
    if (db.open) {
      db.close();
    }
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AppScope', () => {
  it('opens a migrated database next to its data dir', async () => {
    const dir = await createTempDir();
    const appScope = AppScope.open(path.join(dir, 'codex-dm.sqlite'));

    try {
      const campaignId = appScope.campaign.campaigns.create({
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        name: 'Storage',
        playMode: 'solo'
      });

      expect(appScope.dataDir).toBe(dir);
      expect(appScope.campaign.campaigns.get(campaignId)?.name).toBe('Storage');
    } finally {
      appScope.close();
    }
  });

  it('rolls back a failed transaction', async () => {
    const dir = await createTempDir();
    const appScope = AppScope.open(path.join(dir, 'codex-dm.sqlite'));
    let campaignId = '';

    try {
      expect(() =>
        appScope.transaction(() => {
          campaignId = appScope.campaign.campaigns.create({
            systemModuleId: 'example-fantasy',
            systemModuleVersion: '0.2.0',
            name: 'Rolled back',
            playMode: 'solo'
          });
          throw new Error('abort');
        })
      ).toThrow('abort');

      expect(campaignId).not.toBe('');
      expect(appScope.campaign.campaigns.get(campaignId)).toBeNull();
    } finally {
      appScope.close();
    }
  });

  it('closes its connection, and a second close() does not throw', async () => {
    const dir = await createTempDir();
    const appScope = AppScope.open(path.join(dir, 'codex-dm.sqlite'));

    appScope.close();

    expect(appScope.db.open).toBe(false);
    expect(() => {
      appScope.close();
    }).not.toThrow();
  });

  it('closes the database again when a migration fails', async () => {
    const dataFile = path.join(await createTempDir(), 'codex-dm.sqlite');
    // A migration history that names a migration the app no longer has makes migrating fail.
    const stale = createDatabase(dataFile);

    stale.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY)');
    stale.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run('0000_removed.sql');
    stale.close();
    openedDatabases.splice(0);

    expect(() => AppScope.open(dataFile)).toThrow(/unknown migrations: 0000_removed\.sql/);
    expect(openedDatabases).toHaveLength(1);
    expect(openedDatabases[0]?.open).toBe(false);
  });
});

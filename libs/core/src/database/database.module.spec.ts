import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedCampaign } from '../testing/game-db-seeds';
import { migrationNames } from '../testing/migration-names';
import type { GameDb } from './database';
import { DatabaseModule } from './database.module';
import { DatabaseOptions } from './database-options';
import { DrizzleDatabase } from './drizzle-database';
import { GameDatabase } from './game-database';
import { TransactionRunner } from './transaction-runner';

// Records every connection opened in this file, so a test can check that one was closed.
const { openedConnections } = vi.hoisted(() => ({ openedConnections: [] as GameDb[] }));

vi.mock('./database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./database')>();

  return {
    ...actual,
    createDatabase(filename: string): GameDb {
      const connection = actual.createDatabase(filename);
      openedConnections.push(connection);
      return connection;
    }
  };
});

const tempDirs: string[] = [];

async function createDataFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-database-module-'));
  tempDirs.push(dir);
  return path.join(dir, 'game.sqlite');
}

function createContext(file: string) {
  return Test.createTestingModule({
    imports: [DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(file) })]
  }).compile();
}

afterEach(async () => {
  for (const connection of openedConnections.splice(0)) {
    if (connection.isOpen) {
      connection.close();
    }
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('DatabaseModule', () => {
  it('provides one migrated connection to the file its options name, the Drizzle client and a transaction runner on it', async () => {
    const file = await createDataFile();
    const app = await createContext(file);

    try {
      const { connection } = app.get<GameDatabase>(GameDatabase);
      const { db } = app.get<DrizzleDatabase>(DrizzleDatabase);
      const transactions = app.get<TransactionRunner>(TransactionRunner);

      expect(app.get<DatabaseOptions>(DatabaseOptions).file).toBe(file);
      expect(openedConnections).toEqual([connection]);
      expect(db.$client).toBe(connection);
      expect(
        connection
          .prepare('SELECT name FROM __drizzle_migrations ORDER BY id')
          .all()
          .map((row) => row.name)
      ).toEqual(migrationNames());
      expect(() =>
        transactions.run(() => {
          seedCampaign(connection);
          throw new Error('abort');
        })
      ).toThrow('abort');
      expect(connection.prepare('SELECT id FROM campaigns').all()).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('closes the connection when the context closes, and a second close is safe', async () => {
    const app = await createContext(await createDataFile());
    const { connection } = app.get<GameDatabase>(GameDatabase);

    await app.close();

    expect(connection.isOpen).toBe(false);
    await expect(app.close()).resolves.toBeUndefined();
    expect(connection.isOpen).toBe(false);
  });

  it('closes the connection again when a migration fails, and fails the bootstrap', async () => {
    const file = await createDataFile();
    // A migration history that names a migration the app no longer has makes migrating fail.
    const { createDatabase } = await vi.importActual<typeof import('./database')>('./database');
    const stale = createDatabase(file);

    stale.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY)');
    stale.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run('0000_removed.sql');
    stale.close();

    await expect(createContext(file)).rejects.toThrow(/unknown migrations: 0000_removed\.sql/);
    expect(openedConnections).toHaveLength(1);
    expect(openedConnections[0]?.isOpen).toBe(false);
  });
});

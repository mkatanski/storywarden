import fs from 'node:fs';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { migrateTheLegacyWay } from '../../testing/legacy-databases';
import { createDatabase, type GameDb } from '../database';
import * as audit from './audit.schema';
import * as campaigns from './campaigns.schema';
import * as characters from './characters.schema';
import * as combat from './combat.schema';
import * as narrative from './narrative.schema';
import * as rules from './rules.schema';

type Snapshot = Parameters<typeof generateMigration>[0];

const SCHEMA = { ...audit, ...campaigns, ...characters, ...combat, ...narrative, ...rules };
const MIGRATIONS = new URL('../migrations/', import.meta.url);
const MIGRATION_TABLES = new Set(['schema_migrations', '__drizzle_migrations']);

const openConnections: GameDb[] = [];

function openDatabase() {
  const db = createDatabase(':memory:');
  openConnections.push(db);
  return db;
}

/** Collapses whitespace and drops identifier quotes, which differ between the two DDL writers. */
function normalize(sql: string) {
  return sql
    .replace(/[`"]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .trim();
}

/** Every `CHECK (...)` expression in a `CREATE TABLE` statement, normalized and sorted. */
function readChecks(sql: string) {
  const checks: string[] = [];

  for (const match of sql.matchAll(/CHECK\s*\(/gi)) {
    let depth = 1;
    let end = match.index + match[0].length;

    while (depth > 0) {
      const char = sql[end];
      depth += char === '(' ? 1 : char === ')' ? -1 : 0;
      end += 1;
    }

    checks.push(normalize(sql.slice(match.index + match[0].length, end - 1)));
  }

  return checks.sort();
}

function readIndexes(db: GameDb, table: string) {
  const indexes = db
    .prepare<[string], { name: string; unique: number; origin: string; partial: number }>(
      'SELECT name, "unique", origin, partial FROM pragma_index_list(?)'
    )
    .all(table);

  return indexes
    .map((index) => {
      const sql = db
        .prepare<[string], string | null>('SELECT sql FROM sqlite_master WHERE name = ?')
        .pluck()
        .get(index.name);

      return {
        // A UNIQUE or PRIMARY KEY constraint's index is named by SQLite in creation order.
        name: index.origin === 'c' ? index.name : index.origin,
        unique: index.unique,
        columns: db
          .prepare(
            'SELECT name, "desc", coll FROM pragma_index_xinfo(?) WHERE key = 1 ORDER BY seqno'
          )
          .all(index.name),
        where: index.partial && sql ? normalize(sql.slice(sql.search(/\sWHERE\s/i))) : null
      };
    })
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

function readForeignKeys(db: GameDb, table: string) {
  const rows = db
    .prepare<
      [string],
      { id: number; table: string; from: string; to: string; on_update: string; on_delete: string }
    >('SELECT id, "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list(?)')
    .all(table);
  const keys = new Map<number, { references: string; from: string[]; to: string[]; on: string }>();

  for (const row of rows) {
    const key = keys.get(row.id) ?? {
      references: row.table,
      from: [],
      to: [],
      on: `update ${row.on_update}, delete ${row.on_delete}`
    };
    key.from.push(row.from);
    key.to.push(row.to);
    keys.set(row.id, key);
  }

  return [...keys.values()].sort((left, right) =>
    JSON.stringify(left).localeCompare(JSON.stringify(right))
  );
}

/**
 * The structure of every table, as SQLite reports it: columns with type, `NOT NULL`, default and
 * primary key position, foreign keys with their actions, indexes with columns, order, collation and
 * `WHERE`, CHECK expressions, `AUTOINCREMENT`, and how many foreign keys are `DEFERRABLE`. Virtual
 * tables and the tables FTS5 keeps behind them are listed apart.
 */
function describeSchema(db: GameDb) {
  const tables = db
    .prepare<[], { name: string; sql: string }>(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
    .all()
    .filter((table) => !MIGRATION_TABLES.has(table.name));
  const virtualTables = tables
    .filter((table) => /^CREATE VIRTUAL TABLE/i.test(table.sql))
    .map((table) => table.name);
  const isFts5Storage = (name: string) =>
    virtualTables.some((virtualTable) => name.startsWith(`${virtualTable}_`));

  return {
    virtualTables,
    tables: Object.fromEntries(
      tables
        .filter((table) => !virtualTables.includes(table.name) && !isFts5Storage(table.name))
        .map((table) => [
          table.name,
          {
            columns: db
              .prepare<
                [string],
                {
                  name: string;
                  type: string;
                  notnull: number;
                  dflt_value: string | null;
                  pk: number;
                }
              >('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_xinfo(?)')
              .all(table.name)
              .map((column) => ({ ...column, type: column.type.toUpperCase() })),
            foreignKeys: readForeignKeys(db, table.name),
            indexes: readIndexes(db, table.name),
            checks: readChecks(table.sql),
            autoincrement: /\bAUTOINCREMENT\b/i.test(table.sql),
            deferrableForeignKeys: table.sql.match(/DEFERRABLE INITIALLY DEFERRED/gi)?.length ?? 0
          }
        ])
    )
  };
}

type TableDescription = ReturnType<typeof describeSchema>['tables'][string];

function withoutDeferrable(tables: Record<string, TableDescription>) {
  return Object.fromEntries(
    Object.entries(tables).map(([name, table]) => [name, { ...table, deferrableForeignKeys: 0 }])
  );
}

function deferrableTables(tables: Record<string, TableDescription>) {
  return Object.entries(tables)
    .filter(([, table]) => table.deferrableForeignKeys > 0)
    .map(([name, table]) => [name, table.deferrableForeignKeys]);
}

/** A database built only from the Drizzle schema, with the DDL drizzle-kit generates for it. */
async function createFromSchema() {
  const db = openDatabase();
  const statements = await generateMigration(
    await generateDrizzleJson({}),
    await generateDrizzleJson(SCHEMA)
  );

  for (const statement of statements) {
    db.exec(statement);
  }

  return db;
}

afterEach(() => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }
});

describe('the Drizzle schema', () => {
  it("matches the baseline's tables, columns, keys, indexes and checks", async () => {
    const baselineDb = openDatabase();
    migrateTheLegacyWay(baselineDb);

    const baseline = describeSchema(baselineDb);
    const fromSchema = describeSchema(await createFromSchema());

    expect(Object.keys(fromSchema.tables)).toHaveLength(35);
    expect(withoutDeferrable(fromSchema.tables)).toEqual(withoutDeferrable(baseline.tables));

    // What Drizzle cannot declare, and the baseline migration keeps in hand-written SQL.
    expect(baseline.virtualTables).toEqual(['compendium_records_fts', 'rules_sections_fts']);
    expect(fromSchema.virtualTables).toEqual([]);
    expect(deferrableTables(baseline.tables)).toEqual([
      ['combatant_slot_states', 1],
      ['encounter_states', 1]
    ]);
    expect(deferrableTables(fromSchema.tables)).toEqual([]);
  });

  it('is what the newest migration snapshot holds, so drizzle-kit generate finds no change', async () => {
    const newest = fs.readdirSync(MIGRATIONS).sort().at(-1);
    const snapshot = JSON.parse(
      fs.readFileSync(new URL(`${newest ?? ''}/snapshot.json`, MIGRATIONS), 'utf8')
    ) as Snapshot;

    await expect(generateMigration(snapshot, await generateDrizzleJson(SCHEMA))).resolves.toEqual(
      []
    );
  });
});

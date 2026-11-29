# Persistence: SQLite, Drizzle and migrations

How the game database is opened, described, queried, written in transactions and migrated. Read
it before you add or change a table, a column, a migration, a `Drizzle<Name>Repository`, a query,
or a transaction boundary. `docs/architecture/design.md` section 8 has the reasoning
(8.1 the schema, 8.2 repositories on Drizzle, 8.3 migrations).

## Contents

- One connection per application context
- The schema
- Repositories
- Writing queries
- Raw SQL
- JSON columns and row checks
- Result order
- Transactions
- Migrations
- Specs

## One connection per application context

`DatabaseModule.forRootAsync(...)` (`@storywarden/core/database`, global) opens one connection
when the application context starts and closes it with the context: a `DatabaseSync` of Node's
built-in `node:sqlite` (`GameDb`), so no app carries a native module. It provides:

- `GameDatabase`: the connection (`SqliteGameDatabase.open(file)`, which creates it and runs the
  migrations it lacks).
- `DrizzleDatabase`: the Drizzle client on that connection, `database.db` of type `DrizzleDb`.
- `TransactionRunner`: `DrizzleTransactionRunner`, for classes that run no SQL themselves.

`createDatabase(file)` sets the busy timeout (5000 ms; node:sqlite waits for none by default)
first, then write-ahead logging, then foreign keys. The MCP server process writes the same file as
the app: WAL lets one connection read while the other writes, and the busy timeout makes a write
wait for the other's lock instead of failing at once. The repo uses no `@nestjs/drizzle` and no
Drizzle module of its own: that package injects by a string token and would own a second
connection.

## The schema

One schema for the whole database, in `libs/core/src/database/schema/`, one file per context's
tables (`audit.schema.ts`, `campaigns.schema.ts`, `characters.schema.ts`, `combat.schema.ts`,
`narrative.schema.ts`, `rules.schema.ts`), every table exported by name from
`@storywarden/core/database` (`eventLog`, `turns`, `campaigns`, `progressionRecords`, ...).

It lives in core because foreign keys cross contexts: a character row references its campaign, and
a Drizzle table that references another must import it, so per-context schema files would make
characters import campaigns, a cycle. The database also has one migration history. A context
writes only its own tables; reading another context's table in a join or a reference check is
fine.

Conventions in the schema files:

- Explicit column names (`text('session_id')`), and CHECK constraints named
  `<table>_<column>_check`.
- No `enum` on text columns and no JSON mode: zod checks those values when a row is read.
- Combat's two `DEFERRABLE INITIALLY DEFERRED` foreign keys (`encounter_states` and
  `combatant_slot_states` onto `encounter_combatant_states`) are declared without the clause,
  which Drizzle cannot express; the SQL in the migration holds it.
- The FTS5 tables (`rules_sections_fts`, `compendium_records_fts`) have no Drizzle table.
- Persisted names keep the words they were created with (`session_cadence_state`,
  `resolution_resolved`); renaming one is a migration and a change to stored data
  (design.md 3.2).

## Repositories

A repository is `Drizzle<Name>Repository` in
`infrastructure/persistence/drizzle-<name>.repository.ts`, its collaborators in
`drizzle-<name>-repository/` when it outgrows one file:

```ts
@Injectable()
export class DrizzleCheckpointRepository extends CheckpointRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }
  // ...
}
```

- It extends exactly one port, the abstract class `<Name>Repository` in `application/ports/`
  (`modules-and-ports.md` has why). The library's module binds the port with `useClass` and
  exports the port; `testing/index.ts` exports the adapter class for specs elsewhere.
- It hands `this.db` to its collaborators, which build their own queries
  (`drizzle-rules-repository/`, `drizzle-combat-state-repository/` with one class per table).
- A repository behind an aggregate loads and saves it (`load`, `save`, and `add` for a new one) and
  keeps the row reads its queries need (`get`, `listByCampaign`).
- Specs build it with `new DrizzleXRepository(drizzleDatabaseOn(db))` (`@storywarden/core/testing`)
  on `createDatabase(':memory:')` after `runMigrations(db)`.

## Writing queries

- Build each query where it runs, on the root client:
  `this.db.select({ ... }).from(turns).where(eq(turns.id, id))`. Do not cache prepared statements
  in the constructor: compiling a query costs microseconds, and a query built where it runs reads
  like the SQL it stands for.
- Run every query through core's helpers, never `.all()`, `.get()` or `.run()` yourself:
  `selectRows(query, shape)`, `selectRow(query, shape)` (`undefined` when no row matches),
  `selectExists(query)` and `runStatement(statement)`. Drizzle wraps a failed statement's error in
  a `DrizzleQueryError` whose message is the SQL; the helpers rethrow the driver's own error, so
  callers read `FOREIGN KEY constraint failed` or `database is locked`, and checks of `error.code`
  (rules' FTS syntax errors) keep working.
- Select explicit fields (`{ eventId: eventLog.id, ... }`) and pass a `RowShape`, `{ label, row }`
  with a zod schema of the row. Every row is checked, and a bad one fails with
  `Unexpected <label> row read from the database: ...`.
- An insert writes every column: `NULL` for an omitted nullable one, the schema's default for an
  omitted one with a default (the schema spec pins those defaults to the database's). Take an
  inserted rowid from `lastInsertRowid`; use `.returning({ ... })` only where a write must read a
  value back (the progression insert's `created_at`), through `selectRow` or `selectRows`.
- An update leaves a key whose value is `undefined` out of `SET`. Write `?? null` where the column
  must be cleared (an effect without an end clears `ended_at`).
- Conflict clauses keep exact semantics:
  - `ON CONFLICT (a, b) DO UPDATE` is
    ``.onConflictDoUpdate({ target: [t.a, t.b], set: { c: sql`excluded.c` } })``, with every
    `excluded.` term and every other `SET` term (`` updatedAt: sql`CURRENT_TIMESTAMP` ``).
  - `ON CONFLICT (id) DO NOTHING` is `onConflictDoNothing({ target: t.id })`, which skips only a
    conflict on that key.
  - `INSERT OR REPLACE` and `INSERT OR IGNORE` stay whole raw statements,
    ``runStatement({ run: () => this.db.run(sql`INSERT OR REPLACE ...`) })``. `OR REPLACE`
    deletes the conflicting row first, so its `ON DELETE CASCADE` children go too (a replaced
    `compendium_records` row takes its `compendium_facets`), and `OR IGNORE` also skips rows that
    break `NOT NULL` or `CHECK`; the builder has neither. Bind each value of such a statement with
    `sql.param(...)`: a bare `${undefined}` renders nothing.

## Raw SQL

- Use `sql` inside the builder for what it has no operator for: `COALESCE(MAX(...), 0) + 1`,
  `CURRENT_TIMESTAMP`, a constant in an existence check (``select({ found: sql`1` })``),
  `COLLATE NOCASE`, `json_each`, and FTS5's `MATCH` and `rank`.
- A raw `sql` field of a select comes back as a `bigint`, because Drizzle's node:sqlite driver
  reads a mapped select's integers as `bigint` (`setReadBigInts`) and only columns decode them.
  Map it:
  ``sql`COALESCE(MAX(${turns.sequence}), 0) + 1`.mapWith(Number)``.
- Select from an FTS5 table with ``.from(sql`rules_sections_fts`)`` and raw fields, with the pack
  as a bound parameter of the condition: every rules search is scoped to one pack. A whole raw
  statement (an FTS5 insert or delete) still goes through `runStatement`.
- Drizzle decodes an `INTEGER` column with `Number`, so text stored in one by hand reads as `NaN`,
  and the row check reports `received NaN`.

What node:sqlite does on the raw connection (`db.prepare(sql).get()`, `.all()`, `.run()`), which
the migration runner, the seed helpers and specs use:

- Integers come back as numbers (a value beyond the safe range throws), blobs as `Uint8Array`, and
  each row is an object without a prototype; `toEqual` compares it like a plain object. There is no
  `pluck()`: map the rows (`.all().map((row) => row.name)`), and alias an expression
  (`SELECT COUNT(*) AS count`).
- Bind `null`, never `undefined`: Node 24 refuses to bind `undefined`, while Node 26 binds it as
  NULL, so code that passes `undefined` works in the specs and fails in Claude Desktop.
- A placeholder that gets no value binds NULL, where better-sqlite3 threw `Too few parameter values
were provided`; too many values still throw `column index out of range`. Drizzle builds its
  parameters from the same template as the SQL, so this only concerns hand-written
  `prepare(...).run(...)` calls: count them.
- A failed statement throws an `Error` with SQLite's message, the code `ERR_SQLITE_ERROR` for every
  SQLite failure, and SQLite's result code, as a number, in `errcode`
  (`SQLITE_CONSTRAINT_FOREIGNKEY` is 787). Specs match it with
  `sqliteError('SQLITE_CONSTRAINT_FOREIGNKEY')` (`@storywarden/core/testing`).
- No `pragma()` and no transaction helper: read a pragma with
  `prepare('PRAGMA foreign_keys').get()`, and run a transaction with `runInTransaction`.

## JSON columns and row checks

JSON columns are `text()` columns, never `text({ mode: 'json' })`, which parses without a schema
and fails with a bare `SyntaxError`. Write `JSON.stringify(value)`; read the text and parse it with
`parseJsonColumn(schema, text, { column, owner })` from `@storywarden/core/database`, which fails
with `Invalid <column> stored for <owner>: ...`. A text column with a fixed set of values is a
plain `text()` too; its zod row schema narrows it.

## Result order

Translate every `ORDER BY` term, tie-breakers included, in order:
`.orderBy(desc(checkpoints.createdAt), desc(sql`rowid`))`, and keep `.limit(n)`. A query without
`ORDER BY` stays without one. The repository specs, the golden session and the `tools/list`
snapshot pin the order the GM sees.

## Transactions

`TransactionRunner` (`libs/core/src/database/transaction-runner.ts`) is an abstract class with one
method, `run<T>(work: SyncWork<T>): T`. The work must be synchronous: the transaction commits when
the work returns, so writes after an `await` would land outside it. A callback that returns a
promise does not compile, and one forced through a cast is rolled back and fails with
`Transaction work must be synchronous`. A nested run becomes a savepoint, and a failure rolls back
only the innermost level.

`runInTransaction(db, work, behavior?)` (`libs/core/src/database/database.ts`) does the work for
both, because node:sqlite has no transaction helper: `BEGIN IMMEDIATE` (`BEGIN DEFERRED` with
`'deferred'`), then `COMMIT`, or `ROLLBACK` when the work or the commit throws; inside an open
transaction (`isTransaction`) a `SAVEPOINT`, then `RELEASE`, or `ROLLBACK TO` and `RELEASE`. It
undoes nothing when SQLite already ended the transaction itself. Its `work` is a `SyncWork` too,
and work that returns any thenable is rolled back and fails, a Drizzle query without `.run()`,
`.all()` or `.get()` included: awaited later, it would run outside the transaction.

Every transaction `runInTransaction` begins is `IMMEDIATE` unless the caller asks for
`'deferred'`: the runner's, and a repository's own outside a command. The TUI and the MCP server
can write the same file, and a transaction reads before it writes. A deferred transaction whose
read came before the other process committed fails at its first write with `database is locked`
at once: SQLite does not wait the busy timeout for an outdated snapshot (`SQLITE_BUSY_SNAPSHOT`).
An immediate one waits up to the busy timeout for the write lock when it begins, then reads what
the other process committed; `database.concurrency.spec.ts` shows both, for the runner and for a
repository's own transaction. A nested call stays a savepoint. Ask for `'deferred'` only for work
that merely reads and must not wait for a writer, as the migration runner's plan does.

- A class that runs no SQL (a handler, `CombatChanges`, `CollectionChanges`) injects
  `TransactionRunner` and calls `this.transactions.run(() => ...)`.
- A repository that needs a transaction of its own calls `runInTransaction(this.db, () => ...)`.
  `this.db` may be the connection or the Drizzle client: they share the one connection, so every
  statement joins the open transaction. Examples: `DrizzleTurnRepository` checks a turn and writes
  it in one transaction, `DrizzleCampaignRepository` inserts a campaign and seeds its first policy
  version (the seed's sync nests as a savepoint), `DrizzleRulesRepository` indexes a pack,
  `DrizzleProgressionRepository.appendBatch` appends a batch.
- Never Drizzle's `db.transaction`, whose statements must go through the `tx` handle it passes, and
  never `BEGIN` or `SAVEPOINT` by hand.
- No `@nestjs-cls/transactional`: it assumes asynchronous work and breaks on the synchronous
  driver. While a synchronous transaction runs, no other JavaScript runs, so nothing needs an
  async-local context to find it.
- Where a command puts its transaction boundary is in `cqrs.md` ("Transactions").

## Migrations

The migrations are in drizzle-kit's folder format in `libs/core/src/database/migrations/`: one
folder per migration, `<timestamp>_<name>/`, with `migration.sql` (statements separated by
`--> statement-breakpoint`) and `snapshot.json`, which drizzle-kit writes and reads back. Never edit
a snapshot by hand; Prettier skips them and `.gitattributes` collapses them in reviews. The first
migration is `20261128124509_baseline`. The app builds copy each `migration.sql` to
`dist/migrations/<migration>/` (`tools/build/app-bundle.ts`).

To change the schema:

1. Change the schema file.
2. Run `npx drizzle-kit generate --name <change>` from the workspace root (`drizzle.config.ts`).
3. Review the generated SQL. A rebuild of `encounter_states` or `combatant_slot_states`
   (`__new_<table>`) drops `DEFERRABLE`, and FTS5 tables are not in the schema, so write those
   migrations by hand (`npx drizzle-kit generate --custom --name <change>`). SQLite cannot add a
   `NOT NULL` column that references another table, and drizzle-kit still writes an `ALTER TABLE
ADD`; rewrite it as a rebuild. Data steps (a backfill, dropping rows the new constraint refuses)
   go into the generated file, as in `scope_checkpoints_to_their_campaign` and
   `scope_encounter_entities_to_their_session`.
4. A migration that moves rows (a rebuilt table, a new constraint) gets a test in
   `libs/core/src/database/migrations.spec.ts`: `migrateUpTo(db, migration)` builds the database
   it finds, the test writes rows, `runMigration(db, migration)` runs it and no later one, and the
   test checks the rows it kept.
5. Run `npx nx test @storywarden/core -- src/database`; the schema spec fails until the newest
   snapshot matches the schema.
6. If `main` gains a migration while your branch is open, merge `main`, delete your migration
   folder and run `drizzle-kit generate` again. Each snapshot names the snapshot it follows, so two
   migrations generated from the same parent cannot both stand. Then put your hand-written steps
   back into the new file and run its test again.

`runMigrations(db, folder?)` applies them, not Drizzle's `migrate()`: SQLite ignores
`PRAGMA foreign_keys = OFF` inside a transaction, so a migration that rebuilds a table would cascade
deletes into its children. The runner plans without writing (an up-to-date database takes no write
lock), then runs every pending migration in one immediate transaction, all or none, with foreign
keys off around it and `PRAGMA foreign_key_check` before the commit. The history is in
`__drizzle_migrations`.

It also adopts a database the runner before Drizzle created: a `schema_migrations` history of
exactly the baseline is recorded as the applied baseline without running it, and
`schema_migrations` is dropped, no data touched; an empty legacy history gets the baseline run. It
refuses a legacy history from before the baseline, and a history that names a migration this
version lacks (a newer version of the app migrated that database). The adoption is one-way: a build
from before it cannot open an adopted database.

## Specs

- `libs/core/src/database/schema/schema.spec.ts`: the schema's DDL against the database the
  migrations build, table by table (columns, keys, indexes, checks), and the newest snapshot
  against the schema.
- `libs/core/src/database/migrations.spec.ts`: each migration after the baseline alone, on a
  database the migrations before it built with rows in it.
- A spec that checks a migrated database's history compares it with `migrationNames()`
  (`@storywarden/core/testing`), the name of every migration folder, so a new migration changes
  none of them.
- `libs/core/src/database/migration-runner.spec.ts`: a new database, adoption, a second start that
  writes nothing, a newer history, a rebuild that keeps child rows, and a migration that leaves an
  orphan row rolled back; it shows how to test a migration on a copy of the folder.
- `drizzle-queries.spec.ts`, `database.transaction.spec.ts`, `drizzle-transaction-runner.spec.ts`
  and `database.concurrency.spec.ts` next to them, and
  `libs/campaigns/src/infrastructure/persistence/migrations-and-schema.spec.ts`.
- `apps/mcp-server-e2e/src/legacy-database.spec.ts`: the MCP server adopts a database
  `migrateTheLegacyWay` built, and its client plays the campaign's next session on it.
- Repository specs pin results, order with tie-breakers, the driver's constraint errors and codes,
  JSON column errors, and writes inside the caller's transaction. Libraries that may not import
  campaigns or combat write the campaign, session and encounter rows their foreign keys need with
  `seedCampaign`, `seedSession` and `seedEncounter` (`@storywarden/core/testing`).
- `openTracedDatabase()` records every statement, `BEGIN`, `SAVEPOINT` and `ROLLBACK` included, for
  a spec that pins where transactions begin and end
  (`libs/campaigns/src/infrastructure/persistence/campaigns-and-policy.transactions.spec.ts` for
  the repositories, `libs/campaigns/src/application/commands/campaign-commands.transactions.spec.ts`
  for the commands, which hands the traced connection to `openCampaigns`). It listens on
  node:sqlite's `sqlite.db.query` diagnostics channel, which Node 24.22 added, and also sees the
  statements SQLite runs on an FTS5 table's shadow tables.
- `change-impact.md` lists what to run after a change here.

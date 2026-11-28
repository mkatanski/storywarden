import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit's view of the game database: the Drizzle schema in core, and the migrations folder
 * that `runMigrations` applies. `npx drizzle-kit generate --name <change>` writes the next
 * migration from a schema change; review every one before it lands. A migration that rebuilds a
 * table with a `DEFERRABLE` foreign key, or touches an FTS5 table, is written by hand.
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './libs/core/src/database/schema/*.schema.ts',
  out: './libs/core/src/database/migrations'
});

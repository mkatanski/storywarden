import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit's view of the game database: the Drizzle schema in core, and the migrations folder
 * that `runMigrations` applies. `npx drizzle-kit generate --name <change>` writes the next
 * migration from a schema change; review every one before it lands (section "Repositories on
 * Drizzle" in docs/architecture/nest-nx-target.md).
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './libs/core/src/database/schema/*.schema.ts',
  out: './libs/core/src/database/migrations'
});

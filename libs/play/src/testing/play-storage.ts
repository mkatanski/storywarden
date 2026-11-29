import path from 'node:path';
import { DatabaseOptions } from '@storywarden/core/database';
import {
  SqliteGameDatabase,
  transactionRunnerOn,
  drizzleDatabaseOn
} from '@storywarden/core/testing';
import {
  DrizzleEventLogRepository,
  DrizzleExplanationRepository,
  DrizzleTurnRepository
} from '@storywarden/audit/testing';
import { DrizzleRulesRepository } from '@storywarden/rules/testing';
import { createCharacterProviders } from '@storywarden/characters/testing';
import { createCampaignProviders } from '@storywarden/campaigns/testing';
import { CombatantRemover, CombatSessionEncounters } from '@storywarden/combat';
import {
  DrizzleCombatSessionRepository,
  DrizzleCombatStateRepository,
  DrizzleProgressionRepository
} from '@storywarden/combat/testing';
import {
  BuiltInAdvancementProviders,
  RegistryCharacterRulesLookups,
  RegistryCharactersSystemSource
} from '@storywarden/game-systems';
import { createGameSystemRegistry } from '@storywarden/game-systems/testing';
import { createNarrativeProviders } from '@storywarden/narrative/testing';

/**
 * The providers of `PlayModule`'s context libraries on a connection of their own to the database at
 * `dataFile`, opened and migrated without an application context, for specs that seed rows or
 * check what the code under test wrote. It builds the providers the context would bind, on that
 * connection and the repository's `systems/`. The spec closes it with `storage.db.close()`.
 */
export function openPlayStorage(dataFile: string) {
  const database = SqliteGameDatabase.open(dataFile);
  const databaseOptions = new DatabaseOptions(dataFile);
  const drizzle = drizzleDatabaseOn(database.connection);
  const transaction = transactionRunnerOn(database.connection);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const rules = new DrizzleRulesRepository(drizzle);
  const systems = createGameSystemRegistry();
  const advancementProviders = new BuiltInAdvancementProviders();
  const rulesLookups = new RegistryCharacterRulesLookups(systems, advancementProviders);
  const explanations = new DrizzleExplanationRepository(drizzle);
  const combatState = new DrizzleCombatStateRepository(drizzle);
  const combatSessions = new DrizzleCombatSessionRepository(
    new DrizzleProgressionRepository(drizzle),
    combatState,
    transaction
  );
  const characters = createCharacterProviders({
    database: drizzle,
    databaseOptions,
    transaction,
    eventLog,
    rules,
    systems: new RegistryCharactersSystemSource(systems),
    advancementProviders,
    rulesLookups,
    combatantRemoval: new CombatantRemover(combatSessions),
    sessionEncounters: new CombatSessionEncounters(combatState)
  });
  const campaign = createCampaignProviders({ drizzle, databaseOptions });

  return {
    db: database.connection,
    dataFile,
    dataDir: path.dirname(dataFile),
    transaction,
    eventLog,
    turns: new DrizzleTurnRepository(drizzle),
    explanations,
    rules,
    systems,
    rulesLookups,
    characters,
    campaign,
    narrative: createNarrativeProviders({ drizzle })
  };
}

/** What `openPlayStorage` builds. */
export type PlayStorage = ReturnType<typeof openPlayStorage>;

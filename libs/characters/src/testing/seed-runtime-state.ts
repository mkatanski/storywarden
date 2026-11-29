import type { PackScopedRef } from '@storywarden/shared/domain';
import { createDatabase, DatabaseOptions, runMigrations } from '@storywarden/core/database';
import {
  seedCampaign,
  seedSession,
  transactionRunnerOn,
  drizzleDatabaseOn
} from '@storywarden/core/testing';
import { DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { DrizzleRulesRepository } from '@storywarden/rules/testing';
import { CombatantRemoval } from '../application/ports/combatant-removal.port';
import { createCharacterProviders } from './character-providers';
import { charactersCampaign, charactersSession } from './characters-contexts';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from './characters-systems';
import { SeededSessionEncounters } from './seeded-session-encounters';

/**
 * The advancement provider the seeded module names. Its derived state is seeded, never compiled:
 * the seed stores each character's granted powers as the access refs of a stored document.
 */
const grantingProviders = new StaticAdvancementProviders({
  granted_powers: {
    id: 'granted_powers',
    version: '1',
    compile() {
      throw new Error('The runtime state seed stores derived state; nothing compiles it');
    }
  }
});

/** Combat implements the port; no seeded subject is in an encounter. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

/**
 * `example-fantasy@0.2.0` with the `stamina` resource, the `breather` recovery and five effects,
 * three of which share the `stance` slot.
 */
const seededSystem = charactersSystem({
  advancementDerivedActorState: {
    provider: 'granted_powers',
    configPath: 'capabilities/advancement-derived-state.yaml',
    config: { canonicalAdvancementPath: '/mechanics/advancement' }
  },
  resources: {
    resources: [
      {
        id: 'stamina',
        visibility: 'public',
        initialValue: { kind: 'fixed', value: 2 },
        maxValue: { kind: 'fixed', value: 6 }
      }
    ],
    recoveries: [
      {
        id: 'breather',
        requirements: {
          minimumElapsed: { unit: 'minute', amount: 10 },
          interruptionsInvalidate: true
        },
        resourceChanges: [{ resourceId: 'stamina', mode: 'restore_by_amount', amount: 2 }],
        effectChanges: [{ effectId: 'lingering_silence', mode: 'remove_active' }]
      }
    ]
  },
  effects: {
    effects: [
      {
        id: 'brief_haste',
        visibility: 'public',
        exclusiveBehavior: 'reject',
        duration: { kind: 'elapsed_time', unit: 'minute', amount: 2 }
      },
      {
        id: 'shadow_clock',
        visibility: 'gm_hidden',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: { kind: 'step_count', counter: 'round', amount: 2 }
      },
      {
        id: 'silver_guard',
        visibility: 'public',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: { kind: 'step_count', counter: 'round', amount: 2 }
      },
      {
        id: 'veil_guard',
        visibility: 'gm_hidden',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: { kind: 'step_count', counter: 'round', amount: 2 }
      },
      {
        id: 'lingering_silence',
        visibility: 'gm_hidden',
        exclusiveBehavior: 'reject',
        duration: { kind: 'indefinite' }
      }
    ]
  }
});

/**
 * Character runtime state over a real in-memory database: one campaign with character `pc_1`, a
 * second campaign with `pc_2`, a `stamina` resource, and effects `fx_public`, `fx_hidden`,
 * `fx_recovery` (all on `pc_1`) and `fx_other_campaign` (on `pc_2`). Each character's stored
 * derived state grants `options.grantedPowerRefs`. It returns every provider of `CharactersModule`
 * (`createCharacterProviders`), also together as `providers`, with the effect and resource
 * repositories also as `effectRepo` and `resourceRepo`, the system source and the rules lookups, the first campaign and a
 * session of it without a turn, and the real event log the tools, the command handlers and the
 * reconciliation recorder append to; `openCharacters(seed)` builds the handlers over it.
 */
export function seedRuntimeState(options: { grantedPowerRefs?: PackScopedRef[] } = {}) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const transaction = transactionRunnerOn(db);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const systems = new StaticCharactersSystemSource(seededSystem);
  const rulesLookups = new StaticCharacterRulesLookups();
  const providers = createCharacterProviders({
    database: drizzle,
    // Sheet files sit next to the database file; no spec over this seed reads or writes one.
    databaseOptions: new DatabaseOptions(':memory:'),
    transaction,
    eventLog,
    rules: new DrizzleRulesRepository(drizzle),
    systems,
    advancementProviders: grantingProviders,
    rulesLookups,
    combatantRemoval: new NoCombatants(),
    sessionEncounters: new SeededSessionEncounters(drizzle)
  });
  const {
    characters,
    characterDerivedState,
    runtimeSubjectResources: resourceRepo,
    runtimeSubjectEffects: effectRepo
  } = providers;
  const campaignId = seedCampaign(db, {
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Ashfall',
    playMode: 'solo'
  });
  const otherCampaignId = seedCampaign(db, {
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Blackglass',
    playMode: 'solo'
  });
  const sessionId = seedSession(db, { id: 'session_1', campaignId, title: 'Runtime Session' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: { identity: { name: 'Nim' } },
    derivedCache: {}
  });
  characters.upsert({
    id: 'pc_2',
    campaignId: otherCampaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: { identity: { name: 'Vey' } },
    derivedCache: {}
  });

  resourceRepo.upsert({
    subject: { kind: 'character', id: 'pc_1' },
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });

  effectRepo.create({
    id: 'fx_public',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'brief_haste',
    status: 'active',
    visibility: 'public',
    durationJson: JSON.stringify({ kind: 'elapsed_time', unit: 'minute', remaining: 2 }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:00:00.000Z'
  });
  effectRepo.create({
    id: 'fx_hidden',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'shadow_clock',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:01:00.000Z'
  });
  effectRepo.create({
    id: 'fx_recovery',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:02:00.000Z'
  });
  effectRepo.create({
    id: 'fx_other_campaign',
    subject: { kind: 'character', id: 'pc_2' },
    effectId: 'shadow_clock',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:03:00.000Z'
  });

  for (const characterId of ['pc_1', 'pc_2']) {
    characterDerivedState.upsert({
      characterId,
      advancementState: { tracks: [] },
      document: {
        providerId: 'granted_powers',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-19T09:00:00.000Z',
        outputs: (options.grantedPowerRefs ?? []).map((ref) => ({
          kind: 'access_ref' as const,
          id: 'granted_power',
          ref
        }))
      }
    });
  }

  const campaign = charactersCampaign(campaignId);
  const session = charactersSession(campaign, sessionId);

  return {
    ...providers,
    providers,
    systems,
    rulesLookups,
    db,
    campaignId,
    otherCampaignId,
    sessionId,
    campaign,
    session,
    transaction,
    eventLog,
    effectRepo,
    resourceRepo
  };
}

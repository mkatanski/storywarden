import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { afterAll, describe, it } from 'vitest';
import { z } from 'zod';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import { CharacterDerivedStateRepository, CharacterRepository } from '@storywarden/characters';
import { storedDiceRoll } from '@storywarden/checks/testing';
import { GameDatabase } from '@storywarden/core/database';
import type { TurnMetadata } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import {
  createCapabilityEnabledSystem,
  createSpellGrantRulesLookups
} from '../../testing/capability-enabled-system';
import { createPlayApplication } from '../../testing/play-application';
import { SessionStartup } from '../live-session/session-startup';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { ToolRegistries } from './tool-registries';

/**
 * Every event a tool appends during a GM turn carries that turn. One GM turn calls every tool of
 * the registry, in an order where each call succeeds, on a module with every capability the tools
 * need; then every event the turn appended must name the turn. A tool the scenario does not call
 * fails the spec, so a new tool joins the scenario, and its events join the check.
 *
 * A read-only tool changes nothing, so it may run outside any turn, where an external GM's call
 * of it opens no implicit turn. The second scenario calls every read-only tool with no turn in
 * progress and checks that no row changed but the rules lookup's entry in the event log, which
 * carries no turn. A tool marked read-only joins that scenario too, so a tool that writes and says
 * it does not fails it.
 */

const SESSION_ID = 'session-1';
/** Reloaded by the sheet tools, which recompile its derived cache and set up its stamina. */
const SCOUT = 'pc_scout';
/** The actor of the checks, the owner of the items and spells, and a combatant. */
const CLERIC = 'pc_cleric';
/** The opponent of the attack and the contest, and a combatant. */
const BANDIT = 'npc_bandit';

const openApps: INestApplicationContext[] = [];
const tempDirs: string[] = [];

afterAll(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const withId = z.looseObject({ id: z.string() });
const tableNames = z.array(z.object({ name: z.string() }));
const savedCheckpoint = z.object({ checkpointId: z.string() });
const appliedEffect = z.looseObject({ effectStateId: z.string() });

function moduleSheet(name: string, archetype: string) {
  return {
    identity: { name, archetype },
    narrative: { origin: 'Temple watch' },
    mechanics: { core: { focus: 'awareness' }, advancement: { tracks: [] } }
  };
}

/**
 * Every row of every table but the event log, by table, to compare before and after the calls.
 * SQLite's own tables are left out, because the event log's appends move its id sequence.
 */
function rowsOutsideEventLog(app: INestApplicationContext) {
  const { connection } = app.get(GameDatabase);
  const tables = tableNames.parse(
    connection
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite%' AND name <> 'event_log'
         ORDER BY name`
      )
      .all()
  );

  return Object.fromEntries(
    tables.map(({ name }) => [name, connection.prepare(`SELECT * FROM "${name}"`).all()])
  );
}

/**
 * A session of a campaign on the capability-enabled module, with the scout, the cleric, who may
 * prepare `bless`, and the bandit. `registryIn(turn)` serves every tool to the session, with
 * `turn` in progress or none.
 */
async function openScenario() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-tool-turn-events-'));
  tempDirs.push(dir);
  const systemsRoot = path.join(dir, 'systems');
  const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
  const app = await createPlayApplication({
    env: {},
    dataFile: path.join(dir, 'storywarden.sqlite'),
    systemsRoot,
    characterRulesLookups: createSpellGrantRulesLookups('bless')
  });
  openApps.push(app);

  const pin = { systemModuleId: systemId, systemModuleVersion: systemVersion };
  const campaignId = app
    .get<CampaignRepository>(CampaignRepository)
    .create({ name: 'Every tool', playMode: 'solo', ...pin });
  app
    .get<SessionRepository>(SessionRepository)
    .ensure({ id: SESSION_ID, campaignId, title: 'Session' });
  const campaign = campaignContextOf({ id: campaignId, ...pin });
  // Indexes the pinned pack, whose compendium holds the wolf blueprint, before any character
  // exists, so the startup reconciliation leaves the seeded derived caches alone.
  await app.get(SessionStartup).run(sessionContextOf(campaign, SESSION_ID, () => undefined));

  const characters = app.get<CharacterRepository>(CharacterRepository);
  const character = { campaignId, ...pin, sheetVersion: 1 };
  characters.upsert({
    ...character,
    id: SCOUT,
    kind: 'player',
    moduleSheet: moduleSheet('Nim', 'Scout'),
    derivedCache: {}
  });
  // The checks read these derived-cache values; the attack reads the opponent's armor class from
  // its module sheet.
  characters.upsert({
    ...character,
    id: CLERIC,
    kind: 'player',
    moduleSheet: moduleSheet('Seren', 'Cleric'),
    derivedCache: {
      checks: { stealth: { total: 5 }, athletics: { total: 3 } },
      saves: { dex: { total: 2 } },
      attacks: { longsword: { hit_bonus: 4 } }
    }
  });
  characters.upsert({
    ...character,
    id: BANDIT,
    kind: 'npc',
    moduleSheet: { ...moduleSheet('Bandit', 'Thief'), defense: { armor_class: 12 } },
    derivedCache: { checks: { acrobatics: { total: 2, passive: 12 } } }
  });
  app.get<CharacterDerivedStateRepository>(CharacterDerivedStateRepository).upsert({
    characterId: CLERIC,
    advancementState: { tracks: [] },
    document: {
      providerId: 'srd5e_v1',
      providerVersion: '1',
      sourceSheetVersion: 1,
      compiledAt: '2026-04-22T12:00:00.000Z',
      outputs: [{ kind: 'access_ref', id: 'prepared_spell', ref: { kind: 'spell', id: 'bless' } }]
    }
  });

  const registry = app.get(ToolRegistries).create({ turnContextAvailable: true });

  return {
    app,
    tools: registry.tools,
    registryIn: (turn: TurnMetadata | undefined) =>
      registry.bind(sessionContextOf(campaign, SESSION_ID, () => turn))
  };
}

describe('the tools in a GM turn', () => {
  it('log every event in the turn they were called in', async () => {
    const { app, tools, registryIn } = await openScenario();
    const turn = app
      .get<TurnRepository>(TurnRepository)
      .start({ sessionId: SESSION_ID, policyVersionId: 1 });
    const registry = registryIn({ turnId: turn.id, policyVersionId: turn.policyVersionId });
    const eventLog = app.get<EventLogRepository>(EventLogRepository);
    const latestEventId = () => eventLog.listRecent(SESSION_ID, 1).at(0)?.eventId ?? 0;
    const lastEventBeforeTurn = latestEventId();
    const called = new Set<string>();
    const call = (name: string, input: Record<string, unknown>) => {
      called.add(name);
      return registry.execute(name, input);
    };
    const cleric = { kind: 'character', id: CLERIC };
    const bandit = { kind: 'character', id: BANDIT };

    // Dice, rules, compendium, characters, scene and checkpoints.
    const roll = await call('roll_dice', { notation: '1d20' });
    await call('lookup_rules', { query: 'initiative' });
    await call('get_compendium_entry', { kind: 'creature', idOrName: 'wolf' });
    await call('search_compendium', { kind: 'creature', query: 'wolf' });
    await call('get_related_compendium', { ref: { kind: 'class', id: 'fighter' } });
    await call('build_play_rules_bundle', {
      recipeId: 'starter_class_reference',
      focusRefs: [{ kind: 'class', id: 'fighter' }]
    });
    await call('list_characters', {});
    await call('export_character_yaml', { characterId: SCOUT });
    await call('reload_character_yaml', { characterId: SCOUT });
    await call('get_scene_state', {});
    await call('update_scene_state', { title: 'The Iron Gate' });
    const { checkpointId } = savedCheckpoint.parse(
      await call('save_checkpoint', { label: 'gate' })
    );
    await call('load_checkpoint', { checkpointId });

    // Owned items and powers.
    await call('list_owned_items', { owner: cleric });
    const mace = withId.parse(
      await call('grant_owned_item', {
        owner: cleric,
        itemRef: { kind: 'item', id: 'mace' },
        quantity: 1
      })
    );
    await call('set_owned_item_location', {
      itemInstanceId: mace.id,
      location: 'assigned',
      assignmentKey: 'main_hand'
    });
    const bless = { owner: cleric, powerRef: { kind: 'spell', id: 'bless' } };
    await call('list_power_state', { owner: cleric });
    await call('prepare_power', bless);
    await call('unprepare_power', bless);

    // Resources, effects and recovery.
    const scout = { kind: 'character', id: SCOUT };
    await call('get_runtime_state', { subject: scout });
    const stamina = { subject: scout, resourceId: 'stamina' };
    await call('spend_resource', { ...stamina, amount: 2, reasonCode: 'sprint' });
    await call('restore_resource', { ...stamina, amount: 1, reasonCode: 'catch_breath' });
    await call('set_resource_value', { ...stamina, value: 3, reasonCode: 'gm_adjustment' });
    const focus = { subject: scout, effectId: 'watchful_focus', reasonCode: 'focus' };
    const dropped = appliedEffect.parse(await call('apply_effect', focus));
    await call('remove_effect', { effectStateId: dropped.effectStateId, reasonCode: 'dropped' });
    const expiring = appliedEffect.parse(await call('apply_effect', focus));
    await call('evaluate_effect_expiry', {
      subject: scout,
      context: { kind: 'step_advanced', counter: 'round', amount: 1 }
    });
    await call('expire_effects', {
      effectStateIds: [expiring.effectStateId],
      durationUpdates: [],
      reasonCode: 'duration_elapsed'
    });
    await call('apply_recovery', {
      subject: scout,
      recoveryId: 'breather',
      context: { elapsed: { unit: 'minute', amount: 10 }, interrupted: false },
      reasonCode: 'short_rest'
    });

    // Narrative state, with a relationship superseded by a new one, and an influence recorded at
    // once and one left pending for the response.
    const seer = { kind: 'npc', id: 'seer' };
    await call('register_narrative_ref', { refKind: 'npc', refId: 'seer', displayName: 'Seer' });
    await call('register_narrative_ref', {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'Oracle'
    });
    const relationship = withId.parse(
      await call('upsert_relationship_state', {
        kind: 'trust',
        source: seer,
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );
    const consequence = withId.parse(
      await call('record_narrative_consequence', {
        kind: 'favor_owed',
        subject: cleric,
        target: seer,
        scope: 'campaign',
        summary: 'Seren owes the seer a favor.',
        detail: { debt: 'a safe passage' }
      })
    );
    const thread = withId.parse(
      await call('advance_narrative_thread', {
        kind: 'unresolved_debt',
        title: 'Repay the seer',
        subject: cleric,
        target: seer,
        summary: 'Seren has yet to repay the seer.'
      })
    );
    await call('promote_narrative_state', {
      stateType: 'relationship',
      stateId: relationship.id,
      promotion: 'gm_context'
    });
    await call('record_narrative_influence', {
      stateIds: [relationship.id],
      outcomeEventId: latestEventId(),
      summary: 'The seer vouches for the party.'
    });
    await call('record_narrative_influence', {
      stateIds: [thread.id],
      summary: 'The debt steers the party toward the seer.'
    });
    await call('upsert_relationship_state', {
      kind: 'trust',
      source: seer,
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle again, warily.',
      supersedes: { reasonCode: 'betrayal' }
    });
    await call('resolve_narrative_state', {
      stateType: 'consequence',
      stateId: consequence.id,
      terminalStatus: 'resolved',
      reasonCode: 'investigated'
    });
    await call('list_narrative_state', {});

    // Checks, saves, attacks and contests.
    await call('resolve_check', {
      profileId: 'stealth',
      actorSubject: cleric,
      actor: { source: 'hidden_roll' },
      target: { kind: 'dc', value: 12, visibility: 'hidden' }
    });
    await call('resolve_save', {
      profileId: 'dex_save',
      actorSubject: cleric,
      actor: { source: 'rolled' },
      target: { kind: 'dc', value: 13, visibility: 'public' }
    });
    await call('resolve_attack', {
      profileId: 'longsword_attack',
      actorSubject: cleric,
      opponentSubject: bandit,
      actor: { source: 'rolled' }
    });
    await call('resolve_contest', {
      profileId: 'grapple_contest',
      actorSubject: cleric,
      opponentSubject: bandit,
      actor: { source: 'rolled' },
      opponent: { source: 'rolled' }
    });

    // Combat and encounter entities.
    await call('get_cadence_state', {});
    const encounterId = 'enc_1';
    const combatant = (
      subject: { kind: string; id: string },
      displayName: string,
      side: string
    ) => ({
      combatantId: subject.id,
      displayName,
      subject,
      sideKey: side
    });
    await call('start_combat', {
      encounterId,
      counterKey: 'round',
      combatants: [combatant(cleric, 'Seren', 'party')],
      initiativeOrder: [{ combatantId: CLERIC, rank: 1, score: 14 }],
      activeCombatantId: CLERIC
    });
    await call('add_combatant', { encounterId, ...combatant(bandit, 'Bandit', 'foes') });
    await call('set_initiative_order', {
      encounterId,
      order: [
        { combatantId: CLERIC, rank: 1, score: 14 },
        { combatantId: BANDIT, rank: 2, score: 9 }
      ]
    });
    await call('start_combat_turn', { encounterId, combatantId: CLERIC, turnNumber: 1 });
    await call('consume_action_slot', { encounterId, combatantId: CLERIC, slotKey: 'main' });
    await call('end_combat_turn', { encounterId, combatantId: CLERIC, turnNumber: 1 });
    await call('advance_round', { encounterId, counterKey: 'round', amount: 1 });
    const wolf = withId.parse(
      await call('instantiate_encounter_entity', {
        encounterId,
        blueprintRef: { kind: 'creature', id: 'wolf' },
        sideKey: 'foes'
      })
    );
    await call('spend_resource', {
      subject: { kind: 'encounter_entity', id: wolf.id },
      resourceId: 'stamina',
      amount: 1,
      reasonCode: 'bitten'
    });
    await call('remove_encounter_entity', { entityId: wolf.id, reasonCode: 'fled' });
    await call('remove_combatant', { encounterId, combatantId: BANDIT });
    await call('end_combat', { encounterId });

    // Time, travel and rest.
    await call('advance_time', { unit: 'minute', amount: 10 });
    await call('set_travel_pace', { travelStateId: 'travel_1', paceId: 'steady' });
    const breather = { restKindId: 'breather', subjects: [{ kind: 'character', id: SCOUT }] };
    await call('start_rest', { restStateId: 'rest_1', ...breather });
    await call('complete_rest', {
      restStateId: 'rest_1',
      elapsed: { unit: 'minute', amount: 10 },
      interrupted: false
    });
    await call('start_rest', { restStateId: 'rest_2', ...breather });
    await call('interrupt_rest', { restStateId: 'rest_2' });

    expect([...called].sort()).toEqual(tools.map((tool) => tool.name).sort());

    const eventsInTurn = eventLog
      .listRecent(SESSION_ID, 1000)
      .filter((event) => event.eventId > lastEventBeforeTurn);

    // The kinds show that the scenario reached every tool that logs; of the read-only ones, only
    // the rules lookup logs.
    expect([...new Set(eventsInTurn.map((event) => event.kind))].sort()).toEqual([
      'character_state_reconciled',
      'checkpoint_saved',
      'dice_rolled',
      'effect_state_changed',
      'effects_expired',
      'encounter_entity_instantiated',
      'encounter_entity_removed',
      'encounter_entity_resources_initialized',
      'narrative_consequence_recorded',
      'narrative_influence_recorded',
      'narrative_ref_registered',
      'narrative_state_promoted',
      'narrative_state_resolved',
      'narrative_thread_changed',
      'owned_item_granted',
      'owned_item_location_changed',
      'power_prepared',
      'power_unprepared',
      'progression_committed',
      'recovery_applied',
      'relationship_state_changed',
      'resolution_resolved',
      'resource_state_changed',
      'rules_lookup',
      'scene_updated'
    ]);
    expect(
      eventsInTurn
        .filter((event) => event.turnId !== turn.id || event.policyVersionId !== 1)
        .map((event) => `${event.kind} (event ${String(event.eventId)})`)
    ).toEqual([]);
    // A free roll is logged as the GM got it, with the seed the engine drew, and with the version
    // of the algorithm that rolled it.
    expect(
      eventsInTurn.filter((event) => event.kind === 'dice_rolled').map((event) => event.payload)
    ).toEqual([storedDiceRoll(roll)]);
    expect(roll).toMatchObject({ notation: '1d20', seed: expect.any(Number) });
  });
});

describe('the read-only tools outside a turn', () => {
  it('change no row but the event log, where only the rules lookup logs, with no turn', async () => {
    const { app, tools, registryIn } = await openScenario();
    const registry = registryIn(undefined);
    const eventLog = app.get<EventLogRepository>(EventLogRepository);
    // A checkpoint for `load_checkpoint` to find, saved before the rows are compared.
    const { checkpointId } = savedCheckpoint.parse(
      await registry.execute('save_checkpoint', { label: 'gate' })
    );
    const lastEventBefore = eventLog.listRecent(SESSION_ID, 1).at(0)?.eventId ?? 0;
    const rowsBefore = rowsOutsideEventLog(app);
    const called = new Set<string>();
    const call = (name: string, input: Record<string, unknown>) => {
      called.add(name);
      return registry.execute(name, input);
    };
    const cleric = { kind: 'character', id: CLERIC };

    await call('lookup_rules', { query: 'initiative' });
    await call('get_compendium_entry', { kind: 'creature', idOrName: 'wolf' });
    await call('search_compendium', { kind: 'creature', query: 'wolf' });
    await call('get_related_compendium', { ref: { kind: 'class', id: 'fighter' } });
    await call('build_play_rules_bundle', {
      recipeId: 'starter_class_reference',
      focusRefs: [{ kind: 'class', id: 'fighter' }]
    });
    await call('list_characters', {});
    await call('get_scene_state', {});
    await call('load_checkpoint', { checkpointId });
    await call('list_owned_items', { owner: cleric });
    await call('list_power_state', { owner: cleric });
    await call('get_runtime_state', { subject: { kind: 'character', id: SCOUT } });
    await call('evaluate_effect_expiry', {
      subject: { kind: 'character', id: SCOUT },
      context: { kind: 'step_advanced', counter: 'round', amount: 1 }
    });
    await call('list_narrative_state', {});
    await call('get_cadence_state', {});

    expect([...called].sort()).toEqual(
      tools
        .filter((tool) => tool.readOnly)
        .map((tool) => tool.name)
        .sort()
    );
    expect(rowsOutsideEventLog(app)).toEqual(rowsBefore);
    expect(
      eventLog
        .listRecent(SESSION_ID, 1000)
        .filter((event) => event.eventId > lastEventBefore)
        .map(({ kind, turnId }) => ({ kind, turnId }))
    ).toEqual([{ kind: 'rules_lookup', turnId: null }]);
  });
});

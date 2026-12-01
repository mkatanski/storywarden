import path from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { storedDiceRoll, storedResolution } from '@storywarden/checks/testing';
import { defined, expect } from '@storywarden/shared/testing';
import {
  createScriptedAgentRuntime,
  openStorywarden,
  testAppPaths
} from '@storywarden/play/testing';
import {
  callTool,
  connectMcpClient,
  createTempDir,
  FIGHTER_TEMPLATE_ID,
  readOwnerAudit,
  readSessionRecords,
  releaseStdioResources,
  stdioServerLaunch
} from './support/mcp-stdio';

/**
 * A whole session played from MCP clients on the built server, with a turn in the TUI between two
 * chats, on one data directory. Only the models are scripted. The first chat's model creates a
 * campaign, imports a character, opens the session, narrates its opening and plays two turns, with
 * a hidden check and a fight with a free damage roll, which it spends from the skeleton's hit points
 * when the attack hits and reads back. The player then plays one turn in the TUI,
 * whose GM advances the fight's round in its briefing, whose `/audit` lists every roll so far, the
 * public attack too, and whose `/explain-turn` explains the turn the MCP client played the check
 * in. A second chat, on a new server process, resumes the session from the story its stored turns
 * tell, plays a third turn and wraps the session up. Every event a tool that writes appended
 * carries its turn. The server draws every roll's seed, so no assertion fixes what the dice show:
 * the assertions follow the attack's result and the damage it rolled.
 */

afterEach(releaseStdioResources);

const OPENING =
  'Knee-deep water fills the collapsed temple. Ahead, a cracked door leans in its frame.';
const LISTEN = 'You slip on the stones, but through the crack you hear something breathing.';
const KICK_HIT = 'The door bursts inward. A skeleton turns, and your blade bites into its ribs.';
const KICK_MISS = 'The door bursts inward. A skeleton turns, and your blade glances off its ribs.';
const TUI_TURN = 'The skeleton rattles back, its jaw clacking at you.';
const STRIKE = 'Your second blow scatters the skeleton across the flooded floor.';
const WRAP_UP = 'The temple falls quiet. You rest by the door, the water stilled around you.';

const createdCampaign = z.object({ campaign: z.object({ id: z.string() }) });
const importedCharacter = z.object({ characterId: z.string() });
const openedSession = z.object({
  session: z.object({ id: z.string(), resumed: z.boolean() }),
  gm: z.object({ protocol: z.string(), instructions: z.string() }),
  story: z.object({ recap: z.string(), recentDialogue: z.array(z.string()) })
});
const begunOpening = z.object({ openingKind: z.string(), brief: z.looseObject({}) });
const begunTurn = z.object({
  turnId: z.string(),
  contextPacket: z.looseObject({ scene: z.looseObject({}) })
});
const withId = z.looseObject({ id: z.string() });
/**
 * A roll as the event log keeps it: with the seed the server drew and the version of the algorithm
 * that rolled it, which together reproduce its dice.
 */
const seededRoll = z.looseObject({ seed: z.number().int(), rollAlgorithm: z.literal(2) });
const resolutionRolls = z.looseObject({ rolls: z.array(seededRoll) });
/** A free roll's result, whose total the GM spends. */
const rolledTotal = z.looseObject({ total: z.number().int() });
/** An attack's result: it hits unless it fails. */
const attackResult = z.looseObject({
  classification: z.enum(['success', 'success_with_cost', 'failure'])
});

/** The event kinds that belong to no turn: the opening's and the wrap-up's entries (design 7.6). */
const LIFECYCLE_ENTRIES = new Set([
  'session_opening_started',
  'session_briefing_generated',
  'session_opening_completed',
  'session_wrap_up_started',
  'session_wrap_up_completed'
]);

/**
 * One turn the client's model plays: begin it, run its mechanics, complete it with the narration,
 * which may depend on what the mechanics showed.
 */
async function playTurn(
  client: Client,
  playerInput: string,
  mechanics: () => Promise<void>,
  narration: string | (() => string)
) {
  const begun = begunTurn.parse(await callTool(client, 'begin_turn', { playerInput }));

  await mechanics();
  await callTool(client, 'complete_turn', {
    narration: typeof narration === 'string' ? narration : narration()
  });

  return begun;
}

/**
 * The first chat: the model sets the campaign up, opens the session and narrates its opening, with
 * the scene set in an implicit turn, then plays a hidden listen check and the start of a fight.
 */
async function playFirstChat(client: Client) {
  const { campaign } = createdCampaign.parse(
    await callTool(client, 'create_campaign', {
      systemId: 'srd5e-basic',
      systemVersion: '1.0.0',
      name: 'Flooded ruins',
      playMode: 'solo'
    })
  );
  const { characterId } = importedCharacter.parse(
    await callTool(client, 'import_character', { templateId: FIGHTER_TEMPLATE_ID })
  );
  const opened = openedSession.parse(await callTool(client, 'open_session', {}));
  const rowan = { kind: 'character', id: characterId };

  expect(opened.session.resumed).toBe(false);
  expect(opened.gm.protocol).toContain('call begin_turn with the message');
  expect(opened.gm.instructions).toContain('Run this 5e SRD Basic table');
  expect(opened.story).toEqual({ recap: '', recentDialogue: [] });

  await expect(callTool(client, 'begin_session_opening', {})).resolves.toMatchObject({
    openingKind: 'new_session',
    brief: { request: 'Open the next session of the campaign and set the immediate situation.' }
  });
  await callTool(client, 'update_scene_state', {
    locationId: 'flooded-ruins',
    title: 'The Flooded Ruins',
    summary: 'Knee-deep water fills a collapsed temple.',
    openThreads: ['the cracked door']
  });
  await callTool(client, 'record_session_opening', { narration: OPENING });

  let hiddenCheck: unknown;
  let attack: unknown;
  let damageRoll: unknown;
  let skeletonHit = false;
  const listen = await playTurn(
    client,
    'I wade to the cracked door and listen.',
    async () => {
      const reply = await client.callTool({
        name: 'resolve_check',
        arguments: {
          profileId: 'ability_check',
          profileArguments: { ability: 'wisdom' },
          actorSubject: rowan,
          actor: { source: 'hidden_roll' },
          target: { kind: 'dc', value: 12, visibility: 'public' }
        }
      });
      // The hidden roll's text is for the model only; the owner's Desktop check (SW-135) shows
      // whether a client keeps it from the player.
      expect(reply.content).toEqual([
        expect.objectContaining({ type: 'text', annotations: { audience: ['assistant'] } })
      ]);
      hiddenCheck = reply.structuredContent;
      await callTool(client, 'spend_resource', {
        subject: rowan,
        resourceId: 'hit_points',
        amount: 2,
        reasonCode: 'slipped_on_wet_stones'
      });
    },
    LISTEN
  );
  // The brief reads back the scene the opening set.
  expect(listen.contextPacket.scene).toMatchObject({ title: 'The Flooded Ruins' });

  const kick = await playTurn(
    client,
    'I kick the door open and attack whatever is inside.',
    async () => {
      await callTool(client, 'start_combat', {
        encounterId: 'flooded-door',
        counterKey: 'round',
        combatants: [
          { combatantId: characterId, displayName: 'Rowan', subject: rowan, sideKey: 'party' }
        ],
        initiativeOrder: [{ combatantId: characterId, rank: 1, score: 14 }],
        activeCombatantId: characterId
      });
      const skeleton = withId.parse(
        await callTool(client, 'instantiate_encounter_entity', {
          encounterId: 'flooded-door',
          blueprintRef: { kind: 'creature', id: 'skeleton' },
          sideKey: 'undead'
        })
      );
      await callTool(client, 'add_combatant', {
        encounterId: 'flooded-door',
        combatantId: skeleton.id,
        displayName: 'Skeleton',
        subject: { kind: 'encounter_entity', id: skeleton.id },
        sideKey: 'undead'
      });
      attack = await callTool(client, 'resolve_attack', {
        profileId: 'weapon_attack',
        profileArguments: { weapon: 'greatsword' },
        actorSubject: rowan,
        actor: { source: 'rolled' },
        targetOverride: { kind: 'armor_class', value: 13, visibility: 'public' }
      });
      // The GM rolls the damage with the attack, and the skeleton takes it only on a hit.
      damageRoll = await callTool(client, 'roll_dice', { notation: '1d8+3' });
      skeletonHit = attackResult.parse(attack).classification !== 'failure';

      // The skeleton starts at its stat block's 13 hit points; a hit takes off what the dice show,
      // at most 11, and the state reads it back.
      const skeletonSubject = { kind: 'encounter_entity', id: skeleton.id };
      const damage = skeletonHit ? rolledTotal.parse(damageRoll).total : 0;

      if (skeletonHit) {
        await callTool(client, 'spend_resource', {
          subject: skeletonSubject,
          resourceId: 'hit_points',
          amount: damage,
          reasonCode: 'greatsword_hit'
        });
      }

      await expect(
        callTool(client, 'get_runtime_state', { subject: skeletonSubject })
      ).resolves.toMatchObject({
        subject: skeletonSubject,
        resources: expect.arrayContaining([
          expect.objectContaining({
            resourceId: 'hit_points',
            currentValue: 13 - damage,
            maxValue: 13
          })
        ]),
        effects: []
      });
    },
    () => (skeletonHit ? KICK_HIT : KICK_MISS)
  );

  return {
    campaignId: campaign.id,
    characterId,
    sessionId: opened.session.id,
    hiddenCheck,
    attack,
    damageRoll,
    skeletonHit,
    listenTurnId: listen.turnId,
    kickTurnId: kick.turnId
  };
}

/**
 * The second chat, on a new server process: the model resumes the open session, briefs the player,
 * plays a third turn that ends the fight and records a narrative influence, looks a rule up
 * outside any turn, and wraps the session up, saving a checkpoint on the way.
 */
async function playSecondChat(client: Client, campaignId: string, characterId: string) {
  await callTool(client, 'choose_campaign', { campaignId });
  const resumed = openedSession.parse(await callTool(client, 'open_session', {}));

  expect(resumed.session.resumed).toBe(true);
  // Storywarden keeps no chat: the new chat's model reads the story from the stored turns.
  expect(resumed.story.recap).toContain(
    `Player: I wade to the cracked door and listen.\nGM: ${LISTEN}`
  );
  expect(resumed.story.recentDialogue).toEqual(
    expect.arrayContaining(['Player: I hold my ground.', `GM: ${TUI_TURN}`])
  );
  expect(begunOpening.parse(await callTool(client, 'begin_session_opening', {})).openingKind).toBe(
    'resume'
  );
  await callTool(client, 'record_session_opening', {
    narration: 'You stand at the door, blade up.'
  });

  const strike = await playTurn(
    client,
    'I strike the skeleton again.',
    async () => {
      await callTool(client, 'lookup_rules', { query: 'attack' });
      await callTool(client, 'resolve_attack', {
        profileId: 'weapon_attack',
        profileArguments: { weapon: 'greatsword' },
        actorSubject: { kind: 'character', id: characterId },
        actor: { source: 'rolled' },
        targetOverride: { kind: 'armor_class', value: 13, visibility: 'public' }
      });
      await callTool(client, 'end_combat', { encounterId: 'flooded-door' });
      for (const refId of ['temple-warden', 'drowned-god']) {
        await callTool(client, 'register_narrative_ref', {
          refKind: 'npc',
          refId,
          displayName: refId
        });
      }
      const devotion = withId.parse(
        await callTool(client, 'upsert_relationship_state', {
          kind: 'trust',
          source: { kind: 'npc', id: 'temple-warden' },
          target: { kind: 'npc', id: 'drowned-god' },
          summary: 'The warden served the drowned god.'
        })
      );
      await callTool(client, 'record_narrative_influence', {
        stateIds: [devotion.id],
        summary: 'The warden rose to guard its god.'
      });
    },
    STRIKE
  );

  // A read-only lookup outside a turn opens none.
  await callTool(client, 'lookup_rules', { query: 'short rest' });
  await expect(callTool(client, 'begin_session_wrap_up', {})).resolves.toMatchObject({
    status: 'begun'
  });
  await callTool(client, 'save_checkpoint', { label: 'temple-cleared' });
  await expect(callTool(client, 'record_session_wrap_up', { narration: WRAP_UP })).resolves.toEqual(
    { status: 'wrapped_up' }
  );
  await expect(callTool(client, 'get_play_status', {})).resolves.toMatchObject({ session: null });

  return { strikeTurnId: strike.turnId };
}

/** What the first chat played, which the TUI and the second chat continue. */
type FirstChat = Awaited<ReturnType<typeof playFirstChat>>;

/**
 * The player continues the open session in the TUI, whose own GM is scripted: its briefing reads
 * the scene the MCP client set and advances the fight's round, a combat change that runs in an
 * implicit turn as an MCP client's does, it plays one turn, `/audit` lists every roll the MCP
 * client made, the hidden check among them, and `/explain-turn` of the check's turn lists the
 * check. The TUI's turn id, which
 * `explainTurn('latest')` names.
 */
async function continueInTui(dataDir: string, played: FirstChat) {
  const gm = createScriptedAgentRuntime();
  gm.queueRuns(
    {
      inputIncludes: ['Reconnect to the already-open session', '"title": "The Flooded Ruins"'],
      toolCalls: [
        {
          name: 'advance_round',
          arguments: { encounterId: 'flooded-door', counterKey: 'round', amount: 1 }
        }
      ],
      reply: 'You are in the flooded temple, the skeleton before you.'
    },
    { inputIncludes: ['I hold my ground.', 'Skeleton'], reply: TUI_TURN }
  );
  const facade = await openStorywarden(
    { STORYWARDEN_DATA_DIR: dataDir },
    { ...testAppPaths, agentRuntime: gm.runtime }
  );

  try {
    const resumed = await facade.resumeCampaign(played.campaignId);
    const { session } = defined(
      resumed.ok && resumed.value.kind === 'session' ? resumed.value : null,
      'the resumed session'
    );

    expect(session.session.id).toBe(played.sessionId);
    await session.runGmTurn('I hold my ground.');
    await expect(session.explainTurn(played.listenTurnId)).resolves.toEqual(
      expect.objectContaining({
        turnId: played.listenTurnId,
        audit: [
          expect.objectContaining({
            kind: 'resolution_resolved',
            payload: storedResolution(played.hiddenCheck),
            visibility: 'gm_hidden'
          })
        ]
      })
    );
    // `/audit` lists, newest first, where the TUI opened the implicit turn of the briefing's round,
    // every roll with its turn (the free damage roll, the public attack and the hidden check), and
    // where the server opened the implicit turn of the opening's scene change. Other public
    // mechanics, such as the spend and the round change, stay out of it.
    await expect(readOwnerAudit(session)).resolves.toEqual([
      {
        kind: 'implicit_turn_opened',
        turnId: expect.any(String),
        payload: { tool: 'advance_round' },
        visibility: 'owner_audit'
      },
      {
        kind: 'dice_rolled',
        turnId: played.kickTurnId,
        payload: storedDiceRoll(played.damageRoll),
        visibility: 'owner_audit'
      },
      {
        kind: 'resolution_resolved',
        turnId: played.kickTurnId,
        payload: storedResolution(played.attack),
        visibility: 'public'
      },
      {
        kind: 'resolution_resolved',
        turnId: played.listenTurnId,
        payload: storedResolution(played.hiddenCheck),
        visibility: 'gm_hidden'
      },
      {
        kind: 'implicit_turn_opened',
        turnId: expect.any(String),
        payload: { tool: 'update_scene_state' },
        visibility: 'owner_audit'
      }
    ]);
    expect(gm.remainingRuns()).toBe(0);

    return defined(await session.explainTurn('latest'), "the TUI's turn").turnId;
  } finally {
    await facade.dispose();
  }
}

describe('golden session', () => {
  it('plays a whole session from MCP clients on the built server, with a turn in the TUI between two chats', async () => {
    const dataDir = await createTempDir('storywarden-golden-');
    const launch = stdioServerLaunch(dataDir);
    const firstChat = await connectMcpClient(launch);
    const played = await playFirstChat(firstChat);
    await firstChat.close();

    const tuiTurnId = await continueInTui(dataDir, played);

    const secondChat = await connectMcpClient(launch);
    const { strikeTurnId } = await playSecondChat(
      secondChat,
      played.campaignId,
      played.characterId
    );
    await secondChat.close();

    const { events, turns } = readSessionRecords(
      path.join(dataDir, 'storywarden.sqlite'),
      played.sessionId
    );
    const [openingImplicit, tuiBriefingImplicit, wrapUpImplicit] = events
      .filter((event) => event.kind === 'implicit_turn_opened')
      .map((event) => defined(event.turnId, 'implicit turn'));
    const labels = new Map<string | null, string>([
      [defined(openingImplicit, "the opening's implicit turn"), 'opening implicit'],
      [played.listenTurnId, 'listen'],
      [played.kickTurnId, 'kick'],
      [defined(tuiBriefingImplicit, "the TUI briefing's implicit turn"), 'tui briefing implicit'],
      [tuiTurnId, 'tui'],
      [strikeTurnId, 'strike'],
      [defined(wrapUpImplicit, "the wrap-up's implicit turn"), 'wrap-up implicit'],
      [null, 'none']
    ]);

    expect(events.map((event) => [event.kind, labels.get(event.turnId)])).toEqual([
      // The first chat: the opening, whose scene change ran in an implicit turn, then two turns.
      ['session_opening_started', 'none'],
      ['implicit_turn_opened', 'opening implicit'],
      ['scene_updated', 'opening implicit'],
      ['session_briefing_generated', 'none'],
      ['session_opening_completed', 'none'],
      ['player_input', 'listen'],
      ['resolution_resolved', 'listen'],
      ['resource_state_changed', 'listen'],
      ['gm_response', 'listen'],
      ['player_input', 'kick'],
      ['progression_committed', 'kick'],
      ['encounter_entity_instantiated', 'kick'],
      ['encounter_entity_resources_initialized', 'kick'],
      ['progression_committed', 'kick'],
      ['resolution_resolved', 'kick'],
      ['dice_rolled', 'kick'],
      // The spend of the damage, which only a hit makes.
      ...(played.skeletonHit ? [['resource_state_changed', 'kick']] : []),
      ['gm_response', 'kick'],
      // The TUI: its briefing, whose round change ran in an implicit turn, and one turn.
      ['session_opening_started', 'none'],
      ['implicit_turn_opened', 'tui briefing implicit'],
      ['progression_committed', 'tui briefing implicit'],
      ['session_briefing_generated', 'none'],
      ['session_opening_completed', 'none'],
      ['player_input', 'tui'],
      ['gm_response', 'tui'],
      // The second chat: the briefing, a turn, a lookup outside a turn and the wrap-up.
      ['session_opening_started', 'none'],
      ['session_briefing_generated', 'none'],
      ['session_opening_completed', 'none'],
      ['player_input', 'strike'],
      ['rules_lookup', 'strike'],
      ['resolution_resolved', 'strike'],
      ['progression_committed', 'strike'],
      ['narrative_ref_registered', 'strike'],
      ['narrative_ref_registered', 'strike'],
      ['relationship_state_changed', 'strike'],
      ['gm_response', 'strike'],
      ['narrative_influence_recorded', 'strike'],
      ['rules_lookup', 'none'],
      ['session_wrap_up_started', 'none'],
      ['implicit_turn_opened', 'wrap-up implicit'],
      ['checkpoint_saved', 'wrap-up implicit'],
      ['session_wrap_up_completed', 'none']
    ]);
    // Every event but the opening's and the wrap-up's entries carries its turn; the one exception
    // is the read-only lookup outside a turn.
    expect(
      events.filter((event) => event.turnId === null && !LIFECYCLE_ENTRIES.has(event.kind))
    ).toEqual([
      expect.objectContaining({
        kind: 'rules_lookup',
        payload: expect.objectContaining({ query: 'short rest' })
      })
    ]);
    // The listen turn holds the hidden check and the public spend the server wrote.
    expect(events.filter((event) => event.turnId === played.listenTurnId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'resolution_resolved', visibility: 'gm_hidden' }),
        expect.objectContaining({
          kind: 'resource_state_changed',
          visibility: 'public',
          payload: expect.objectContaining({
            subject: { kind: 'character', id: played.characterId },
            changeKind: 'spent'
          })
        })
      ])
    );
    // Every roll is in the log with the seed the server drew and the version of the algorithm that
    // rolled it: three resolutions and the damage roll, which the log keeps as the client got it
    // with that version added.
    const rolls = events.flatMap((event) =>
      event.kind === 'resolution_resolved'
        ? resolutionRolls.parse(event.payload).rolls
        : event.kind === 'dice_rolled'
          ? [seededRoll.parse(event.payload)]
          : []
    );
    expect(rolls).toHaveLength(4);
    expect(events.find((event) => event.kind === 'dice_rolled')?.payload).toEqual(
      storedDiceRoll(played.damageRoll)
    );
    // Every turn ended: the implicit ones with the step that followed them.
    expect(turns.map((turn) => [labels.get(turn.id), turn.status])).toEqual([
      ['opening implicit', 'completed'],
      ['listen', 'completed'],
      ['kick', 'completed'],
      ['tui briefing implicit', 'completed'],
      ['tui', 'completed'],
      ['strike', 'completed'],
      ['wrap-up implicit', 'completed']
    ]);
  }, 60_000);
});

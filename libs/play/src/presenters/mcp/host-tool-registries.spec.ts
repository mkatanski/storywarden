import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import { QueryBus } from '@nestjs/cqrs';
import { EndSessionCommand, GetSessionQuery } from '@storywarden/campaigns';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { defined, expect } from '@storywarden/shared/testing';
import { ExternalGmToolRegistries } from '../../application/tool-server/external-gm-tool-registries';
import { ToolRegistries } from '../../application/tool-server/tool-registries';
import {
  closeHostConnections,
  openHostConnection,
  type HostConnectionContext
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';
import { HostToolRegistries } from './host-tool-registries';

afterEach(closeHostConnections);
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Play's host tools in registration order, which `tools/list` returns before the session tools.
 * This test pins it; the stdio snapshot sorts the tools by name.
 */
const hostTools = [
  'list_systems',
  'list_campaigns',
  'create_campaign',
  'choose_campaign',
  'list_campaign_characters',
  'list_character_templates',
  'import_character',
  'start_character_draft',
  'answer_character_draft',
  'open_session',
  'get_play_status',
  'end_session_without_wrap_up',
  'begin_session_opening',
  'record_session_opening',
  'fail_session_opening',
  'begin_turn',
  'complete_turn',
  'fail_turn',
  'begin_session_wrap_up',
  'record_session_wrap_up',
  'fail_session_wrap_up',
  'get_campaign_draft_brief',
  'submit_campaign_draft',
  'get_owner_audit',
  'explain_turn',
  'get_campaign_policy',
  'diff_campaign_policy',
  'set_campaign_policy',
  'activate_campaign_policy',
  'export_first_character',
  'reload_first_character'
];

/** The host tools that change no row and no file, so MCP clients see `readOnlyHint`. */
const readOnlyHostTools = [
  'list_systems',
  'list_campaigns',
  'choose_campaign',
  'list_campaign_characters',
  'list_character_templates',
  'get_play_status',
  'get_campaign_draft_brief',
  'get_owner_audit',
  'explain_turn',
  'get_campaign_policy',
  'diff_campaign_policy'
];

/**
 * The host tools whose write a client should have the player approve, so MCP clients see
 * `destructiveHint`: ending a session without its wrap-up, and the owner's policy changes. No
 * session tool is destructive.
 */
const destructiveTools = [
  'end_session_without_wrap_up',
  'set_campaign_policy',
  'activate_campaign_policy'
];

const chosen = z.object({ campaign: z.object({ id: z.string() }) });
const opened = z.object({ session: z.object({ id: z.string() }) });
const imported = z.object({ characterId: z.string() });

const PIN = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

/** Ten minutes of game time, a combat change, which needs a turn. */
const tenMinutes = { unit: 'minute', amount: 10 };

/**
 * Creates an `example-fantasy` campaign on the connection, imports the apprentice scout and opens
 * the campaign's session, as a client's model does before it plays.
 */
async function startPlaying(tools: SessionToolRegistry) {
  const { campaign } = chosen.parse(
    await tools.execute('create_campaign', {
      systemId: PIN.systemModuleId,
      systemVersion: PIN.systemModuleVersion,
      name: 'Ashfall',
      playMode: 'solo'
    })
  );
  const { characterId } = imported.parse(
    await tools.execute('import_character', { templateId: 'apprentice-scout' })
  );
  const { session } = opened.parse(await tools.execute('open_session', {}));

  return { campaignId: campaign.id, characterId, sessionId: session.id };
}

function turnsOf({ storage }: HostConnectionContext, sessionId: string) {
  return storage.db.prepare('SELECT id, status FROM turns WHERE session_id = ?').all(sessionId);
}

describe('HostToolRegistries', () => {
  it("lists play's host tools, then every session tool, each in registration order", async () => {
    const { app, tools } = await openHostConnection();
    const sessionTools = app.get(ToolRegistries).create({ turnContextAvailable: true }).tools;

    expect(tools.tools.map((tool) => tool.name)).toEqual([
      ...hostTools,
      ...sessionTools.map((tool) => tool.name)
    ]);
    expect(tools.tools).toHaveLength(88);
    expect(
      tools.tools
        .filter((tool) => hostTools.includes(tool.name) && tool.readOnly)
        .map((tool) => tool.name)
    ).toEqual(readOnlyHostTools);
    expect(
      tools.tools.filter((tool) => !hostTools.includes(tool.name)).map((tool) => tool.readOnly)
    ).toEqual(sessionTools.map((tool) => tool.readOnly));
    expect(tools.tools.filter((tool) => tool.destructive).map((tool) => tool.name)).toEqual(
      destructiveTools
    );
  });

  it("runs none of play's tools through the external GM's wrapper, whose calls are turn changes", async () => {
    const { app, tools } = await openHostConnection();
    const externalGmTools = app.get(ExternalGmToolRegistries);
    const forSession = externalGmTools.forSession.bind(externalGmTools);
    const wrapped: string[] = [];
    vi.spyOn(externalGmTools, 'forSession').mockImplementation((session) => {
      const registry = forSession(session);

      return {
        ...registry,
        execute: (name, input) => {
          wrapped.push(name);
          return registry.execute(name, input);
        }
      };
    });
    await startPlaying(tools);

    for (const name of ['list_systems', 'list_campaigns', 'list_campaign_characters']) {
      await tools.execute(name, {});
    }
    await tools.execute('start_character_draft', {});
    await tools.execute('get_play_status', {});
    await tools.execute('open_session', {});
    await tools.execute('get_owner_audit', {});
    await tools.execute('set_campaign_policy', { path: 'engine.showDcs', value: 'true' });
    await tools.execute('export_first_character', {});
    await tools.execute('begin_session_opening', {});
    await tools.execute('record_session_opening', { narration: 'Ash falls.' });
    await tools.execute('begin_turn', { playerInput: 'I look around.' });
    await tools.execute('get_scene_state', {});
    await tools.execute('complete_turn', { narration: 'Ash, everywhere.' });
    await tools.execute('get_campaign_draft_brief', { theme: 'ash' });
    await tools.execute('begin_session_wrap_up', {});
    await tools.execute('record_session_wrap_up', { narration: 'The ash settles.' });

    expect(wrapped).toEqual(['get_scene_state']);
  });

  it('fails every session tool before a session is open, naming open_session, and writes nothing', async () => {
    const { tools, storage } = await openHostConnection();

    await expect(tools.execute('roll_dice', { notation: '1d6', seed: 1 })).rejects.toThrow(
      'No session is open: call open_session first.'
    );
    await expect(tools.execute('advance_time', tenMinutes)).rejects.toThrow(
      'No session is open: call open_session first.'
    );
    expect(storage.db.prepare('SELECT COUNT(*) AS count FROM turns').get()).toEqual({ count: 0 });
  });

  it('runs session tools in the open session: a write outside a turn in an implicit turn its events carry', async () => {
    const context = await openHostConnection();
    const { tools } = context;
    const { sessionId } = await startPlaying(tools);

    // A combat change needs a turn, and `record_narrative_influence` is listed: every call that
    // writes runs in one.
    await tools.execute('advance_time', tenMinutes);
    for (const refId of ['seer', 'oracle']) {
      await tools.execute('register_narrative_ref', { refKind: 'npc', refId, displayName: refId });
    }
    const relationship = z.object({ id: z.string() }).parse(
      await tools.execute('upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );
    const influence = z.object({ turnId: z.string() }).parse(
      await tools.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The trust steers the party.'
      })
    );

    const turns = z
      .array(z.object({ id: z.string(), status: z.string() }))
      .parse(turnsOf(context, sessionId));
    const turnId = defined(turns[0]).id;
    expect(turns).toEqual([{ id: turnId, status: 'in_progress' }]);
    expect(influence.turnId).toBe(turnId);
    expect(
      sessionEvents(context.storage, sessionId).map((event) => [event.kind, event.turnId])
    ).toEqual([
      ['implicit_turn_opened', turnId],
      ['progression_committed', turnId],
      ['narrative_ref_registered', turnId],
      ['narrative_ref_registered', turnId],
      ['relationship_state_changed', turnId]
    ]);
    await expect(tools.execute('get_cadence_state', {})).resolves.toMatchObject({
      elapsed: [{ scopeType: 'session', scopeId: sessionId, unit: 'minute', totalAmount: 10 }]
    });
  });

  it('keeps the open session of a campaign it switches away from, and resumes it, with its turn, when chosen again', async () => {
    const context = await openHostConnection();
    const { tools } = context;
    const first = await startPlaying(tools);
    await tools.execute('advance_time', tenMinutes);
    await tools.execute('create_campaign', {
      systemId: PIN.systemModuleId,
      systemVersion: PIN.systemModuleVersion,
      name: 'Second Wind',
      playMode: 'kids'
    });

    await expect(tools.execute('get_scene_state', {})).rejects.toThrow(
      'No session is open: call open_session first.'
    );

    await expect(
      tools.execute('choose_campaign', { campaignId: first.campaignId })
    ).resolves.toMatchObject({ session: { id: first.sessionId } });
    await tools.execute('advance_time', tenMinutes);

    // One live session, so one implicit turn holds both changes; none is left behind.
    expect(turnsOf(context, first.sessionId)).toEqual([
      { id: expect.any(String), status: 'in_progress' }
    ]);
    await expect(tools.execute('open_session', {})).resolves.toMatchObject({
      session: { id: first.sessionId, resumed: true }
    });
  });

  it('drops a session that ended and tells the model to open the next one, which open_session does', async () => {
    const { tools, commandBus } = await openHostConnection();
    const { campaignId, sessionId } = await startPlaying(tools);
    const status = z.object({ session: z.object({ id: z.string() }).nullable() });
    // Another client, such as the TUI, ends the session.
    await commandBus.execute(new EndSessionCommand({ campaignId, system: PIN, sessionId }));

    await expect(tools.execute('advance_time', tenMinutes)).rejects.toThrow(
      `Session ${sessionId} has ended: call open_session to open the campaign's next session.`
    );
    expect(status.parse(await tools.execute('get_play_status', {})).session).toBeNull();
    await expect(tools.execute('get_scene_state', {})).rejects.toThrow(
      'No session is open: call open_session first.'
    );

    const next = opened.parse(await tools.execute('open_session', {}));
    expect(next.session.id).not.toBe(sessionId);
    await expect(tools.execute('advance_time', tenMinutes)).resolves.toBeDefined();
  });

  it('drops a session that ended elsewhere from every host tool that plays it, and names open_session', async () => {
    for (const [name, input] of [
      ['begin_session_opening', {}],
      ['begin_turn', { playerInput: 'I look around.' }],
      ['record_session_wrap_up', { narration: 'The ash settles.' }],
      ['import_character', { templateId: 'apprentice-scout' }],
      ['submit_campaign_draft', { theme: 'ash', draft: { title: 'Ash', synopsis: 'Ash falls.' } }]
    ] as const) {
      const { tools, commandBus } = await openHostConnection();
      const { campaignId, sessionId } = await startPlaying(tools);
      await commandBus.execute(new EndSessionCommand({ campaignId, system: PIN, sessionId }));

      await expect(tools.execute(name, input), name).rejects.toThrow(
        `Session ${sessionId} has ended: call open_session to open the campaign's next session.`
      );
      await expect(tools.execute('get_play_status', {}), name).resolves.toMatchObject({
        session: null
      });
    }
  });

  it("keeps the tool's own error when the session's status cannot be read", async () => {
    const { app, tools } = await openHostConnection();
    await startPlaying(tools);
    const queryBus = app.get(QueryBus);
    const execute = queryBus.execute.bind(queryBus);
    vi.spyOn(queryBus, 'execute').mockImplementation((query) =>
      query instanceof GetSessionQuery
        ? Promise.reject(new Error('database closed'))
        : execute(query)
    );

    await expect(tools.execute('advance_time', { unit: 'minute', amount: -1 })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool advance_time: /
    );
  });

  it('keeps the campaign and session of each connection apart', async () => {
    const { app, tools } = await openHostConnection();
    await startPlaying(tools);
    const other = app.get(HostToolRegistries).connect();

    await expect(other.execute('get_play_status', {})).resolves.toEqual({
      campaign: null,
      session: null,
      characterDraft: null
    });
    await expect(other.execute('get_scene_state', {})).rejects.toThrow(
      'No session is open: call open_session first.'
    );
  });
});

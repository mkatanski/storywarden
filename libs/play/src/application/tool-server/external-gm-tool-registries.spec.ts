import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import { EndSessionCommand } from '@storywarden/campaigns';
import type { ToolRegistry } from '@storywarden/core/mcp';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext
} from '../../testing/live-session-context';
import type { PlayStorage } from '../../testing/play-storage';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from '../commands/begin-gm-turn.command';
import { CompleteGmTurnCommand } from '../commands/complete-gm-turn.command';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { ExplainTurnQuery } from '../queries/explain-turn.query';
import { ExternalGmToolRegistries } from './external-gm-tool-registries';
import { ToolRegistries } from './tool-registries';

afterEach(closeLiveSessionContexts);

/** A hidden stealth check of `pc-1`, which `seedScout` makes able to roll one. */
const hiddenCheck = {
  profileId: 'stealth',
  actorSubject: { kind: 'character', id: 'pc-1' },
  actor: { source: 'hidden_roll', seed: 7 },
  target: { kind: 'dc', value: 12, visibility: 'hidden' }
};

/** Ten minutes of game time, a combat change, which needs a turn. */
const tenMinutes = { unit: 'minute', amount: 10 };

/** A rules lookup, a read-only call that still logs `rules_lookup`. */
const stealthRules = { query: 'stealth' };

/** Seeds `pc-1`, a character of the default campaign with a stealth total. */
function seedScout(storage: PlayStorage) {
  storage.db
    .prepare(
      `INSERT INTO runtime_characters (id, campaign_id, system_module_id, system_module_version,
         kind, sheet_version, module_sheet_json, derived_cache_json)
       VALUES ('pc-1', 'default-campaign', 'example-fantasy', '0.2.0', 'player', 1, '{}', ?)`
    )
    .run(JSON.stringify({ checks: { stealth: { total: 5 } } }));
}

/** A promise and the function that resolves it, for a spec that releases a step itself. */
function latch() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { opened, open };
}

/** A call of `record_narrative_influence` held after its turn and before its write. */
type HeldInfluence = {
  /** Resolves once the call waits at the hold. */
  held: Promise<void>;
  /** Lets the call write. */
  release: () => void;
};

/**
 * Makes each call of `record_narrative_influence` wait, after its turn and before it writes, until
 * `release` runs; it logs `influence written` in `order` once it wrote.
 */
function holdInfluenceCalls(registries: ToolRegistries, order: string[]): HeldInfluence {
  const reached = latch();
  const released = latch();
  const create = registries.create.bind(registries);

  vi.spyOn(registries, 'create').mockImplementation((options): ToolRegistry => {
    const registry = create(options);

    return {
      ...registry,
      tools: registry.tools.map((tool) =>
        tool.name === 'record_narrative_influence'
          ? {
              ...tool,
              invoke: async (rawInput, session) => {
                reached.open();
                await released.opened;
                const result = await tool.invoke(rawInput, session);
                order.push('influence written');
                return result;
              }
            }
          : tool
      )
    };
  });

  return { held: reached.opened, release: released.open };
}

/** A live session an external GM drives; its tools are built after `prepare` ran. */
async function openExternalGmSession(
  prepare: (registries: ToolRegistries) => void = () => undefined
) {
  const context = await openLiveSessionContext({ request: { gm: 'external' } });
  seedScout(context.storage);
  prepare(context.app.get(ToolRegistries));

  return {
    ...context,
    tools: context.app.get(ExternalGmToolRegistries).forSession(context.session)
  };
}

function countTurns(storage: PlayStorage, sessionId: string) {
  return storage.db
    .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
    .get(sessionId);
}

/** The turn of each `rules_lookup` the session logged, oldest first; null for none. */
function turnsOfRulesLookups(storage: PlayStorage, sessionId: string) {
  return sessionEvents(storage, sessionId)
    .filter((event) => event.kind === 'rules_lookup')
    .map((event) => event.turnId);
}

describe('ExternalGmToolRegistries', () => {
  it('runs calls of tools that write outside any turn in one implicit turn, which every event of theirs carries', async () => {
    const { tools, storage, session, queryBus } = await openExternalGmSession();

    await tools.execute('resolve_check', hiddenCheck);
    await tools.execute('advance_time', tenMinutes);

    const turn = defined(storage.turns.getLatestForSession(session.sessionId), 'implicit turn');
    const events = sessionEvents(storage, session.sessionId);
    expect(countTurns(storage, session.sessionId)).toEqual({ count: 1 });
    expect(events.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['implicit_turn_opened', 'resolution_resolved'])
    );
    expect(events.filter((event) => event.turnId !== turn.id)).toEqual([]);

    // /explain-turn shows the implicit turn: no input, no response, the tool that opened it, and
    // the hidden roll.
    const dossier = defined(await queryBus.execute(new ExplainTurnQuery(session, 'latest')));
    expect(dossier).toMatchObject({
      turnId: turn.id,
      playerInputEventId: null,
      gmResponseEventId: null
    });
    expect(dossier.audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'implicit_turn_opened',
          payload: { tool: 'resolve_check' }
        }),
        expect.objectContaining({ kind: 'resolution_resolved', visibility: 'gm_hidden' })
      ])
    );
  });

  it('opens one implicit turn for calls made at once', async () => {
    const { tools, storage, session } = await openExternalGmSession();

    await Promise.all([
      tools.execute('resolve_check', hiddenCheck),
      tools.execute('advance_time', tenMinutes)
    ]);

    expect(countTurns(storage, session.sessionId)).toEqual({ count: 1 });
  });

  it('runs a read-only call outside any turn in no turn, and opens none', async () => {
    const { tools, storage, session } = await openExternalGmSession();

    await tools.execute('get_scene_state', {});
    await tools.execute('lookup_rules', stealthRules);

    expect(countTurns(storage, session.sessionId)).toEqual({ count: 0 });
    expect(session.turn).toBeUndefined();
    // The lookup still logs, with no turn: the one kind of tool event that may lack one.
    expect(turnsOfRulesLookups(storage, session.sessionId)).toEqual([null]);
    expect(sessionEvents(storage, session.sessionId).map(({ kind }) => kind)).not.toContain(
      'implicit_turn_opened'
    );
  });

  it('runs a read-only call sent with a write after it, in the implicit turn the write opened', async () => {
    const { tools, storage, session } = await openExternalGmSession();

    await Promise.all([
      tools.execute('advance_time', tenMinutes),
      tools.execute('lookup_rules', stealthRules)
    ]);

    const turn = defined(storage.turns.getLatestForSession(session.sessionId), 'implicit turn');
    expect(countTurns(storage, session.sessionId)).toEqual({ count: 1 });
    expect(turnsOfRulesLookups(storage, session.sessionId)).toEqual([turn.id]);
  });

  it('runs a tool call in the turn the GM began, and opens no implicit turn', async () => {
    const { tools, storage, session, commandBus } = await openExternalGmSession();
    const { turn } = await commandBus.execute(new BeginGmTurnCommand(session, 'I sneak past.'));

    await tools.execute('resolve_check', hiddenCheck);
    await commandBus.execute(new CompleteGmTurnCommand(session, 'Nobody stirs.'));

    expect(countTurns(storage, session.sessionId)).toEqual({ count: 1 });
    expect(
      sessionEvents(storage, session.sessionId).filter((event) => event.turnId !== turn.turnId)
    ).toEqual([]);
    expect(storage.turns.get(turn.turnId)?.status).toBe('completed');
  });

  it('ends no turn while a call still writes into it: a turn begun meanwhile waits for the call', async () => {
    const order: string[] = [];
    let influenceCall: HeldInfluence | undefined;
    const { app, tools, storage, session, commandBus } = await openExternalGmSession(
      (registries) => {
        influenceCall = holdInfluenceCalls(registries, order);
      }
    );
    const { held, release } = defined(influenceCall);
    const runtimes = app.get(LiveSessionRuntimes);
    const changeTurn = runtimes.changeTurn.bind(runtimes);
    await tools.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await tools.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });
    const relationship = z.looseObject({ id: z.string() }).parse(
      await tools.execute('upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );
    const implicitTurnId = defined(storage.turns.getLatestForSession(session.sessionId)).id;

    // The model sends the influence and the next turn at once; the influence call is slow.
    const influence = tools.execute('record_narrative_influence', {
      stateIds: [relationship.id],
      summary: 'The trust steers the party.'
    });
    await held;
    // The begin's change logs when it starts: before the held call wrote, without the queue.
    vi.spyOn(runtimes, 'changeTurn').mockImplementationOnce((changed, change) =>
      changeTurn(changed, (progress) => {
        order.push('turn begun');
        return change(progress);
      })
    );
    const begun = commandBus.execute(new BeginGmTurnCommand(session, 'I ask the seer.'));
    release();
    const recorded = z.looseObject({ turnId: z.string() }).parse(await influence);
    const { turn } = await begun;

    expect(order).toEqual(['influence written', 'turn begun']);

    // The influence went into the implicit turn while it was in progress, and the turn's end then
    // discarded it, as for any turn that ends without a response: no pending row is left behind.
    expect(recorded.turnId).toBe(implicitTurnId);
    expect(storage.turns.get(implicitTurnId)?.status).toBe('completed');
    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(implicitTurnId)).toEqual([]);
    expect(session.turn).toEqual(turn);
  });

  it('opens no turn in a session that ended, and refuses the call', async () => {
    const { tools, storage, session, commandBus } = await openExternalGmSession();
    await commandBus.execute(new EndSessionCommand(session));

    await expect(tools.execute('advance_time', tenMinutes)).rejects.toThrow(
      `Cannot start turn for session ${session.sessionId}: the session has ended`
    );
    expect(countTurns(storage, session.sessionId)).toEqual({ count: 0 });
  });

  it('refuses a read-only call in a session that ended, as it refuses every call', async () => {
    const { tools, storage, session, commandBus } = await openExternalGmSession();
    await commandBus.execute(new EndSessionCommand(session));

    await expect(tools.execute('lookup_rules', stealthRules)).rejects.toThrow(
      `Session ${session.sessionId} has ended`
    );
    expect(countTurns(storage, session.sessionId)).toEqual({ count: 0 });
    expect(turnsOfRulesLookups(storage, session.sessionId)).toEqual([]);
  });

  it('refuses a tool it does not know, and opens no turn', async () => {
    const { tools, storage, session } = await openExternalGmSession();

    await expect(tools.execute('summon_dragon', {})).rejects.toThrow('Unknown tool: summon_dragon');
    expect(countTurns(storage, session.sessionId)).toEqual({ count: 0 });
  });
});

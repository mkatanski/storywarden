import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { EndSessionCommand } from '@storywarden/campaigns';
import { defined, expect } from '@storywarden/shared/testing';
import { buildGmContract } from '../../application/live-session/gm/instructions';
import { POLICY_PRECEDENCE_RULE } from '../../testing/gm-contract';
import {
  closeHostConnections,
  openHostConnection,
  openPlayingHostConnection,
  type HostConnectionContext
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';
import { HostToolRegistries } from './host-tool-registries';

afterEach(closeHostConnections);

const createdCampaign = z.object({ campaign: z.object({ id: z.string() }) });
const openedSession = z.object({ session: z.object({ id: z.string() }) });
const takenUp = z.object({
  gm: z.object({ protocol: z.string(), instructions: z.string(), locale: z.string().nullable() }),
  story: z.object({ recap: z.string(), recentDialogue: z.array(z.string()) })
});

const savedCheckpoint = z.object({ checkpointId: z.string() });

const PIN = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

/** A connection that chose a new `example-fantasy` campaign, named `Ashfall`. */
async function openWithCampaign(): Promise<HostConnectionContext & { campaignId: string }> {
  const context = await openHostConnection();
  const { campaign } = createdCampaign.parse(
    await context.tools.execute('create_campaign', {
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      name: 'Ashfall',
      playMode: 'solo'
    })
  );

  return { ...context, campaignId: campaign.id };
}

function countRows({ storage }: HostConnectionContext, table: 'sessions' | 'turns') {
  return storage.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get();
}

function sessionStatuses({ storage }: HostConnectionContext, campaignId: string) {
  return storage.campaign.sessions
    .listByCampaign(campaignId)
    .map(({ title, status }) => `${title}: ${status}`);
}

/** Rolls `1d20` `times` times through the connection's `roll_dice`, as a busy GM does. */
async function rollDice({ tools }: HostConnectionContext, times: number) {
  for (let roll = 0; roll < times; roll += 1) {
    await tools.execute('roll_dice', { notation: '1d20' });
  }
}

/**
 * Removes the campaign's pinned policy file, so its session cannot open: `open_session` starts the
 * session, which stays open, then fails. Returns what puts the file back.
 */
async function breakPolicyFile({ storage }: HostConnectionContext, campaignId: string) {
  const file = path.join(storage.dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml');
  const policy = await fs.readFile(file, 'utf8');
  await fs.rm(file);

  return () => fs.writeFile(file, policy);
}

describe('HostSessionTools', () => {
  it('needs a chosen campaign to open a session, and names the tools that choose one', async () => {
    const { tools } = await openHostConnection();

    await expect(tools.execute('open_session', {})).rejects.toThrow(
      'No campaign is chosen: call create_campaign or choose_campaign first (see list_campaigns).'
    );
  });

  it('opens no session before the campaign has a playable character, and names the tools that add one', async () => {
    const context = await openWithCampaign();

    await expect(context.tools.execute('open_session', {})).rejects.toThrow(
      'Campaign Ashfall has no playable character yet: add one with import_character (see ' +
        'list_character_templates) or start_character_draft, then call open_session again.'
    );
    expect(countRows(context, 'sessions')).toEqual({ count: 0 });
  });

  it("opens the campaign's next session, and shows it in the connection's status", async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });

    const opened = await context.tools.execute('open_session', {});
    const { session } = z.object({ session: z.object({ id: z.string() }) }).parse(opened);

    expect(opened).toEqual({
      campaign: expect.objectContaining({ id: context.campaignId, name: 'Ashfall' }),
      session: { id: session.id, title: 'Session 1', resumed: false },
      gm: { protocol: expect.any(String), instructions: expect.any(String), locale: 'en' },
      story: { recap: '', recentDialogue: [] }
    });
    await expect(context.tools.execute('get_play_status', {})).resolves.toEqual({
      campaign: expect.objectContaining({ id: context.campaignId }),
      session: { id: session.id, title: 'Session 1' },
      characterDraft: null
    });
  });

  it('hands the model the protocol and the standing GM instructions: the contract, the module prompts and profiles, and the policy', async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });

    const { gm } = takenUp.parse(await context.tools.execute('open_session', {}));

    expect(gm.protocol).toContain('call begin_turn with the message');
    expect(gm.protocol).toContain('Hidden results are for you alone');
    expect(gm.protocol).toContain(
      'A narrative influence recorded in an implicit turn is discarded'
    );
    expect(gm.protocol).toContain('they replace the policy in the GM instructions');
    expect(gm.protocol).toContain('call begin_session_wrap_up straight away, with no turn');
    expect(gm.instructions).toContain(buildGmContract());
    expect(gm.instructions).toContain(POLICY_PRECEDENCE_RULE);
    expect(gm.instructions).toContain('You are not acting as a coding assistant in this runtime.');
    expect(gm.instructions).toContain('Session play mode: solo');
    expect(gm.instructions).toContain('Policy summary:');
    // The resolution profiles of the campaign's module, which the resolve tools name.
    expect(gm.instructions).toContain(
      'Resolution profiles:\n- stealth (check): no profileArguments'
    );
  });

  it('keeps the live session it opened when called again, with its turn in progress', async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });
    const first = await context.tools.execute('open_session', {});
    await context.tools.execute('advance_time', { unit: 'minute', amount: 10 });

    const again = await context.tools.execute('open_session', {});
    await context.tools.execute('advance_time', { unit: 'minute', amount: 10 });

    expect(again).toEqual({
      ...first,
      session: expect.objectContaining({ resumed: true })
    });
    expect(takenUp.parse(again)).toEqual(takenUp.parse(first));
    // The second change ran in the implicit turn the first opened: the live session is the same.
    expect(countRows(context, 'turns')).toEqual({ count: 1 });
    expect(countRows(context, 'sessions')).toEqual({ count: 1 });
  });

  it("opens the campaign's next session when the one it holds ended elsewhere", async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });
    const first = openedSession.parse(await context.tools.execute('open_session', {}));
    await context.commandBus.execute(
      new EndSessionCommand({
        campaignId: context.campaignId,
        system: PIN,
        sessionId: first.session.id
      })
    );

    const next = await context.tools.execute('open_session', {});

    expect(next).toMatchObject({ session: { title: 'Session 2', resumed: false } });
    expect(openedSession.parse(next).session.id).not.toBe(first.session.id);
  });

  it('resumes the open session on a new connection with the story its stored turns tell', async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });
    await context.tools.execute('open_session', {});
    await context.tools.execute('begin_turn', { playerInput: 'I knock on the gate.' });
    await context.tools.execute('complete_turn', { narration: 'A hatch slides open.' });
    // A new chat on a new connection, as a server started again gives one.
    const other = context.app.get(HostToolRegistries).connect();
    await other.execute('choose_campaign', { campaignId: context.campaignId });

    const resumed = await other.execute('open_session', {});

    expect(resumed).toMatchObject({ session: { resumed: true } });
    expect(takenUp.parse(resumed).story).toEqual({
      recap: 'Player: I knock on the gate.\nGM: A hatch slides open.',
      recentDialogue: ['Player: I knock on the gate.', 'GM: A hatch slides open.']
    });
  });

  it('keeps the last exchange in the story, the next turn and a checkpoint, however many tool calls came after it', async () => {
    const context = await openWithCampaign();
    await context.tools.execute('import_character', { templateId: 'apprentice-scout' });
    await context.tools.execute('open_session', {});
    await context.tools.execute('begin_turn', { playerInput: 'I knock on the gate.' });
    await rollDice(context, 9);
    await context.tools.execute('complete_turn', { narration: 'A hatch slides open.' });
    await rollDice(context, 9);
    const { checkpointId } = savedCheckpoint.parse(
      await context.tools.execute('save_checkpoint', { label: 'gate' })
    );
    const other = context.app.get(HostToolRegistries).connect();
    await other.execute('choose_campaign', { campaignId: context.campaignId });

    const resumed = takenUp.parse(await other.execute('open_session', {}));
    const begun = await other.execute('begin_turn', { playerInput: 'I step through.' });

    const exchange = ['Player: I knock on the gate.', 'GM: A hatch slides open.'];
    expect(resumed.story.recentDialogue).toEqual(exchange);
    expect(begun).toMatchObject({
      contextPacket: { recentDialogue: [...exchange, 'Player: I step through.'] }
    });
    expect(
      context.storage.campaign.checkpoints.load(context.campaignId, checkpointId)
    ).toMatchObject({ recentDialogue: exchange });
  });

  it('shows nothing played on a new connection', async () => {
    const { tools } = await openHostConnection();

    await expect(tools.execute('get_play_status', {})).resolves.toEqual({
      campaign: null,
      session: null,
      characterDraft: null
    });
  });

  it('ends the open session that open_session keeps failing to open, logs it for the owner in no turn, and opens the next one after', async () => {
    const context = await openWithCampaign();
    const { tools, storage, campaignId } = context;
    await tools.execute('import_character', { templateId: 'apprentice-scout' });
    const restorePolicy = await breakPolicyFile(context, campaignId);
    await expect(tools.execute('open_session', {})).rejects.toThrow('policy.v1.yaml');
    await expect(tools.execute('open_session', {})).rejects.toThrow('policy.v1.yaml');
    const failed = defined(storage.campaign.sessions.listByCampaign(campaignId).at(0));

    await expect(tools.execute('end_session_without_wrap_up', {})).resolves.toEqual({
      status: 'ended',
      session: { id: failed.id, title: 'Session 1' }
    });

    expect(sessionStatuses(context, campaignId)).toEqual(['Session 1: closed']);
    expect(sessionEvents(storage, failed.id)).toEqual([
      expect.objectContaining({
        kind: 'session_ended_without_wrap_up',
        turnId: null,
        visibility: 'owner_audit'
      })
    ]);
    expect(countRows(context, 'turns')).toEqual({ count: 0 });

    await restorePolicy();

    await expect(tools.execute('open_session', {})).resolves.toMatchObject({
      session: { title: 'Session 2', resumed: false }
    });
  });

  it('refuses to end a session without a chosen campaign, or with no open session in the chosen one', async () => {
    const { tools } = await openHostConnection();

    await expect(tools.execute('end_session_without_wrap_up', {})).rejects.toThrow(
      'No campaign is chosen: call create_campaign or choose_campaign first (see list_campaigns).'
    );

    await tools.execute('create_campaign', {
      systemId: PIN.systemModuleId,
      systemVersion: PIN.systemModuleVersion,
      name: 'Ashfall',
      playMode: 'solo'
    });

    await expect(tools.execute('end_session_without_wrap_up', {})).rejects.toThrow(
      'Campaign Ashfall has no open session to end.'
    );
  });

  it("never ends another campaign's open session", async () => {
    const context = await openWithCampaign();
    const { tools, campaignId } = context;
    await tools.execute('import_character', { templateId: 'apprentice-scout' });
    await breakPolicyFile(context, campaignId);
    await expect(tools.execute('open_session', {})).rejects.toThrow('policy.v1.yaml');
    await tools.execute('create_campaign', {
      systemId: PIN.systemModuleId,
      systemVersion: PIN.systemModuleVersion,
      name: 'Emberfall',
      playMode: 'solo'
    });

    await expect(tools.execute('end_session_without_wrap_up', {})).rejects.toThrow(
      'Campaign Emberfall has no open session to end.'
    );
    expect(sessionStatuses(context, campaignId)).toEqual(['Session 1: open']);
  });

  it('refuses to end the session the connection plays, and names the wrap-up that ends it', async () => {
    const context = await openPlayingHostConnection();
    const { tools, storage, session } = context;
    await tools.execute('advance_time', { unit: 'minute', amount: 10 });
    const logged = sessionEvents(storage, session.sessionId);

    await expect(tools.execute('end_session_without_wrap_up', {})).rejects.toThrow(
      `Session ${session.sessionId} is open here: end it with begin_session_wrap_up, which ends ` +
        'it whether or not the wrap-up succeeds.'
    );

    expect(sessionStatuses(context, context.campaignId)).toEqual(['Session 1: open']);
    expect(sessionEvents(storage, session.sessionId)).toEqual(logged);
    await expect(tools.execute('get_play_status', {})).resolves.toMatchObject({
      session: { id: session.sessionId }
    });
  });

  it('drops the session the connection played once it ended elsewhere, and ends nothing', async () => {
    const context = await openPlayingHostConnection();
    const { tools, commandBus, session } = context;
    await commandBus.execute(new EndSessionCommand(session));

    await expect(tools.execute('end_session_without_wrap_up', {})).rejects.toThrow(
      'Campaign Ashfall has no open session to end.'
    );
    await expect(tools.execute('get_play_status', {})).resolves.toMatchObject({ session: null });
  });
});

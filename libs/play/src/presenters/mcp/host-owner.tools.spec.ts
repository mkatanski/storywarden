import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { YAMLParseError } from 'yaml';
import { z } from 'zod';
import { EndSessionCommand } from '@storywarden/campaigns';
import { storedDiceRoll, storedResolution } from '@storywarden/checks/testing';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeHostConnections,
  openHostConnection,
  type HostConnectionContext
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';

afterEach(closeHostConnections);

/** Play's owner tools, the use cases of the TUI's owner commands, each with an input it takes. */
const ownerToolInputs: [string, Record<string, unknown>][] = [
  ['get_owner_audit', {}],
  ['explain_turn', { turn: 'latest' }],
  ['get_campaign_policy', {}],
  ['diff_campaign_policy', { fromVersion: 1, toVersion: 1 }],
  ['set_campaign_policy', { path: 'engine.showDcs', value: 'true' }],
  ['activate_campaign_policy', { version: 1 }],
  ['export_first_character', {}],
  ['reload_first_character', {}]
];

const PIN = { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' };

/** What a locale may hold, as the shared locale rule describes it. */
const LOCALE_RULE =
  'a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores and hyphens, ' +
  'starting with a letter or a digit';

const created = z.object({ campaign: z.object({ id: z.string() }) });
const imported = z.object({ characterId: z.string() });
const opened = z.object({ session: z.object({ id: z.string() }) });
const audit = z.object({ entries: z.array(z.object({ turnId: z.string().nullable() })) });

/** A hidden ability check of the fighter, against a public DC. */
function hiddenCheckOf(characterId: string) {
  return {
    profileId: 'ability_check',
    profileArguments: { ability: 'wisdom' },
    actorSubject: { kind: 'character', id: characterId },
    actor: { source: 'hidden_roll' },
    target: { kind: 'dc', value: 12, visibility: 'public' }
  };
}

/** Creates an `srd5e-basic` campaign on the connection, which chooses it. */
async function createCampaign(tools: SessionToolRegistry) {
  return created.parse(
    await tools.execute('create_campaign', {
      systemId: PIN.systemModuleId,
      systemVersion: PIN.systemModuleVersion,
      name: 'Briarwood',
      playMode: 'solo'
    })
  ).campaign;
}

/**
 * A connection that created an `srd5e-basic` campaign, imported a fighter and opened its session.
 */
async function startPlaying() {
  const context = await openHostConnection();
  const { tools } = context;
  const campaign = await createCampaign(tools);
  const { characterId } = imported.parse(
    await tools.execute('import_character', { templateId: 'ironvale-fighter' })
  );
  const { session } = opened.parse(await tools.execute('open_session', {}));

  return { ...context, campaignId: campaign.id, characterId, sessionId: session.id };
}

function turnsOf({ storage }: HostConnectionContext, sessionId: string) {
  return storage.db.prepare('SELECT id, status FROM turns WHERE session_id = ?').all(sessionId);
}

describe('HostOwnerTools', () => {
  it.each(ownerToolInputs)(
    '%s needs an open session, as its TUI command does, and names open_session',
    async (name, input) => {
      const { tools } = await openHostConnection();
      await createCampaign(tools);

      await expect(tools.execute(name, input)).rejects.toThrow(
        'No session is open: call open_session first.'
      );
    }
  );

  it('lists a hidden check in the audit with its turn id, which explain_turn explains, and opens no turn to read', async () => {
    const context = await startPlaying();
    const { tools, sessionId, characterId } = context;

    await expect(tools.execute('get_owner_audit', {})).resolves.toEqual({ entries: [] });
    expect(turnsOf(context, sessionId)).toEqual([]);

    const check = await tools.execute('resolve_check', hiddenCheckOf(characterId));
    const result = await tools.execute('get_owner_audit', {});
    const turnId = defined(audit.parse(result).entries[0]?.turnId, 'the implicit turn');

    // The audit reveals the hidden roll, with the version of the algorithm that rolled it and the
    // turn the check ran in: the implicit turn its call opened.
    const expected = [
      expect.objectContaining({
        kind: 'resolution_resolved',
        payload: storedResolution(check),
        visibility: 'gm_hidden',
        turnId
      }),
      expect.objectContaining({
        kind: 'implicit_turn_opened',
        payload: { tool: 'resolve_check' },
        visibility: 'owner_audit',
        turnId
      })
    ];
    expect(result).toEqual({ entries: expected });
    const explanation = {
      turnId,
      sequence: 1,
      policyVersionId: 1,
      currentActivePolicyVersion: 1,
      playerInputEventId: null,
      gmResponseEventId: null,
      audit: expected
    };
    await expect(tools.execute('explain_turn', { turn: turnId })).resolves.toEqual({
      explanation
    });
    await expect(tools.execute('explain_turn', {})).resolves.toEqual({ explanation });
    await expect(tools.execute('explain_turn', { turn: 'turn-of-nobody' })).resolves.toEqual({
      explanation: null
    });
    // The reads ran in the turn in progress and left it in progress; no other turn opened.
    expect(turnsOf(context, sessionId)).toEqual([{ id: turnId, status: 'in_progress' }]);
  });

  it('lists every roll in the audit and the turn explanation, a public check too, but no other public event', async () => {
    const { tools, characterId } = await startPlaying();

    const check = await tools.execute('resolve_check', {
      ...hiddenCheckOf(characterId),
      actor: { source: 'rolled' }
    });
    const roll = await tools.execute('roll_dice', { notation: '1d8+3' });
    await tools.execute('update_scene_state', { title: 'The Gate' });
    const result = await tools.execute('get_owner_audit', {});
    const turnId = defined(audit.parse(result).entries[0]?.turnId, 'the implicit turn');

    const expected = [
      expect.objectContaining({ kind: 'dice_rolled', payload: storedDiceRoll(roll), turnId }),
      expect.objectContaining({
        kind: 'resolution_resolved',
        payload: storedResolution(check),
        visibility: 'public',
        turnId
      }),
      expect.objectContaining({ kind: 'implicit_turn_opened', turnId })
    ];
    expect(result).toEqual({ entries: expected });
    await expect(tools.execute('explain_turn', {})).resolves.toEqual({
      explanation: expect.objectContaining({ turnId, audit: expected })
    });
  });

  it('shows, diffs, drafts and activates the campaign policy, each change logged in no turn', async () => {
    const context = await startPlaying();
    const { tools, storage, sessionId } = context;

    // The policy by section, so each field shows the path set_campaign_policy takes for it.
    await expect(tools.execute('get_campaign_policy', {})).resolves.toEqual({
      schemaVersion: 1,
      version: 1,
      engine: { locale: 'en', showDcs: false, allowHiddenRolls: true },
      judgment: {
        rollDisposition: 'standard',
        failForward: 'off',
        informationGenerosity: 'medium',
        retreatSafetyValve: 'off',
        rewardCadence: 'standard'
      },
      tone: { narrationDensity: 'balanced', npcWarmth: 'neutral', kidSafetyLevel: 'standard' }
    });
    await expect(
      tools.execute('set_campaign_policy', { path: 'engine.showDcs', value: 'true' })
    ).resolves.toEqual({ version: 2 });
    await expect(
      tools.execute('diff_campaign_policy', { fromVersion: 1, toVersion: 2 })
    ).resolves.toEqual({ changes: [{ path: 'engine.showDcs', from: false, to: true }] });
    // A draft applies only once activated.
    await expect(tools.execute('get_campaign_policy', {})).resolves.toMatchObject({ version: 1 });
    await expect(tools.execute('activate_campaign_policy', { version: 2 })).resolves.toEqual({
      version: 2
    });
    await expect(tools.execute('get_campaign_policy', {})).resolves.toMatchObject({
      version: 2,
      engine: { showDcs: true }
    });
    // A path the policy lacks names the paths the tool takes, read from the policy schema.
    await expect(
      tools.execute('set_campaign_policy', { path: 'failForward', value: 'soft' })
    ).rejects.toThrow(
      'Invalid policy path: failForward; path is one of: engine.locale, engine.showDcs, ' +
        'engine.allowHiddenRolls, judgment.rollDisposition, judgment.failForward, ' +
        'judgment.informationGenerosity, judgment.retreatSafetyValve, judgment.rewardCadence, ' +
        'tone.narrationDensity, tone.npcWarmth, tone.kidSafetyLevel.'
    );
    await expect(
      tools.execute('set_campaign_policy', { path: 'version', value: '3' })
    ).rejects.toThrow('Policy path is read-only: version; path is one of: engine.locale,');
    // A path from the model never leaves the policy's own fields for a prototype.
    await expect(
      tools.execute('set_campaign_policy', { path: '__proto__.toString', value: 'polluted' })
    ).rejects.toThrow('Invalid policy path: __proto__.toString');
    expect(typeof Object.prototype.toString).toBe('function');

    // The owner changes the policy between turns: no implicit turn opens for it.
    expect(
      sessionEvents(storage, sessionId).map(({ kind, turnId, payload }) => [kind, turnId, payload])
    ).toEqual([
      [
        'policy_change',
        null,
        { changeKind: 'version_created', path: 'engine.showDcs', version: 2 }
      ],
      ['policy_change', null, { changeKind: 'version_activated', version: 2 }]
    ]);
    expect(turnsOf(context, sessionId)).toEqual([]);
  });

  it('refuses a value that is not YAML or that the policy schema refuses, naming the values the path takes', async () => {
    const { tools, storage, sessionId } = await startPlaying();

    // The domain's refusal reaches the model as it is: the path is fine, so the tool lists no
    // paths, and the parser's or the schema's error stays its cause.
    await expect(
      tools.execute('set_campaign_policy', { path: 'tone.npcWarmth', value: '{ warm' })
    ).rejects.toMatchObject({
      name: 'InvalidPolicyChangeError',
      message:
        'Invalid policy value for tone.npcWarmth: not valid YAML; value is one of: cold, neutral, ' +
        'warm',
      cause: expect.any(YAMLParseError)
    });
    await expect(
      tools.execute('set_campaign_policy', { path: 'engine.showDcs', value: 'sometimes' })
    ).rejects.toMatchObject({
      name: 'InvalidPolicyChangeError',
      message: 'Invalid policy value for engine.showDcs; value is true or false',
      cause: expect.any(z.ZodError)
    });
    await expect(tools.execute('get_campaign_policy', {})).resolves.toMatchObject({ version: 1 });
    expect(sessionEvents(storage, sessionId)).toEqual([]);
  });

  it('refuses a locale that is no single safe path segment, by a draft or an activation, changing nothing', async () => {
    const { tools, storage, sessionId, campaignId } = await startPlaying();

    // The path is fine, so the refusal names what a locale may hold and lists no paths.
    await expect(
      tools.execute('set_campaign_policy', { path: 'engine.locale', value: '../x' })
    ).rejects.toMatchObject({
      name: 'InvalidPolicyChangeError',
      message: `Invalid policy value for engine.locale; value is ${LOCALE_RULE}`,
      cause: expect.any(z.ZodError)
    });
    // A draft whose file the owner then edits by hand is refused when activated, naming the file.
    await expect(
      tools.execute('set_campaign_policy', { path: 'engine.locale', value: 'pl' })
    ).resolves.toEqual({ version: 2 });
    const draftFile = path.join(
      storage.dataDir,
      'campaigns',
      campaignId,
      'policy',
      'policy.v2.yaml'
    );
    const draft = await fs.readFile(draftFile, 'utf8');
    await fs.writeFile(draftFile, draft.replace('locale: pl', 'locale: ../outside'), 'utf8');

    await expect(tools.execute('activate_campaign_policy', { version: 2 })).rejects.toThrow(
      `Invalid policy file ${draftFile}: engine.locale: must be ${LOCALE_RULE}. Fix the file, ` +
        'then try again.'
    );
    await expect(tools.execute('get_campaign_policy', {})).resolves.toMatchObject({
      version: 1,
      engine: { locale: 'en' }
    });
    expect(sessionEvents(storage, sessionId).map(({ kind, payload }) => [kind, payload])).toEqual([
      ['policy_change', { changeKind: 'version_created', path: 'engine.locale', version: 2 }]
    ]);
  });

  it('lets the model raise the kid safety level but never lower it, by a draft or an activation', async () => {
    const { tools, storage, sessionId } = await startPlaying();
    const loweredFrom = (floor: string, level: string) =>
      `This change would lower the campaign's kid safety level from ${floor} to ${level}, ` +
      "which only the campaign's owner can do, in the terminal app (/policy) or in the " +
      "campaign's policy file.";

    await expect(
      tools.execute('set_campaign_policy', { path: 'tone.kidSafetyLevel', value: 'strict' })
    ).resolves.toEqual({ version: 2 });
    await expect(tools.execute('activate_campaign_policy', { version: 2 })).resolves.toEqual({
      version: 2
    });

    // Neither a draft below the active level nor the earlier version, at standard, gets through.
    await expect(
      tools.execute('set_campaign_policy', { path: 'tone.kidSafetyLevel', value: 'standard' })
    ).rejects.toThrow(loweredFrom('strict', 'standard'));
    await expect(
      tools.execute('set_campaign_policy', { path: 'tone.kidSafetyLevel', value: 'cautious' })
    ).rejects.toThrow(loweredFrom('strict', 'cautious'));
    // The floor checks the policy a change makes, so setting the whole section lowers nothing.
    await expect(
      tools.execute('set_campaign_policy', {
        path: 'tone',
        value: '{ narrationDensity: balanced, npcWarmth: neutral, kidSafetyLevel: standard }'
      })
    ).rejects.toThrow(loweredFrom('strict', 'standard'));
    await expect(tools.execute('activate_campaign_policy', { version: 1 })).rejects.toThrow(
      loweredFrom('strict', 'standard')
    );
    await expect(tools.execute('get_campaign_policy', {})).resolves.toMatchObject({
      version: 2,
      tone: { kidSafetyLevel: 'strict' }
    });
    expect(sessionEvents(storage, sessionId).map(({ kind, payload }) => [kind, payload])).toEqual([
      ['policy_change', { changeKind: 'version_created', path: 'tone.kidSafetyLevel', version: 2 }],
      ['policy_change', { changeKind: 'version_activated', version: 2 }]
    ]);
  });

  it("exports the first character's YAML and reloads it, in a turn as every host character write", async () => {
    const { tools, storage, sessionId, characterId } = await startPlaying();

    const exported = z
      .object({ characterId: z.string(), filePath: z.string() })
      .parse(await tools.execute('export_first_character', {}));
    expect(exported.characterId).toBe(characterId);
    await expect(fs.readFile(exported.filePath, 'utf8')).resolves.toContain('Rowan Ironvale');
    await expect(tools.execute('reload_first_character', {})).resolves.toEqual({
      characterId,
      displayName: 'Rowan Ironvale',
      itemsMovedToCarried: [],
      removedPreparedPowers: []
    });

    const events = sessionEvents(storage, sessionId);
    const turnId = defined(events[0]?.turnId, 'the implicit turn');
    expect(events.map(({ kind, turnId: eventTurn }) => [kind, eventTurn])).toEqual([
      ['implicit_turn_opened', turnId],
      ['character_exported', turnId],
      ['character_reloaded', turnId],
      ['character_state_reconciled', turnId]
    ]);
    expect(events[0]?.payload).toEqual({ tool: 'export_first_character' });
  });

  it('refuses the owner tools once the session ended elsewhere, policy changes too, and drops the session', async () => {
    for (const [name, input] of [
      ['get_owner_audit', {}],
      ['set_campaign_policy', { path: 'engine.showDcs', value: 'true' }]
    ] as const) {
      const { tools, commandBus, campaignId, sessionId } = await startPlaying();
      await commandBus.execute(new EndSessionCommand({ campaignId, system: PIN, sessionId }));

      await expect(tools.execute(name, input), name).rejects.toThrow(
        `Session ${sessionId} has ended: call open_session to open the campaign's next session.`
      );
      await expect(tools.execute('get_play_status', {})).resolves.toMatchObject({ session: null });
    }
  });
});

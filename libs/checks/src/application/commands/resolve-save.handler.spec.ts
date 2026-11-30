import { afterEach, describe, expect, it } from 'vitest';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksSession } from '../../testing/checks-systems';
import type { CheckProfile, CheckSubject, SaveResolutionRequest } from '../../domain/check.types';
import { SaveResolvedEvent } from '../../domain/events/save-resolved.event';
import { ResolveSaveCommand } from './resolve-save.command';
import { ResolveSaveHandler } from './resolve-save.handler';

afterEach(closeChecks);

const dexSave: CheckProfile = {
  id: 'dex_save',
  kind: 'save',
  modifier: {
    terms: [{ label: 'Dex save', source: 'derived_cache', scope: 'actor', path: '/dex' }]
  }
};
const abilitySave: CheckProfile = {
  id: 'saving_throw',
  kind: 'save',
  parameters: [{ name: 'ability', kind: 'enum', values: ['dexterity', 'wisdom'] }],
  modifier: {
    terms: [
      { label: 'Save total', source: 'derived_cache', scope: 'actor', path: '/saves/{ability}' }
    ]
  }
};
const hero: CheckSubject = {
  moduleSheet: {},
  derivedCache: { dex: 3, saves: { dexterity: 3, wisdom: -1 } }
};

function saveRequest(targetVisibility: 'public' | 'hidden'): SaveResolutionRequest {
  return {
    profileId: 'dex_save',
    actorSubject: { kind: 'character', id: 'pc-1' },
    actor: { source: 'rolled' },
    target: { kind: 'dc', value: 10, visibility: targetVisibility }
  };
}

/** The save of `hero`, whose rolls draw 11, a natural 9 on a d20. */
function openSaves() {
  return openChecks(
    [dexSave, abilitySave],
    (subject) => (subject.id === 'pc-1' ? hero : null),
    [11]
  );
}

describe('ResolveSaveHandler', () => {
  it("resolves the save, logs it in the session's turn, then publishes SaveResolvedEvent", async () => {
    const { moduleRef, eventLog, published } = await openSaves();

    const result = await moduleRef
      .get(ResolveSaveHandler)
      .execute(new ResolveSaveCommand(checksSession, saveRequest('public')));

    expect(result).toMatchObject({
      kind: 'save',
      profileId: 'dex_save',
      rolls: [{ seed: 11, naturalD20: 9 }],
      total: 12
    });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'resolution_resolved',
        payload: result,
        visibility: 'public',
        turn: { turnId: 'turn-1', policyVersionId: 1 }
      }
    ]);
    expect(published).toEqual([new SaveResolvedEvent('session-1', result)]);
  });

  it('logs a resolution against a hidden target with hidden visibility', async () => {
    const { commandBus, eventLog } = await openSaves();

    const result = await commandBus.execute(
      new ResolveSaveCommand(checksSession, saveRequest('hidden'))
    );

    expect(result.rollVisibility).toBe('public');
    expect(eventLog.events.map((event) => event.visibility)).toEqual(['gm_hidden']);
  });

  it("reads the save at the request's profile arguments and records them in the result", async () => {
    const { commandBus, eventLog } = await openSaves();

    const result = await commandBus.execute(
      new ResolveSaveCommand(checksSession, {
        ...saveRequest('public'),
        profileId: 'saving_throw',
        profileArguments: { ability: 'wisdom' }
      })
    );

    expect(result).toMatchObject({
      profileId: 'saving_throw',
      profileArguments: { ability: 'wisdom' },
      modifiers: [{ label: 'Save total', value: -1, source: 'derived_cache' }]
    });
    expect(eventLog.events.map((event) => event.payload)).toEqual([result]);
  });

  it('refuses a missing, unknown or invalid argument, and logs nothing', async () => {
    const { commandBus, eventLog, published } = await openSaves();
    const save = (profileArguments?: Record<string, string>) =>
      commandBus.execute(
        new ResolveSaveCommand(checksSession, {
          ...saveRequest('public'),
          profileId: 'saving_throw',
          ...(profileArguments ? { profileArguments } : {})
        })
      );

    await expect(save()).rejects.toThrow(
      'Resolution profile saving_throw needs profileArguments.ability: one of dexterity, wisdom'
    );
    await expect(save({ ability: 'wisdom', skill: 'stealth' })).rejects.toThrow(
      'Resolution profile saving_throw has no parameter "skill"; it takes profileArguments ability'
    );
    await expect(save({ ability: 'charisma' })).rejects.toThrow(
      'Resolution profile saving_throw cannot take "charisma" for profileArguments.ability: one of dexterity, wisdom'
    );
    expect(eventLog.events).toEqual([]);
    expect(published).toEqual([]);
  });

  it('refuses an argument before it looks up the subject', async () => {
    const { commandBus } = await openSaves();

    await expect(
      commandBus.execute(
        new ResolveSaveCommand(checksSession, {
          ...saveRequest('public'),
          actorSubject: { kind: 'character', id: 'nobody' },
          profileArguments: { ability: 'wisdom' }
        })
      )
    ).rejects.toThrow('Resolution profile dex_save has no parameter "ability"');
  });
});

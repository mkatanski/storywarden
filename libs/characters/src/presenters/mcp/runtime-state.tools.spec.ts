import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { defined, expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { RuntimeStateTools, type RuntimeStateToolsDeps } from './runtime-state.tools';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const subjectSchema = z.object({ kind: z.string(), id: z.string() });

const runtimeStateSchema = z.object({
  subject: subjectSchema,
  resources: z.array(z.object({ resourceId: z.string(), subject: subjectSchema })),
  effects: z.array(
    z.object({ id: z.string(), subject: subjectSchema, exclusiveSlotKey: z.string().optional() })
  )
});

const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The runtime-state tools over seeded runtime state. */
function setupSeeded() {
  const seed = seedRuntimeState();
  const tools = new RuntimeStateTools({
    session: () => seed.session,
    characterScope: seed.characterScope,
    transaction: seed.transaction,
    eventLog: seed.eventLog,
    resourceStateService: seed.resourceStateService,
    effectStateService: seed.effectStateService
  });

  return { ...seed, registry: createToolRegistry([tools]) };
}

function fakeResourceStateService(): RuntimeStateToolsDeps['resourceStateService'] {
  return {
    listResources: notStubbed('resourceStateService.listResources'),
    restoreResource: notStubbed('resourceStateService.restoreResource'),
    setResourceValue: notStubbed('resourceStateService.setResourceValue'),
    spendResource: notStubbed('resourceStateService.spendResource')
  };
}

/** The runtime-state tools over fakes whose every method throws until `overrides` replaces it. */
function setupFake(overrides: Partial<RuntimeStateToolsDeps> = {}) {
  const tools = new RuntimeStateTools({
    session: () => fakeSession,
    characterScope: { require: notStubbed('characterScope.require') },
    transaction: new PassThroughTransactionRunner(),
    eventLog: createFakeEventLog(),
    resourceStateService: fakeResourceStateService(),
    effectStateService: { listEffects: notStubbed('effectStateService.listEffects') },
    ...overrides
  });

  return { registry: createToolRegistry([tools]) };
}

describe('runtime state tools', () => {
  it('registers its tools in declaration order', () => {
    const { registry } = setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'get_character_runtime_state',
      'spend_resource',
      'restore_resource',
      'set_resource_value'
    ]);
  });

  it('returns live resources and effects for one character', async () => {
    const { registry } = setupSeeded();

    const state = runtimeStateSchema.parse(
      await registry.execute('get_character_runtime_state', { characterId: ' pc_1 ' })
    );

    expect(state.subject).toEqual(pcSubject);
    expect(state.resources).toEqual([
      expect.objectContaining({ resourceId: 'stamina', subject: pcSubject })
    ]);
    expect(state.effects.every((effect) => effect.subject.id === 'pc_1')).toBe(true);
    expect(state.effects.map((effect) => effect.id).sort()).toEqual([
      'fx_hidden',
      'fx_public',
      'fx_recovery'
    ]);
  });

  it('omits exclusiveSlotKey for effects without an exclusive slot', async () => {
    const { registry } = setupSeeded();

    const state = runtimeStateSchema.parse(
      await registry.execute('get_character_runtime_state', { characterId: 'pc_1' })
    );
    const slotlessEffect = defined(state.effects.find((effect) => effect.id === 'fx_public'));

    expect('exclusiveSlotKey' in slotlessEffect).toBe(false);
  });

  it('spends, restores, and sets a resource with resource_state_changed events', async () => {
    const { registry, eventLog, sessionId } = setupSeeded();

    await expect(
      registry.execute('restore_resource', {
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 3,
        reasonCode: ' second_wind '
      })
    ).resolves.toMatchObject({
      subject: pcSubject,
      changeKind: 'restored',
      before: { currentValue: 2, maxValue: 6 },
      after: { currentValue: 5, maxValue: 6 },
      reasonCode: 'second_wind'
    });
    await expect(
      registry.execute('spend_resource', {
        characterId: 'pc_1',
        resourceId: ' stamina ',
        amount: 1,
        reasonCode: 'dash'
      })
    ).resolves.toMatchObject({ changeKind: 'spent', after: { currentValue: 4, maxValue: 6 } });
    await expect(
      registry.execute('set_resource_value', {
        characterId: 'pc_1',
        resourceId: 'stamina',
        value: 0,
        reasonCode: 'exhausted'
      })
    ).resolves.toMatchObject({ changeKind: 'set', after: { currentValue: 0, maxValue: 6 } });

    expect(eventLog.listRecent(sessionId, 3)).toEqual([
      expect.objectContaining({
        kind: 'resource_state_changed',
        visibility: 'public',
        payload: {
          subject: pcSubject,
          resourceId: 'stamina',
          changeKind: 'set',
          before: { currentValue: 4, maxValue: 6 },
          after: { currentValue: 0, maxValue: 6 },
          reasonCode: 'exhausted',
          source: 'runtime_tool'
        }
      }),
      expect.objectContaining({ payload: expect.objectContaining({ changeKind: 'spent' }) }),
      expect.objectContaining({ payload: expect.objectContaining({ changeKind: 'restored' }) })
    ]);
  });

  it('rejects characters outside the campaign scope', async () => {
    const { registry, eventLog, sessionId } = setupSeeded();

    await expect(
      registry.execute('spend_resource', {
        characterId: 'pc_2',
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'dash'
      })
    ).rejects.toThrow('Character not found: pc_2');
    expect(eventLog.listRecent(sessionId)).toEqual([]);
  });

  it('rejects a whitespace-only reasonCode before calling the resource service', async () => {
    const spendResource = vi.fn();
    const { registry } = setupFake({
      resourceStateService: { ...fakeResourceStateService(), spendResource }
    });

    await expect(
      registry.execute('spend_resource', {
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 1,
        reasonCode: '   '
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool spend_resource: /);
    await expect(
      registry.execute('spend_resource', {
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: '1',
        reasonCode: 'dash'
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool spend_resource: /);
    expect(spendResource).not.toHaveBeenCalled();
  });
});

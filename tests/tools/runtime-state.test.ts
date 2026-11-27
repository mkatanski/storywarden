import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import type { ToolContext } from '#tools/context.js';
import { createToolRegistry } from '#tools/registry.js';
import { RuntimeStateTools } from '#tools/runtime-state.js';
import { createFakeToolContext } from './support/fake-tool-context.js';
import { seedToolContext } from './support/seed-tool-context.js';

const subjectSchema = z.object({ kind: z.string(), id: z.string() });

const runtimeStateSchema = z.object({
  subject: subjectSchema,
  resources: z.array(z.object({ resourceId: z.string(), subject: subjectSchema })),
  effects: z.array(
    z.object({ id: z.string(), subject: subjectSchema, exclusiveSlotKey: z.string().optional() })
  )
});

const pcSubject = { kind: 'character', id: 'pc_1' } as const;

/** The runtime-state tools over the services of a seeded or fake tool context. */
function buildRuntimeStateTools(ctx: ToolContext): RuntimeStateTools {
  return new RuntimeStateTools({
    campaignId: ctx.campaignId,
    systemModuleId: ctx.systemModuleId,
    systemModuleVersion: ctx.systemModuleVersion,
    characters: ctx.characters,
    sessionId: ctx.sessionId,
    transaction: ctx.transaction,
    eventLog: ctx.eventLog,
    getEventMetadata: ctx.getEventMetadata,
    resourceStateService: ctx.resourceStateService,
    effectStateService: ctx.effectStateService
  });
}

describe('runtime state tools', () => {
  it('registers its tools in declaration order', () => {
    const registry = createToolRegistry([buildRuntimeStateTools(createFakeToolContext())]);

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'get_character_runtime_state',
      'spend_resource',
      'restore_resource',
      'set_resource_value'
    ]);
  });

  it('returns live resources and effects for one character', async () => {
    const { ctx } = seedToolContext();
    const registry = createToolRegistry([buildRuntimeStateTools(ctx)]);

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
    const { ctx } = seedToolContext();
    const registry = createToolRegistry([buildRuntimeStateTools(ctx)]);

    const state = runtimeStateSchema.parse(
      await registry.execute('get_character_runtime_state', { characterId: 'pc_1' })
    );
    const slotlessEffect = defined(state.effects.find((effect) => effect.id === 'fx_public'));

    expect('exclusiveSlotKey' in slotlessEffect).toBe(false);
  });

  it('spends, restores, and sets a resource with resource_state_changed events', async () => {
    const { ctx, eventLog, sessionId } = seedToolContext();
    const registry = createToolRegistry([buildRuntimeStateTools(ctx)]);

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
    const { ctx, eventLog, sessionId } = seedToolContext();
    const registry = createToolRegistry([buildRuntimeStateTools(ctx)]);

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
    const ctx = createFakeToolContext();
    const registry = createToolRegistry([
      buildRuntimeStateTools({
        ...ctx,
        resourceStateService: { ...ctx.resourceStateService, spendResource }
      })
    ]);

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

  it('supports subject-aware resource mutations for encounter entities with the same payload shape', () => {
    const { ctx, eventLog, resourceRepo, sessionId } = seedToolContext();
    const subject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

    resourceRepo.upsert({
      subject,
      resourceId: 'stamina',
      currentValue: 3,
      maxValue: 6,
      visibility: 'public'
    });

    expect(
      buildRuntimeStateTools(ctx).spendSubjectResource({
        subject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'bite'
      })
    ).toEqual(
      expect.objectContaining({
        subject,
        resourceId: 'stamina',
        after: { currentValue: 2, maxValue: 6 }
      })
    );

    const event = defined(eventLog.listRecent(sessionId, 1)[0]);

    expect(event).toEqual(
      expect.objectContaining({
        kind: 'resource_state_changed',
        payload: expect.objectContaining({
          subject,
          resourceId: 'stamina',
          changeKind: 'spent',
          reasonCode: 'bite'
        })
      })
    );
    expect(event.payload).not.toHaveProperty('characterId');
  });
});

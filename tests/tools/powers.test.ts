import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { PowerTools } from '#tools/powers.js';
import { createToolRegistry } from '#tools/registry.js';
import { createFakeToolContext } from './support/fake-tool-context.js';
import { seedToolContext } from './support/seed-tool-context.js';

describe('power tools', () => {
  it('registers its tools in declaration order', () => {
    const registry = createToolRegistry([new PowerTools(createFakeToolContext())]);

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'list_power_state',
      'prepare_power',
      'unprepare_power'
    ]);
  });

  it('prepares, lists, and unprepares powers with audit events and projection refreshes', async () => {
    const refreshCharacterProjection = vi.fn(() => null);
    const owner = { kind: 'character', id: 'pc_1' };
    const powerRef = { kind: 'spell', id: 'bless' };
    const { ctx, eventLog, sessionId } = seedToolContext(
      { refreshCharacterProjection },
      { grantedPowerRefs: [powerRef] }
    );
    const registry = createToolRegistry([new PowerTools(ctx)]);

    await expect(registry.execute('prepare_power', { owner, powerRef })).resolves.toMatchObject({
      owner,
      powerRef
    });
    await expect(registry.execute('list_power_state', { owner })).resolves.toEqual({
      granted: [expect.objectContaining({ owner, powerRef })],
      prepared: [expect.objectContaining({ owner, powerRef })]
    });
    await expect(
      registry.execute('unprepare_power', { owner, powerRef: { kind: ' spell ', id: ' bless ' } })
    ).resolves.toEqual({ ok: true });
    await expect(registry.execute('list_power_state', { owner })).resolves.toEqual({
      granted: [expect.objectContaining({ owner, powerRef })],
      prepared: []
    });

    expect(refreshCharacterProjection.mock.calls).toEqual([
      [{ characterId: 'pc_1', reason: 'power_prepared' }],
      [{ characterId: 'pc_1', reason: 'power_unprepared' }]
    ]);
    expect(eventLog.listRecent(sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'power_unprepared',
        payload: { owner, powerRef },
        visibility: 'public'
      }),
      expect.objectContaining({
        kind: 'power_prepared',
        payload: { owner, powerRef },
        visibility: 'public'
      })
    ]);
  });

  it('rejects encounter-entity owners', async () => {
    const { ctx } = seedToolContext();
    const registry = createToolRegistry([new PowerTools(ctx)]);

    await expect(
      registry.execute('list_power_state', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects a whitespace-only power ref id before calling the collection service', async () => {
    const preparePower = vi.fn();
    // A plain fake: spreading the seeded context's service, a class instance, would drop its methods.
    const ctx = createFakeToolContext();
    const registry = createToolRegistry([
      new PowerTools({
        ...ctx,
        ownedRuntimeCollections: { ...ctx.ownedRuntimeCollections, preparePower }
      })
    ]);

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: 'pc_1' },
        powerRef: { kind: 'spell', id: '  ' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool prepare_power: /);
    expect(preparePower).not.toHaveBeenCalled();
  });
});

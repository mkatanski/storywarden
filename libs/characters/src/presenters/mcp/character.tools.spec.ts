import { describe, it, vi } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { fakeStoredCharacter } from '../../testing/fake-stored-character';
import { CharacterScope } from '../../application/characters/character-scope';
import { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import { CharacterTools, type CharacterToolsDeps } from './character.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const scopedCharacter = fakeStoredCharacter({
  id: 'pc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
});

const characterRecords = new Map([
  [scopedCharacter.id, scopedCharacter],
  ['pc-x', { ...scopedCharacter, id: 'pc-x', campaignId: 'campaign-2' }]
]);

const reconciliation = {
  trigger: 'reloaded' as const,
  initializedResources: ['stamina'],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

// The real character scope of campaign-1, over the records above.
const characterScope = new CharacterScope(
  {
    get: (id) => characterRecords.get(id) ?? null,
    listByCampaign: notStubbed('characters.listByCampaign'),
    listSummaries: notStubbed('characters.listSummaries')
  },
  { campaignId: 'campaign-1', systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
);

function setup(overrides: Partial<CharacterToolsDeps> = {}) {
  const exportCharacter = vi.fn(({ characterId }: { characterId: string }) => ({
    filePath: `/tmp/campaign-1/${characterId}.yaml`
  }));
  const reloadCharacter = vi.fn(() => ({ reconciliation }));
  const eventLog = createFakeEventLog();
  const tools = new CharacterTools({
    campaignId: 'campaign-1',
    transaction: new PassThroughTransactionRunner(),
    characterScope,
    characterService: { exportCharacter, reloadCharacter },
    reconciliationRecorder: new CharacterReconciliationRecorder({
      sessionId: 'session-1',
      getEventMetadata: () => undefined,
      eventLog,
      resources: {
        get: (subject, resourceId) => ({
          subject,
          resourceId,
          currentValue: 3,
          maxValue: 3,
          visibility: 'gm_hidden',
          createdAt: '2026-11-26T00:00:00.000Z',
          updatedAt: '2026-11-26T00:00:00.000Z'
        })
      }
    }),
    ...overrides
  });

  return {
    eventLog,
    exportCharacter,
    reloadCharacter,
    registry: createToolRegistry([tools])
  };
}

describe('character tools', () => {
  it('registers its tools in declaration order', () => {
    expect(setup().registry.tools.map((tool) => tool.name)).toEqual([
      'list_characters',
      'export_character_yaml',
      'reload_character_yaml'
    ]);
  });

  it('lists scoped character summaries wrapped in characters', async () => {
    const summaries = [{ id: 'pc-1', kind: 'player', displayName: 'Nim', summary: ['Scout'] }];
    const { registry } = setup({
      characterScope: {
        listSummaries: () => summaries,
        require: notStubbed('characterScope.require')
      }
    });

    await expect(registry.execute('list_characters', {})).resolves.toEqual({
      characters: summaries
    });
  });

  it('exports a scoped character for the active campaign', async () => {
    const { registry, exportCharacter } = setup();

    await expect(
      registry.execute('export_character_yaml', { characterId: ' pc-1 ' })
    ).resolves.toEqual({ filePath: '/tmp/campaign-1/pc-1.yaml' });
    expect(exportCharacter).toHaveBeenCalledWith({ campaignId: 'campaign-1', characterId: 'pc-1' });
  });

  it('rejects out-of-scope characters for export and reload', async () => {
    const { registry, exportCharacter, reloadCharacter } = setup();

    await expect(
      registry.execute('export_character_yaml', { characterId: 'pc-x' })
    ).rejects.toThrow('Character not found: pc-x');
    await expect(
      registry.execute('reload_character_yaml', { characterId: 'pc-x' })
    ).rejects.toThrow('Character not found: pc-x');
    expect(exportCharacter).not.toHaveBeenCalled();
    expect(reloadCharacter).not.toHaveBeenCalled();
  });

  it('appends character_state_reconciled when reload changes runtime state', async () => {
    const transaction = new PassThroughTransactionRunner();
    const run = vi.spyOn(transaction, 'run');
    const { eventLog, registry, reloadCharacter } = setup({ transaction });

    await expect(
      registry.execute('reload_character_yaml', { characterId: 'pc-1' })
    ).resolves.toEqual({ ok: true });
    expect(run).toHaveBeenCalledTimes(1);
    expect(reloadCharacter).toHaveBeenCalledWith({ campaignId: 'campaign-1', characterId: 'pc-1' });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'character_state_reconciled',
        payload: { characterId: 'pc-1', ...reconciliation },
        visibility: 'gm_hidden',
        metadata: undefined
      }
    ]);
  });

  it('rejects a whitespace-only character id before calling the character service', async () => {
    const { registry, exportCharacter } = setup();

    await expect(registry.execute('export_character_yaml', { characterId: '  ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool export_character_yaml: /
    );
    expect(exportCharacter).not.toHaveBeenCalled();
  });
});

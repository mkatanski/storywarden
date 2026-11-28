import { describe, it, vi } from 'vitest';
import type { CampaignContext, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { fakeStoredCharacter } from '../../testing/fake-stored-character';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { CharacterScope } from '../../application/characters/character-scope';
import type { ReloadCharacterResult } from '../../application/characters/character-service/types';
import { CharacterRepository } from '../../application/ports/character.repository';
import { RuntimeSubjectResourceRepository } from '../../application/ports/runtime-subject-resource.repository';
import { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../domain/character.types';
import type { RuntimeSubjectResourceStateRow } from '../../domain/runtime-subject-state.types';
import { CharacterTools } from './character.tools';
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

/** The stored characters above; the character scope reads nothing else. */
class RecordedCharacters extends CharacterRepository {
  override get(id: string): StoredRuntimeCharacter | null {
    return characterRecords.get(id) ?? null;
  }

  override upsert(): void {
    notStubbed('characters.upsert')();
  }

  override listByCampaign(): CharacterIdRow[] {
    return notStubbed('characters.listByCampaign')();
  }

  override listSummaries(): CharacterSummary[] {
    return notStubbed('characters.listSummaries')();
  }
}

/** Every resource a reconciliation names is hidden from the player. */
class HiddenResources extends RuntimeSubjectResourceRepository {
  override get(subject: RuntimeSubjectRef, resourceId: string): RuntimeSubjectResourceStateRow {
    return {
      subject,
      resourceId,
      currentValue: 3,
      maxValue: 3,
      visibility: 'gm_hidden',
      createdAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z'
    };
  }

  override upsert(): void {
    notStubbed('resources.upsert')();
  }

  override listBySubject(): RuntimeSubjectResourceStateRow[] {
    return notStubbed('resources.listBySubject')();
  }

  override deleteBySubject(): void {
    notStubbed('resources.deleteBySubject')();
  }
}

// The session of campaign-1, which the character scope over the records above serves.
const session = charactersSession(charactersCampaign('campaign-1'), 'session-1');

/**
 * The character tools over the real character scope on the records above, and a real character
 * service whose YAML export and reload write no files: the spec replaces both.
 */
function setup() {
  const characterScope = new CharacterScope(new RecordedCharacters());
  const { characterService } = seedRuntimeState();
  const exportCharacter = vi
    .spyOn(characterService, 'exportCharacter')
    .mockImplementation((_campaign: CampaignContext, { characterId }: { characterId: string }) => ({
      filePath: `/tmp/campaign-1/${characterId}.yaml`
    }));
  const reloadCharacter = vi
    .spyOn(characterService, 'reloadCharacter')
    .mockImplementation((): ReloadCharacterResult => ({
      reconciliation,
      collectionReconciliation: { illegalAssignments: [], removedPreparedPowers: [] }
    }));
  const eventLog = createFakeEventLog();
  const transaction = new PassThroughTransactionRunner();
  const tools = new CharacterTools(
    characterScope,
    characterService,
    new CharacterReconciliationRecorder(eventLog, new HiddenResources()),
    transaction
  );

  return {
    characterScope,
    transaction,
    eventLog,
    exportCharacter,
    reloadCharacter,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(session)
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
    const summaries: CharacterSummary[] = [
      { id: 'pc-1', kind: 'player', displayName: 'Nim', summary: ['Scout'] }
    ];
    const { registry, characterScope } = setup();

    vi.spyOn(characterScope, 'listSummaries').mockReturnValue(summaries);
    vi.spyOn(characterScope, 'require').mockImplementation(notStubbed('characterScope.require'));

    await expect(registry.execute('list_characters', {})).resolves.toEqual({
      characters: summaries
    });
  });

  it('exports a scoped character for the active campaign', async () => {
    const { registry, exportCharacter } = setup();

    await expect(
      registry.execute('export_character_yaml', { characterId: ' pc-1 ' })
    ).resolves.toEqual({ filePath: '/tmp/campaign-1/pc-1.yaml' });
    expect(exportCharacter).toHaveBeenCalledWith(session, { characterId: 'pc-1' });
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
    const { eventLog, registry, reloadCharacter, transaction } = setup();
    const run = vi.spyOn(transaction, 'run');

    await expect(
      registry.execute('reload_character_yaml', { characterId: 'pc-1' })
    ).resolves.toEqual({ ok: true });
    expect(run).toHaveBeenCalledTimes(1);
    expect(reloadCharacter).toHaveBeenCalledWith(session, { characterId: 'pc-1' });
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

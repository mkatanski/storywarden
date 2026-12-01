import { afterEach, describe, it, vi } from 'vitest';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { fakeStoredCharacter } from '../../testing/fake-stored-character';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { CharacterScope } from '../../application/characters/character-scope';
import type { CharacterReload } from '../../application/characters/campaign-sheets';
import { CharacterRepository } from '../../application/ports/character.repository';
import { RuntimeSubjectResourceRepository } from '../../application/ports/runtime-subject-resource.repository';
import { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../../domain/character.types';
import type { RuntimeSubjectResourceStateRow } from '../../domain/runtime-subject-state.types';
import { Character } from '../../domain/character';
import { OwnedCollection } from '../../domain/owned-collection';
import { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { CharacterTools } from './character.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

afterEach(closeCharacters);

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
 * The character tools over their handlers, on the real character scope over the records above, and
 * real campaign sheets whose YAML export and reload write no files: the spec replaces both.
 */
async function setup() {
  const characterScope = new CharacterScope(new RecordedCharacters());
  const seed = seedRuntimeState();
  const { campaignSheets } = seed.providers;
  const exportCharacter = vi
    .spyOn(campaignSheets, 'export')
    .mockImplementation((_campaign, characterId) => ({
      filePath: `/tmp/campaign-1/${characterId}.yaml`
    }));
  const reloadCharacter = vi
    .spyOn(campaignSheets, 'reload')
    .mockImplementation((_campaign, characterId): CharacterReload => ({
      reconciliation,
      collectionReconciliation: { itemsMovedToCarried: [], removedPreparedPowers: [] },
      character: Character.restore(scopedCharacter),
      collection: OwnedCollection.restore({ kind: 'character', id: characterId }, [], []),
      state: RuntimeSubjectState.restore({ kind: 'character', id: characterId }, [], [])
    }));
  const eventLog = createFakeEventLog();
  const transaction = new PassThroughTransactionRunner();
  const { moduleRef } = await openCharacters({
    providers: {
      ...seed.providers,
      characterScope,
      reconciliationRecorder: new CharacterReconciliationRecorder(eventLog, new HiddenResources())
    },
    systems: seed.systems,
    rulesLookups: seed.rulesLookups,
    eventLog,
    transaction
  });

  return {
    characterScope,
    transaction,
    eventLog,
    exportCharacter,
    reloadCharacter,
    registry: createToolRegistry([moduleRef.get(CharacterTools)], {
      turnContextAvailable: true
    }).bind(session)
  };
}

describe('character tools', () => {
  it('registers its tools in declaration order', async () => {
    expect((await setup()).registry.tools.map((tool) => tool.name)).toEqual([
      'list_characters',
      'export_character_yaml',
      'reload_character_yaml'
    ]);
  });

  it('lists scoped character summaries wrapped in characters', async () => {
    const summaries: CharacterSummary[] = [
      { id: 'pc-1', kind: 'player', displayName: 'Nim', summary: ['Scout'] }
    ];
    const { registry, characterScope } = await setup();

    vi.spyOn(characterScope, 'listSummaries').mockReturnValue(summaries);
    vi.spyOn(characterScope, 'require').mockImplementation(notStubbed('characterScope.require'));

    await expect(registry.execute('list_characters', {})).resolves.toEqual({
      characters: summaries
    });
  });

  it('exports a scoped character for the active campaign', async () => {
    const { registry, exportCharacter } = await setup();

    await expect(
      registry.execute('export_character_yaml', { characterId: ' pc-1 ' })
    ).resolves.toEqual({ filePath: '/tmp/campaign-1/pc-1.yaml' });
    expect(exportCharacter).toHaveBeenCalledWith(session, 'pc-1');
  });

  it('rejects out-of-scope characters for export and reload', async () => {
    const { registry, exportCharacter, reloadCharacter } = await setup();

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
    const { eventLog, registry, reloadCharacter, transaction } = await setup();
    const run = vi.spyOn(transaction, 'run');

    await expect(
      registry.execute('reload_character_yaml', { characterId: 'pc-1' })
    ).resolves.toEqual({ ok: true, itemsMovedToCarried: [], removedPreparedPowers: [] });
    expect(run).toHaveBeenCalledTimes(1);
    expect(reloadCharacter).toHaveBeenCalledWith(session, 'pc-1');
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'character_state_reconciled',
        payload: { characterId: 'pc-1', ...reconciliation },
        visibility: 'gm_hidden',
        turn: undefined
      }
    ]);
  });

  it("hands the GM what the reload changed in the character's owned collection, and logs it", async () => {
    const { eventLog, registry, reloadCharacter } = await setup();
    const collectionReconciliation = {
      itemsMovedToCarried: [
        {
          itemInstanceId: 'item-1',
          itemRef: { kind: 'item', id: 'chain_mail' },
          from: { location: 'equipped' as const, assignmentKey: 'armor' },
          reason: 'one suit of armor at a time'
        }
      ],
      removedPreparedPowers: [{ powerRef: { kind: 'spell', id: 'aid' }, reason: 'level 2' }]
    };
    reloadCharacter.mockImplementationOnce((_campaign, characterId) => ({
      reconciliation,
      collectionReconciliation,
      character: Character.restore(scopedCharacter),
      collection: OwnedCollection.restore({ kind: 'character', id: characterId }, [], []),
      state: RuntimeSubjectState.restore({ kind: 'character', id: characterId }, [], [])
    }));

    await expect(
      registry.execute('reload_character_yaml', { characterId: 'pc-1' })
    ).resolves.toEqual({ ok: true, ...collectionReconciliation });
    expect(eventLog.events.map((event) => event.kind)).toEqual([
      'owned_collection_reconciled',
      'character_state_reconciled'
    ]);
  });

  it('rejects a whitespace-only character id before exporting', async () => {
    const { registry, exportCharacter } = await setup();

    await expect(registry.execute('export_character_yaml', { characterId: '  ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool export_character_yaml: /
    );
    expect(exportCharacter).not.toHaveBeenCalled();
  });
});

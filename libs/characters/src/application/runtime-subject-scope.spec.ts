import { describe, it } from 'vitest';
import { expect, notStubbed } from '@storywarden/shared/testing';
import { charactersCampaign, charactersSession } from '../testing/characters-contexts';
import { fakeStoredCharacter } from '../testing/fake-stored-character';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../domain/character.types';
import type { EncounterEntity } from '../domain/encounter-entity';
import { EncounterEntityRemovedError } from '../domain/encounter-entity-removed.error';
import type { InstantiatedEncounterEntity } from '../domain/encounter-entity.types';
import { CharacterScope } from './characters/character-scope';
import { EncounterEntityScope } from './encounter-entities/encounter-entity-scope';
import { CharacterRepository } from './ports/character.repository';
import { EncounterEntityRepository } from './ports/encounter-entity.repository';
import { SessionEncounters, type StartedEncounter } from './ports/session-encounters.port';
import { RuntimeSubjectScope } from './runtime-subject-scope';

const scopedCharacter = fakeStoredCharacter({
  id: 'pc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0'
});

// Oldest first: `pc-1` and `pc-2` are in the scope of `campaign-1` and its pin.
const characterRecords = new Map([
  [scopedCharacter.id, scopedCharacter],
  ['pc-other-campaign', { ...scopedCharacter, id: 'pc-other-campaign', campaignId: 'campaign-2' }],
  [
    'pc-other-module',
    { ...scopedCharacter, id: 'pc-other-module', systemModuleId: 'other-module' }
  ],
  [
    'pc-other-version',
    { ...scopedCharacter, id: 'pc-other-version', systemModuleVersion: '9.9.9' }
  ],
  ['pc-2', { ...scopedCharacter, id: 'pc-2' }]
]);

/** The stored characters above; the scope reads nothing else. */
class RecordedCharacters extends CharacterRepository {
  override get(id: string): StoredRuntimeCharacter | null {
    return characterRecords.get(id) ?? null;
  }

  override upsert(): void {
    notStubbed('characters.upsert')();
  }

  override listByCampaign(campaignId: string): CharacterIdRow[] {
    return [...characterRecords.values()]
      .filter((character) => character.campaignId === campaignId)
      .map(({ id }) => ({ id }));
  }

  override listSummaries(): CharacterSummary[] {
    return notStubbed('characters.listSummaries')();
  }
}

function entity(
  id: string,
  status: InstantiatedEncounterEntity['status']
): InstantiatedEncounterEntity {
  return {
    id,
    encounterId: 'enc-1',
    blueprintRef: { kind: 'creature', id: 'goblin' },
    displayName: 'Goblin',
    summary: [],
    moduleState: {},
    status,
    createdAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z'
  };
}

/**
 * Oldest first: `goblin-1`, instantiated in `session-1`, `goblin-fled`, instantiated in `session-1`
 * and removed since, `goblin-2`, in `session-2`, and `goblin-3`, in `session-1`.
 */
class RecordedEntities extends EncounterEntityRepository {
  private readonly records = new Map<
    string,
    { sessionId: string; status: InstantiatedEncounterEntity['status'] }
  >([
    ['goblin-1', { sessionId: 'session-1', status: 'active' }],
    ['goblin-fled', { sessionId: 'session-1', status: 'removed' }],
    ['goblin-2', { sessionId: 'session-2', status: 'active' }],
    ['goblin-3', { sessionId: 'session-1', status: 'active' }]
  ]);

  override getInSession(sessionId: string, id: string): InstantiatedEncounterEntity | null {
    const record = this.records.get(id);

    return record?.sessionId === sessionId ? entity(id, record.status) : null;
  }

  override get(): InstantiatedEncounterEntity | null {
    return notStubbed('entities.get')();
  }

  override load(): EncounterEntity | null {
    return notStubbed('entities.load')();
  }

  override save(): void {
    notStubbed('entities.save')();
  }

  override create(): InstantiatedEncounterEntity {
    return notStubbed('entities.create')();
  }

  override listByEncounter(): InstantiatedEncounterEntity[] {
    return notStubbed('entities.listByEncounter')();
  }

  override listBySession(sessionId: string): InstantiatedEncounterEntity[] {
    return [...this.records]
      .filter(([, record]) => record.sessionId === sessionId)
      .map(([id, record]) => entity(id, record.status));
  }

  override markRemoved(): InstantiatedEncounterEntity | null {
    return notStubbed('entities.markRemoved')();
  }
}

/** The scope reads no encounters; only instantiation asks whether one may be joined. */
class NoEncounters extends SessionEncounters {
  override find(): StartedEncounter | null {
    return notStubbed('encounters.find')();
  }
}

// The real scope the handlers receive, over the records above, and the session it checks.
const scope = new RuntimeSubjectScope(
  new CharacterScope(new RecordedCharacters()),
  new EncounterEntityScope(new RecordedEntities(), new NoEncounters())
);
const session = charactersSession(charactersCampaign('campaign-1'), 'session-1');

describe('RuntimeSubjectScope', () => {
  it("returns a character of the session's campaign and its pinned module version", () => {
    expect(scope.require(session, { kind: 'character', id: 'pc-1' })).toEqual({
      kind: 'character',
      id: 'pc-1'
    });
  });

  it.each(['pc-other-campaign', 'pc-other-module', 'pc-other-version', 'pc-missing'])(
    'rejects the character %s as not found',
    (characterId) => {
      expect(() => scope.require(session, { kind: 'character', id: characterId })).toThrow(
        `Character not found: ${characterId}`
      );
    }
  );

  it('returns an encounter entity the session instantiated', () => {
    expect(scope.require(session, { kind: 'encounter_entity', id: 'goblin-1' })).toEqual({
      kind: 'encounter_entity',
      id: 'goblin-1'
    });
  });

  it.each(['goblin-2', 'goblin-missing'])(
    'rejects the encounter entity %s, missing or of another session, as not found',
    (entityId) => {
      expect(() => scope.require(session, { kind: 'encounter_entity', id: entityId })).toThrow(
        `Encounter entity not found: ${entityId}`
      );
    }
  );

  it('returns an encounter entity the session removed, which reads still show', () => {
    expect(scope.require(session, { kind: 'encounter_entity', id: 'goblin-fled' })).toEqual({
      kind: 'encounter_entity',
      id: 'goblin-fled'
    });
  });

  it('tells whether a subject is in scope, without naming one that is not', () => {
    expect(scope.includes(session, { kind: 'character', id: 'pc-1' })).toBe(true);
    expect(scope.includes(session, { kind: 'character', id: 'pc-other-campaign' })).toBe(false);
    expect(scope.includes(session, { kind: 'encounter_entity', id: 'goblin-1' })).toBe(true);
    expect(scope.includes(session, { kind: 'encounter_entity', id: 'goblin-fled' })).toBe(true);
    expect(scope.includes(session, { kind: 'encounter_entity', id: 'goblin-2' })).toBe(false);
  });

  describe('requireActive', () => {
    it.each([
      { kind: 'character', id: 'pc-1' },
      { kind: 'encounter_entity', id: 'goblin-1' }
    ] as const)('returns the $kind $id, which takes part in play', (subject) => {
      expect(scope.requireActive(session, subject)).toEqual(subject);
    });

    it('refuses an encounter entity the session removed, and says what the GM can do instead', () => {
      const removed = { kind: 'encounter_entity', id: 'goblin-fled' } as const;

      expect(() => scope.requireActive(session, removed)).toThrow(EncounterEntityRemovedError);
      expect(() => scope.requireActive(session, removed)).toThrow(
        'Encounter entity was removed: goblin-fled. A removed entity takes no further part in ' +
          'play; to bring the creature back, instantiate it again as a new encounter entity.'
      );
    });

    it.each([
      [{ kind: 'character', id: 'pc-other-campaign' }, 'Character not found: pc-other-campaign'],
      [{ kind: 'character', id: 'pc-missing' }, 'Character not found: pc-missing'],
      [{ kind: 'encounter_entity', id: 'goblin-2' }, 'Encounter entity not found: goblin-2'],
      [
        { kind: 'encounter_entity', id: 'goblin-missing' },
        'Encounter entity not found: goblin-missing'
      ]
    ] as const)('rejects %o, missing or out of scope, as not found', (subject, message) => {
      expect(() => scope.requireActive(session, subject)).toThrow(message);
    });
  });

  describe('listActive', () => {
    it("lists the campaign's characters in scope, then the session's active encounter entities, each oldest first", () => {
      expect(scope.listActive(session)).toEqual([
        { kind: 'character', id: 'pc-1' },
        { kind: 'character', id: 'pc-2' },
        { kind: 'encounter_entity', id: 'goblin-1' },
        { kind: 'encounter_entity', id: 'goblin-3' }
      ]);
    });

    it("lists another session's subjects apart: its campaign's characters and its own entities", () => {
      const otherSession = charactersSession(charactersCampaign('campaign-2'), 'session-2');

      expect(scope.listActive(otherSession)).toEqual([
        { kind: 'character', id: 'pc-other-campaign' },
        { kind: 'encounter_entity', id: 'goblin-2' }
      ]);
    });
  });
});

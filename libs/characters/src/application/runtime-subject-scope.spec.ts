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

const characterRecords = new Map([
  [scopedCharacter.id, scopedCharacter],
  ['pc-other-campaign', { ...scopedCharacter, id: 'pc-other-campaign', campaignId: 'campaign-2' }],
  [
    'pc-other-module',
    { ...scopedCharacter, id: 'pc-other-module', systemModuleId: 'other-module' }
  ],
  ['pc-other-version', { ...scopedCharacter, id: 'pc-other-version', systemModuleVersion: '9.9.9' }]
]);

/** The stored characters above; the scope reads nothing else. */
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

function entity(id: string): InstantiatedEncounterEntity {
  return {
    id,
    encounterId: 'enc-1',
    blueprintRef: { kind: 'creature', id: 'goblin' },
    displayName: 'Goblin',
    summary: [],
    moduleState: {},
    status: 'active',
    createdAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z'
  };
}

/** `goblin-1`, instantiated in `session-1`, and `goblin-2`, in `session-2`. */
class RecordedEntities extends EncounterEntityRepository {
  private readonly sessionOf = new Map([
    ['goblin-1', 'session-1'],
    ['goblin-2', 'session-2']
  ]);

  override getInSession(sessionId: string, id: string): InstantiatedEncounterEntity | null {
    return this.sessionOf.get(id) === sessionId ? entity(id) : null;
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

  it('tells whether a subject is in scope, without naming one that is not', () => {
    expect(scope.includes(session, { kind: 'character', id: 'pc-1' })).toBe(true);
    expect(scope.includes(session, { kind: 'character', id: 'pc-other-campaign' })).toBe(false);
    expect(scope.includes(session, { kind: 'encounter_entity', id: 'goblin-1' })).toBe(true);
    expect(scope.includes(session, { kind: 'encounter_entity', id: 'goblin-2' })).toBe(false);
  });
});

import { Injectable } from '@nestjs/common';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { CharacterScope } from './characters/character-scope';
import { EncounterEntityScope } from './encounter-entities/encounter-entity-scope';

/**
 * The scope check of a runtime subject a tool names: a character must be in the campaign's
 * character scope, and an encounter entity must belong to the session. The runtime-state, effect
 * and recovery handlers and combat's combatants and resting characters go through it; checks find
 * their subjects through `RuntimeSubjectSheets`, which applies the same scope.
 */
@Injectable()
export class RuntimeSubjectScope {
  constructor(
    private readonly characters: CharacterScope,
    private readonly entities: EncounterEntityScope
  ) {}

  /** Whether the subject is in the session's scope. */
  includes(session: SessionContext, subject: RuntimeSubjectRef): boolean {
    return subject.kind === 'character'
      ? this.characters.find(session, subject.id) !== null
      : this.entities.find(session, subject.id) !== null;
  }

  /**
   * Returns the subject a tool named once it is in scope; throws `Character not found: <id>` or
   * `Encounter entity not found: <id>` otherwise.
   */
  require(session: SessionContext, subject: RuntimeSubjectRef): RuntimeSubjectRef {
    if (subject.kind === 'character') {
      this.characters.require(session, subject.id);
    } else {
      this.entities.require(session, subject.id);
    }

    return subject;
  }
}

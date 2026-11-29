import { Injectable } from '@nestjs/common';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { CharacterScope } from './characters/character-scope';
import { EncounterEntityScope } from './encounter-entities/encounter-entity-scope';

/**
 * The scope check of a runtime subject a tool names: a character must be in the campaign's
 * character scope, and an encounter entity must belong to the session. The runtime-state, effect
 * and recovery handlers and combat's resting characters go through it; checks find their subjects
 * through `RuntimeSubjectSheets`, which applies the same scope.
 */
@Injectable()
export class RuntimeSubjectScope {
  constructor(
    private readonly characters: CharacterScope,
    private readonly entities: EncounterEntityScope
  ) {}

  /**
   * Returns the subject once it is in scope; throws `Character not found: <id>` or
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

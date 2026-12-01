import { Injectable } from '@nestjs/common';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { CharacterScope } from './characters/character-scope';
import { EncounterEntityScope } from './encounter-entities/encounter-entity-scope';
import { characterSubject } from './runtime-subjects';

/**
 * The scope check of a runtime subject a tool names: a character must be in the campaign's
 * character scope, and an encounter entity must belong to the session. The runtime-state, effect
 * and recovery handlers and combat's combatants and resting characters go through it; checks find
 * their subjects through `RuntimeSubjectSheets`, which applies the same scope. A write that brings
 * a subject into play (combat's `start_combat` and `add_combatant`) or changes its resources or
 * effects (the resource, effect and recovery handlers) asks `requireActive` instead of `require`,
 * which also refuses an entity the session removed; the reads ask `require`, so a removed entity
 * still reads. `listActive` lists every subject `requireActive` accepts.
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
   * Returns the subject a tool named once it is in scope, an encounter entity whether active or
   * removed, so reads still show a removed one; throws `Character not found: <id>` or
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

  /**
   * Returns the subject a tool named once it is in scope and still takes part in play: a character
   * always does, an encounter entity until the session removes it. Throws as `require` does for a
   * subject out of scope, and `EncounterEntityRemovedError` for a removed entity, whose message
   * tells the GM to instantiate the creature again. A handler asks it before it writes anything,
   * as combat's `start_combat` and `add_combatant` do for each combatant and the resource, effect
   * and recovery handlers for their subject. Replaying stored records does not, so a stored combat
   * that still holds a removed entity loads.
   */
  requireActive(session: SessionContext, subject: RuntimeSubjectRef): RuntimeSubjectRef {
    if (subject.kind === 'character') {
      this.characters.require(session, subject.id);
    } else {
      this.entities.requireActive(session, subject.id);
    }

    return subject;
  }

  /**
   * Every subject that takes part in the session's play: the characters in the campaign's
   * character scope, oldest first, then the session's active encounter entities, oldest first,
   * whether or not they are in combat. These are the subjects whose effects count down as time
   * passes (combat's `ProgressionSideEffects`). A removed entity is left out: its runtime state was
   * discarded with it.
   */
  listActive(session: SessionContext): RuntimeSubjectRef[] {
    return [
      ...this.characters.list(session).map(({ id }) => characterSubject(id)),
      ...this.entities
        .listActive(session)
        .map(({ id }): RuntimeSubjectRef => ({ kind: 'encounter_entity', id }))
    ];
  }
}

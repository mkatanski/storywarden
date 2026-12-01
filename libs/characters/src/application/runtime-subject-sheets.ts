import { Injectable } from '@nestjs/common';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import { CharacterScope } from './characters/character-scope';
import { EncounterEntityDerivedCaches } from './encounter-entities/encounter-entity-derived-caches';
import { EncounterEntityScope } from './encounter-entities/encounter-entity-scope';

/** The sheet a runtime subject is resolved against: its module sheet and derived cache. */
export type RuntimeSubjectSheet = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

/**
 * The sheets of the runtime subjects a session can name: its campaign's scoped characters, and
 * its own encounter entities that are still active. An entity's module state is its module sheet,
 * and its derived cache is what the pinned module's advancement provider computes from that state
 * (`EncounterEntityDerivedCaches`), empty for a module without one.
 */
@Injectable()
export class RuntimeSubjectSheets {
  constructor(
    private readonly characters: CharacterScope,
    private readonly entities: EncounterEntityScope,
    private readonly entityDerivedCaches: EncounterEntityDerivedCaches
  ) {}

  /** The subject's sheet, or null when the session has no such subject or it was removed. */
  find(session: SessionContext, subject: RuntimeSubjectRef): RuntimeSubjectSheet | null {
    if (subject.kind === 'character') {
      return this.characters.find(session, subject.id);
    }

    const entity = this.entities.find(session, subject.id);

    if (!entity || entity.status !== 'active') {
      return null;
    }

    return {
      moduleSheet: entity.moduleState,
      derivedCache: this.entityDerivedCaches.of(session, entity)
    };
  }
}

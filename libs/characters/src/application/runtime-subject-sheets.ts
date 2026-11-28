import type { CharacterScope } from './characters/character-scope';
import type { EncounterEntityRepository } from '../infrastructure/persistence/sqlite-encounter-entity.repository';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';

/** The sheet a runtime subject is resolved against: its module sheet and derived cache. */
export type RuntimeSubjectSheet = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

/**
 * The sheets of the runtime subjects one campaign can name: its scoped characters, and the
 * encounter entities that are still active. An entity's module state is its module sheet, and it
 * has no derived cache.
 */
export class RuntimeSubjectSheets {
  constructor(
    private readonly characters: Pick<CharacterScope, 'find'>,
    private readonly entities: Pick<EncounterEntityRepository, 'get'>
  ) {}

  /** The subject's sheet, or null when the campaign has no such subject or it was removed. */
  find(subject: RuntimeSubjectRef): RuntimeSubjectSheet | null {
    if (subject.kind === 'character') {
      return this.characters.find(subject.id);
    }

    const entity = this.entities.get(subject.id);

    if (!entity || entity.status !== 'active') {
      return null;
    }

    return {
      moduleSheet: entity.moduleState,
      derivedCache: {}
    };
  }
}

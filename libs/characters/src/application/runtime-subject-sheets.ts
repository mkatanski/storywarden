import { Injectable } from '@nestjs/common';
import type { CampaignContext, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { CharacterScope } from './characters/character-scope';
import { EncounterEntityRepository } from './ports/encounter-entity.repository';

/** The sheet a runtime subject is resolved against: its module sheet and derived cache. */
export type RuntimeSubjectSheet = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

/**
 * The sheets of the runtime subjects a campaign can name: its scoped characters, and the
 * encounter entities that are still active. An entity's module state is its module sheet, and it
 * has no derived cache.
 */
@Injectable()
export class RuntimeSubjectSheets {
  constructor(
    private readonly characters: CharacterScope,
    private readonly entities: EncounterEntityRepository
  ) {}

  /** The subject's sheet, or null when the campaign has no such subject or it was removed. */
  find(campaign: CampaignContext, subject: RuntimeSubjectRef): RuntimeSubjectSheet | null {
    if (subject.kind === 'character') {
      return this.characters.find(campaign, subject.id);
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

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext } from '@storywarden/shared/domain';
import { Character } from '../../domain/character';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';
import type { OwnedCollection } from '../../domain/owned-collection';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../domain/character-summary';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterSchemas } from '../ports/character-schemas.port';
import { CharacterSheetFiles } from '../ports/character-sheet-files.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { CharacterStateProjectionService } from '../state/character-state-projection.service';
import { DerivedStateCompiler } from './derived-state-compiler';
import { RuntimeCollectionSeeder } from './runtime-collection-seeder';

/** A new character's id and its first reconciliation. */
export type NewCharacterResult = {
  characterId: string;
  reconciliation: CharacterStateReconciliation;
};

/**
 * A new character, with the character, the owned collections its seeding saved and the state it
 * saved, whose events the caller commits.
 */
export type NewCharacterWrite = NewCharacterResult & {
  character: Character;
  collections: OwnedCollection[];
  state: RuntimeSubjectState;
};

/** Writes new player characters: completed creation drafts, and copies of character templates. */
@Injectable()
export class NewCharacters {
  // Nest injects each collaborator by type, so they come one by one.
  constructor(
    private readonly repo: CharacterRepository,
    private readonly transaction: TransactionRunner,
    private readonly projectionService: CharacterStateProjectionService,
    private readonly advancementDerivedStateService: AdvancementDerivedStateService,
    private readonly systems: CharactersSystemSource,
    private readonly schemas: CharacterSchemas,
    private readonly files: CharacterSheetFiles,
    private readonly derivedState: DerivedStateCompiler,
    private readonly seeder: RuntimeCollectionSeeder
  ) {}

  /** The character a completed draft describes, its sheet checked against the module's schema. */
  fromDraft(campaign: CampaignContext, draft: CharacterCreationDraft): NewCharacterWrite {
    const id = randomUUID();
    const moduleSheet = this.schemas.validatorFor(campaign.system).validate(draft.sheet);

    return this.write(campaign, { id, moduleSheet, trigger: 'created' });
  }

  /** A copy of a template from the system's bundled templates or the data library. */
  fromTemplate(campaign: CampaignContext, templateId: string): NewCharacterWrite {
    const system = this.systems.get(campaign.system);
    const validator = this.schemas.validatorFor(campaign.system);
    const moduleSheet = validator.validate(
      this.files.readTemplate({
        charactersRoot: system.templates?.charactersRoot,
        systemModuleId: system.id,
        templateId
      })
    );
    const id = randomUUID();

    return this.write(campaign, {
      id,
      moduleSheet,
      sourceLibraryId: templateId,
      trigger: 'imported'
    });
  }

  /**
   * Writes a new player character at sheet version 1, seeds its runtime collections from the
   * sheet and reconciles its runtime state, all in one transaction.
   */
  private write(
    campaign: CampaignContext,
    input: {
      id: string;
      moduleSheet: Record<string, unknown>;
      sourceLibraryId?: string;
      trigger: 'created' | 'imported';
    }
  ): NewCharacterWrite {
    const { id, moduleSheet } = input;
    const system = this.systems.get(campaign.system);
    const libraryOrigin =
      input.sourceLibraryId === undefined ? {} : { sourceLibraryId: input.sourceLibraryId };
    const summary = summarizeModuleSheet(
      { id, kind: 'player', ...libraryOrigin, moduleSheet },
      system.character.mappings
    );
    const compiled = this.derivedState.compileIfEnabled(campaign, {
      characterId: id,
      sheetVersion: 1,
      moduleSheet
    });
    const character = Character.create({
      id,
      campaignId: campaign.campaignId,
      systemModuleId: system.id,
      systemModuleVersion: system.version,
      ...libraryOrigin,
      moduleSheet,
      derivedCache: mergeCharacterSummaryIntoDerivedCache({
        derivedCache: compiled?.derivedCacheView ?? {},
        summary
      })
    });

    return this.transaction.run(() => {
      this.repo.upsert(character.toRecord());

      if (compiled) {
        this.advancementDerivedStateService.upsert({ characterId: id, compiled });
      }

      const collections = this.seeder.seedFromSheet(campaign, system, character.toRecord());

      if (collections.length > 0) {
        const seededCompiled = this.derivedState.compileIfEnabled(campaign, {
          characterId: id,
          sheetVersion: character.sheetVersion,
          moduleSheet: character.moduleSheet,
          runtimeCollections: this.derivedState.buildRuntimeCollectionsView(campaign, id)
        });

        if (seededCompiled) {
          character.refreshDerivedCache(
            this.derivedState.mergeCompiledDerivedCache(
              system,
              character.toRecord(),
              seededCompiled
            )
          );
          this.repo.upsert(character.toRecord());
          this.advancementDerivedStateService.upsert({ characterId: id, compiled: seededCompiled });
        }
      }

      const { reconciliation, state } = this.projectionService.project(campaign, {
        character: character.toRecord(),
        trigger: input.trigger
      });

      return { characterId: id, reconciliation, character, collections, state };
    });
  }
}

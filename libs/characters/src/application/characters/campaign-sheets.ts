import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext } from '@storywarden/shared/domain';
import { Character } from '../../domain/character';
import { CharacterNotFoundError } from '../../domain/character-not-found.error';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import type { OwnedCollection } from '../../domain/owned-collection';
import type { CharacterCollectionsReconciliation } from '../../domain/owned-collection.types';
import { OwnedCollections } from '../owned-collections/owned-collections';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterSchemas } from '../ports/character-schemas.port';
import { CharacterSheetFiles } from '../ports/character-sheet-files.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { CharacterStateProjectionService } from '../state/character-state-projection.service';
import { DerivedStateCompiler } from './derived-state-compiler';

/** What a reload reconciled: the runtime state, and the owned runtime collections. */
export type ReloadCharacterResult = {
  reconciliation: CharacterStateReconciliation;
  collectionReconciliation: CharacterCollectionsReconciliation;
};

/**
 * A reload's result, with the character, its owned collection and its state, which it saved and
 * whose events the caller commits.
 */
export type CharacterReload = ReloadCharacterResult & {
  character: Character;
  collection: OwnedCollection;
  state: RuntimeSubjectState;
};

/** Each character's module sheet as a YAML file in its campaign folder, for editing by hand. */
@Injectable()
export class CampaignSheets {
  // Nest injects each collaborator by type, so they come one by one.
  constructor(
    private readonly repo: CharacterRepository,
    private readonly transaction: TransactionRunner,
    private readonly projectionService: CharacterStateProjectionService,
    private readonly advancementDerivedStateService: AdvancementDerivedStateService,
    private readonly ownedCollections: OwnedCollections,
    private readonly systems: CharactersSystemSource,
    private readonly schemas: CharacterSchemas,
    private readonly files: CharacterSheetFiles,
    private readonly derivedState: DerivedStateCompiler
  ) {}

  /** Writes the character's module sheet to its campaign YAML file, and returns the file's path. */
  export(campaign: CampaignContext, characterId: string): { filePath: string } {
    const character = this.characterOf(campaign, characterId);

    return {
      filePath: this.files.writeCampaignSheet(
        campaign.campaignId,
        characterId,
        character.moduleSheet
      )
    };
  }

  /**
   * Reads the campaign YAML file back as the next sheet version, then, in one transaction,
   * reconciles the owned runtime collections against the new sheet (the powers it grants, and the
   * module's rules for it), compiles the derived state from the sheet and the reconciled
   * collections, and reconciles the runtime state.
   */
  reload(campaign: CampaignContext, characterId: string): CharacterReload {
    const character = this.characterOf(campaign, characterId);
    const system = this.systems.get(campaign.system);
    const validator = this.schemas.validatorFor(campaign.system);
    const moduleSheet = validator.validate(
      this.files.readCampaignSheet(campaign.campaignId, characterId)
    );
    const sheet = { characterId, sheetVersion: character.sheetVersion + 1, moduleSheet };
    // Compiled before anything is written, so a sheet the provider cannot read fails the reload
    // and writes nothing; the powers it grants are the ones the reconciliation keeps.
    const granting = this.derivedState.compileIfEnabled(campaign, {
      ...sheet,
      runtimeCollections: this.derivedState.buildRuntimeCollectionsView(characterId)
    });

    return this.transaction.run(() => {
      if (granting) {
        this.advancementDerivedStateService.upsert({ characterId, compiled: granting });
      }

      const { reconciliation: collectionReconciliation, collection } =
        this.ownedCollections.reconcileCharacterCollections(campaign, {
          owner: { kind: 'character', id: characterId },
          moduleSheet
        });
      // The derived cache reads the equipped items and the prepared powers, which the
      // reconciliation may have changed, so it is compiled from the reconciled collections.
      const compiled = this.derivedState.compileIfEnabled(campaign, {
        ...sheet,
        runtimeCollections: this.derivedState.buildRuntimeCollectionsView(characterId)
      });

      character.reloadSheet(
        moduleSheet,
        this.derivedState.mergeCompiledDerivedCache(
          system,
          { ...character.toRecord(), moduleSheet },
          compiled
        )
      );

      const record = character.toRecord();

      this.repo.upsert(record);

      if (compiled) {
        this.advancementDerivedStateService.upsert({ characterId, compiled });
      }

      const { reconciliation, state } = this.projectionService.project(campaign, {
        character: record,
        trigger: 'reloaded'
      });

      return { reconciliation, collectionReconciliation, character, collection, state };
    });
  }

  /** The stored character of the campaign; `CharacterNotFoundError` when it has none with the id. */
  private characterOf(campaign: CampaignContext, characterId: string): Character {
    const stored = this.repo.get(characterId);

    if (!stored || stored.campaignId !== campaign.campaignId) {
      throw new CharacterNotFoundError(characterId);
    }

    return Character.restore(stored);
  }
}

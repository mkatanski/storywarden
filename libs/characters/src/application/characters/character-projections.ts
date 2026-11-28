import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext } from '@storywarden/shared/domain';
import { Character } from '../../domain/character';
import { CharacterNotFoundError } from '../../domain/character-not-found.error';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { CharacterRepository } from '../ports/character.repository';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { CharacterStateProjectionService } from '../state/character-state-projection.service';
import { DerivedStateCompiler } from './derived-state-compiler';

/** A refresh's reconciliation, with the character and the state it saved. */
export type CharacterProjection = {
  reconciliation: CharacterStateReconciliation;
  character: Character;
  state: RuntimeSubjectState;
};

/**
 * Refreshes a character's projection after a change it did not make itself, inside the caller's
 * transaction: its derived cache, compiled again (unless a runtime collection changed and the
 * system seeds none), and its runtime state, reconciled, without a new sheet version. The owned
 * item and power tools refresh through it.
 */
@Injectable()
export class CharacterProjections {
  constructor(
    private readonly repo: CharacterRepository,
    private readonly transaction: TransactionRunner,
    private readonly projectionService: CharacterStateProjectionService,
    private readonly advancementDerivedStateService: AdvancementDerivedStateService,
    private readonly systems: CharactersSystemSource,
    private readonly derivedState: DerivedStateCompiler
  ) {}

  refresh(
    campaign: CampaignContext,
    input: { characterId: string; trigger: 'runtime_collection_mutated' | 'startup' }
  ): CharacterProjection {
    const stored = this.repo.get(input.characterId);

    if (!stored || stored.campaignId !== campaign.campaignId) {
      throw new CharacterNotFoundError(input.characterId);
    }

    const character = Character.restore(stored);
    const system = this.systems.get(campaign.system);
    const shouldRefreshDerivedCache =
      input.trigger !== 'runtime_collection_mutated' || !!system.character.runtimeCollections;
    const compiled = shouldRefreshDerivedCache
      ? this.derivedState.compileIfEnabled(campaign, {
          characterId: character.id,
          sheetVersion: character.sheetVersion,
          moduleSheet: character.moduleSheet,
          runtimeCollections: this.derivedState.buildRuntimeCollectionsView(campaign, character.id)
        })
      : null;

    if (compiled) {
      character.refreshDerivedCache(
        this.derivedState.mergeCompiledDerivedCache(system, character.toRecord(), compiled)
      );
    }

    return this.transaction.run(() => {
      if (compiled) {
        this.repo.upsert(character.toRecord());
        this.advancementDerivedStateService.upsert({ characterId: character.id, compiled });
      }

      const { reconciliation, state } = this.projectionService.project(campaign, {
        character: character.toRecord(),
        trigger: input.trigger
      });

      return { reconciliation, character, state };
    });
  }
}

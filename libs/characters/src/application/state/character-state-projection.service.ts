import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { RuntimeCharacter } from '../../domain/character.types';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';

export type { CharacterStateReconciliation } from '../../domain/runtime-subject-state.types';

/** Input of `CharacterStateProjectionService.reconcileCharacterState`. */
export type ReconcileCharacterStateInput = {
  character: RuntimeCharacter;
  trigger: CharacterStateReconciliation['trigger'];
};

/** A reconciliation's result, and the state it saved, whose events the caller commits. */
export type CharacterStateProjection = {
  reconciliation: CharacterStateReconciliation;
  state: RuntimeSubjectState;
};

/**
 * Brings a character's runtime resources in line with the resource definitions of the campaign's
 * pinned module and the character's sheet (`RuntimeSubjectState.reconcile`), inside the caller's
 * transaction: the character commands, the startup step, the projection refresh of the owned item
 * and power tools, and the module example harness.
 */
@Injectable()
export class CharacterStateProjectionService {
  constructor(
    private readonly states: RuntimeSubjectStateRepository,
    private readonly systems: CharactersSystemSource
  ) {}

  /** Reconciles the character's state. Its events are not published: the caller's transaction is still open. */
  reconcileCharacterState(
    campaign: CampaignContext,
    input: ReconcileCharacterStateInput
  ): CharacterStateReconciliation {
    return this.project(campaign, input).reconciliation;
  }

  /** Like `reconcileCharacterState`, and hands back the saved state. */
  project(
    campaign: CampaignContext,
    { character, trigger }: ReconcileCharacterStateInput
  ): CharacterStateProjection {
    const definitions = this.systems.get(campaign.system);
    const state = this.states.load({ kind: 'character', id: character.id });
    const reconciliation = state.reconcile(definitions, character, trigger);

    this.states.save(state);
    return { reconciliation, state };
  }
}

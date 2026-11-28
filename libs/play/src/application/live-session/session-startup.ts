import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  AdvancementDerivedStateService,
  CharacterReconciliationRecorder,
  CharacterRepository,
  CharacterRulesLookups,
  CharacterScope,
  CharacterStateProjectionService,
  OwnedRuntimeCollectionsService,
  rebuildCharacterDerivedStateIfStale,
  type CharacterStateReconciliation
} from '@storywarden/characters';
import { TransactionRunner } from '@storywarden/core/database';
import { GameSystemRegistry } from '@storywarden/game-systems';
import { IndexRulesPackCommand } from '@storywarden/rules';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';

function reconciliationChanged(reconciliation: CharacterStateReconciliation) {
  return (
    reconciliation.initializedResources.length > 0 ||
    reconciliation.clampedResources.length > 0 ||
    reconciliation.maxValueChangedResources.length > 0 ||
    reconciliation.visibilityChangedResources.length > 0
  );
}

function buildRuntimeCollectionsView(
  ownedRuntimeCollections: Pick<
    OwnedRuntimeCollectionsService,
    'listOwnedItems' | 'listPowerState'
  >,
  campaign: CampaignContext,
  characterId: string
) {
  const owner = { kind: 'character' as const, id: characterId };

  return {
    ownedItems: ownedRuntimeCollections.listOwnedItems(owner).map((item) => ({
      itemRef: item.itemRef,
      location: item.location,
      ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
    })),
    preparedPowerRefs: ownedRuntimeCollections
      .listPowerState(campaign, owner)
      .prepared.map((prepared) => prepared.powerRef)
  };
}

/**
 * The explicit startup step of a session: indexes the pinned rules pack, then repairs stale derived
 * state and reconciles every scoped character. It never touches pending narrative influences; only
 * the live session drains them. The live session and the MCP server process run it once, when they
 * open the session.
 */
@Injectable()
export class SessionStartup {
  constructor(
    private readonly systems: GameSystemRegistry,
    private readonly commandBus: CommandBus,
    private readonly transaction: TransactionRunner,
    private readonly characters: CharacterRepository,
    private readonly characterScope: CharacterScope,
    private readonly advancementDerivedStateService: AdvancementDerivedStateService,
    private readonly rulesLookups: CharacterRulesLookups,
    private readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService,
    private readonly projectionService: CharacterStateProjectionService,
    private readonly reconciliationRecorder: CharacterReconciliationRecorder
  ) {}

  /**
   * Runs the startup step for `session`; its events carry the turn current at each append. The
   * repair and the reconciliation run after the pack is indexed, in one synchronous transaction.
   */
  async run(session: SessionContext): Promise<void> {
    const system = this.systems.get(session.system);

    await this.commandBus.execute(new IndexRulesPackCommand(session));

    this.transaction.run(() => {
      for (const character of this.characterScope.list(session)) {
        const repaired = rebuildCharacterDerivedStateIfStale({
          campaign: session,
          character,
          advancementDerivedStateService: this.advancementDerivedStateService,
          rulesLookups: this.rulesLookups,
          runtimeCollections: buildRuntimeCollectionsView(
            this.ownedRuntimeCollections,
            session,
            character.id
          ),
          characterRepo: this.characters,
          mappings: system.character.mappings
        });
        const reconciliation = this.projectionService.reconcileCharacterState(session, {
          character: repaired.character,
          trigger: 'startup'
        });

        if (reconciliationChanged(reconciliation)) {
          this.reconciliationRecorder.record(session, {
            characterId: character.id,
            reconciliation
          });
        }
      }
    });
  }
}

import {
  rebuildCharacterDerivedStateIfStale,
  type CharacterStateReconciliation,
  type OwnedRuntimeCollectionsService
} from '#domains/actors/index.js';
import type { SessionRuntime } from '#composition/index.js';
import { appendCharacterStateReconciledEvent } from '#tools/support/runtime-events.js';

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
      .listPowerState(owner)
      .prepared.map((prepared) => prepared.powerRef)
  };
}

/**
 * The explicit startup step: indexes the pinned rules pack, then repairs stale derived state and
 * reconciles every scoped character. It never touches pending narrative influences; only the live
 * session drains them. The live session and the MCP server process run it once, after building the
 * session runtime.
 */
export function runSessionStartup(runtime: SessionRuntime): void {
  const { campaignRuntime, toolContext } = runtime;
  const { storage, system, actors } = campaignRuntime;

  storage.rules.rules.indexPack(campaignRuntime.rulesPack);

  storage.transaction(() => {
    for (const character of actors.characterScope.list()) {
      const repaired = rebuildCharacterDerivedStateIfStale({
        character,
        advancementDerivedStateService: actors.advancementDerivedStateService,
        advancementDerivedStateLookup: campaignRuntime.advancementDerivedStateLookup,
        runtimeCollections: buildRuntimeCollectionsView(
          actors.ownedRuntimeCollections,
          character.id
        ),
        characterRepo: storage.actors.characters,
        mappings: system.character.mappings
      });
      const reconciliation = actors.projectionService.reconcileCharacterState({
        character: repaired.character,
        trigger: 'startup'
      });

      if (reconciliationChanged(reconciliation)) {
        appendCharacterStateReconciledEvent(toolContext, {
          characterId: character.id,
          reconciliation
        });
      }
    }
  });
}

import {
  rebuildCharacterDerivedStateIfStale,
  type CharacterStateReconciliation,
  type OwnedRuntimeCollectionsService
} from '@storywarden/characters';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { SessionScope } from '../scopes';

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
 * The explicit startup step: indexes the pinned rules pack, then repairs stale derived state and
 * reconciles every scoped character. It never touches pending narrative influences; only the live
 * session drains them. The live session and the MCP server process run it once, after building the
 * session scope.
 */
export function runSessionStartup(sessionScope: SessionScope): void {
  const { campaignScope } = sessionScope;
  const { appScope, system, campaignContext: campaign } = campaignScope;
  const { characters } = appScope;

  appScope.rules.indexPack(campaignScope.rulesPack);

  appScope.transaction.run(() => {
    for (const character of characters.characterScope.list(campaign)) {
      const repaired = rebuildCharacterDerivedStateIfStale({
        campaign,
        character,
        advancementDerivedStateService: characters.advancementDerivedStateService,
        rulesLookups: appScope.rulesLookups,
        runtimeCollections: buildRuntimeCollectionsView(
          characters.ownedRuntimeCollections,
          campaign,
          character.id
        ),
        characterRepo: characters.characters,
        mappings: system.character.mappings
      });
      const reconciliation = characters.projectionService.reconcileCharacterState(campaign, {
        character: repaired.character,
        trigger: 'startup'
      });

      if (reconciliationChanged(reconciliation)) {
        characters.reconciliationRecorder.record(sessionScope.sessionContext(), {
          characterId: character.id,
          reconciliation
        });
      }
    }
  });
}

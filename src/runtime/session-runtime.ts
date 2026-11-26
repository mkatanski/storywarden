import { rebuildCharacterDerivedStateIfStale } from '../advancement-derived-state/runtime-repair.js';
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import type { CharacterStateReconciliation } from '../character-state/projection-service.js';
import { promiseTry } from '../core/promise-try.js';
import { buildCheckpointSnapshot, DEFAULT_SCENE_STATE } from '../session/support.js';
import type { ToolContext, ToolEventMetadata } from '../tools/context.js';
import { appendCharacterStateReconciledEvent } from '../tools/support/runtime-events.js';
import type { CampaignRuntime } from './campaign-runtime.js';

export type SessionRuntimeInput = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => ToolEventMetadata | undefined;
  turnContextAvailable: boolean;
};

function buildCadenceService(campaignRuntime: CampaignRuntime, input: SessionRuntimeInput) {
  const { storage, system, characterScope, effectStateService, recoveryService } = campaignRuntime;
  const cadenceDefinitions = system.cadence?.definitions ?? {
    initiative: undefined,
    counters: [],
    actionSlots: [],
    travelPaces: [],
    restKinds: []
  };

  return createCadenceService({
    sessionId: input.sessionId,
    progression: storage.repos.progression,
    cadenceState: storage.repos.cadenceState,
    projector: createCadenceProjector({
      state: storage.repos.cadenceState,
      cadenceDefinitions
    }),
    cadenceDefinitions,
    eventLog: storage.eventLog,
    listCharacterIds: () => characterScope.listSummaries().map((summary) => summary.id),
    effectService: {
      evaluateEffectExpiry: ({ subject, context }) =>
        subject.kind === 'character'
          ? effectStateService.evaluateEffectExpiry({
              characterId: subject.id,
              context
            })
          : {
              expiringEffectIds: [],
              durationUpdates: []
            },
      expireEffects: (expiry) => effectStateService.expireEffects(expiry)
    },
    recoveryService: {
      applyRecovery: ({ subject, recoveryId, context, reasonCode }) => {
        if (subject.kind !== 'character') {
          return undefined;
        }

        return recoveryService.applyRecovery({
          characterId: subject.id,
          recoveryId,
          context,
          reasonCode
        });
      }
    },
    getEventMetadata: input.getEventMetadata,
    transaction: storage.transaction
  });
}

function buildSaveCheckpoint(campaignRuntime: CampaignRuntime, sessionId: string) {
  const { storage, campaign, characterScope } = campaignRuntime;
  const { sessions } = storage.repos;

  return (label: string): Promise<string> =>
    promiseTry(() => {
      const session = sessions.get(sessionId);

      if (!session) {
        throw new Error(`Missing session: ${sessionId}`);
      }

      const snapshot = buildCheckpointSnapshot({
        campaignId: campaign.id,
        recap: session.recap,
        scene: sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE,
        sessionId,
        sessions: {
          ...sessions,
          listCharacterSummaries: () => characterScope.listSummaries()
        },
        events: storage.eventLog
      });
      const checkpointId = storage.checkpoints.save(label, snapshot);

      storage.eventLog.append(sessionId, 'checkpoint_saved', {
        checkpointId,
        label
      });

      return checkpointId;
    });
}

/**
 * Adds what needs a session to a campaign runtime: cadence, `saveCheckpoint`, and the one
 * `ToolContext` that the live session and the MCP server both hand to their tool registry.
 */
export function createSessionRuntime(campaignRuntime: CampaignRuntime, input: SessionRuntimeInput) {
  const { storage, campaign, characterService } = campaignRuntime;
  const { sessionId } = input;
  const cadenceService = buildCadenceService(campaignRuntime, input);
  const saveCheckpoint = buildSaveCheckpoint(campaignRuntime, sessionId);
  const toolContext: ToolContext = {
    campaignId: campaign.id,
    sessionId,
    systemModuleId: campaign.systemModuleId,
    systemModuleVersion: campaign.systemModuleVersion,
    rulesPackId: campaignRuntime.rulesPack.id,
    turnContextAvailable: input.turnContextAvailable,
    transaction: storage.transaction,
    eventLog: storage.eventLog,
    getEventMetadata: input.getEventMetadata,
    characters: storage.repos.characters,
    resourceRepo: storage.repos.runtimeSubjectResources,
    effectRepo: storage.repos.runtimeSubjectEffects,
    resourceStateService: campaignRuntime.resourceStateService,
    effectStateService: campaignRuntime.effectStateService,
    recoveryService: campaignRuntime.recoveryService,
    ownedRuntimeCollections: campaignRuntime.ownedRuntimeCollections,
    entityInstantiation: campaignRuntime.entityInstantiation,
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId: campaign.id,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    explanations: storage.repos.explanations,
    pendingNarrativeInfluences: storage.repos.pendingNarrativeInfluences,
    narrativeStateService: campaignRuntime.narrativeStateService,
    rules: storage.rules,
    sessions: storage.repos.sessions,
    checkpoints: storage.checkpoints,
    saveCheckpoint,
    listScopedCharacterSummaries: campaignRuntime.characterScope.listSummaries,
    characterService,
    cadenceService,
    resolutionService: campaignRuntime.resolutionService
  };

  return { campaignRuntime, sessionId, cadenceService, saveCheckpoint, toolContext };
}

export type SessionRuntime = ReturnType<typeof createSessionRuntime>;

function reconciliationChanged(reconciliation: CharacterStateReconciliation) {
  return (
    reconciliation.initializedResources.length > 0 ||
    reconciliation.clampedResources.length > 0 ||
    reconciliation.maxValueChangedResources.length > 0 ||
    reconciliation.visibilityChangedResources.length > 0
  );
}

function buildRuntimeCollectionsView(
  ownedRuntimeCollections: CampaignRuntime['ownedRuntimeCollections'],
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
 * session drains them.
 */
export function runSessionStartup(runtime: SessionRuntime): void {
  const { campaignRuntime, toolContext } = runtime;
  const { storage, system, characterScope, projectionService } = campaignRuntime;

  storage.rules.indexPack(campaignRuntime.rulesPack);

  storage.transaction(() => {
    for (const character of characterScope.list()) {
      const repaired = rebuildCharacterDerivedStateIfStale({
        character,
        advancementDerivedStateService: campaignRuntime.advancementDerivedStateService,
        advancementDerivedStateLookup: campaignRuntime.advancementDerivedStateLookup,
        runtimeCollections: buildRuntimeCollectionsView(
          campaignRuntime.ownedRuntimeCollections,
          character.id
        ),
        characterRepo: storage.repos.characters,
        mappings: system.character.mappings
      });
      const reconciliation = projectionService.reconcileCharacterState({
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

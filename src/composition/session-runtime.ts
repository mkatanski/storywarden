import { CadenceSessionModule } from '#domains/cadence/index.js';
import { CampaignSessionModule } from '#domains/campaign/index.js';
import type { ToolContext, ToolEventMetadata } from '#tools/context.js';
import type { CampaignRuntime } from './campaign-runtime.js';
import { buildSaveCheckpoint } from './checkpoint-saving.js';

/**
 * The session scope: the campaign scope it was built on, the session-scope module of each domain,
 * `saveCheckpoint`, and the session's tool context.
 */
export type SessionRuntime = {
  campaignRuntime: CampaignRuntime;
  sessionId: string;
  cadence: CadenceSessionModule;
  campaign: CampaignSessionModule;
  saveCheckpoint: (label: string) => Promise<string>;
  toolContext: ToolContext;
};

export type SessionRuntimeInput = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => ToolEventMetadata | undefined;
  turnContextAvailable: boolean;
};

/** The one `ToolContext` of the session, over the modules of the app, campaign and session scopes. */
function buildToolContext(
  campaignRuntime: CampaignRuntime,
  session: Pick<SessionRuntime, 'cadence' | 'saveCheckpoint'>,
  input: SessionRuntimeInput
): ToolContext {
  const { storage, campaign, actors } = campaignRuntime;
  const { characterService } = actors;

  return {
    campaignId: campaign.id,
    sessionId: input.sessionId,
    systemModuleId: campaign.systemModuleId,
    systemModuleVersion: campaign.systemModuleVersion,
    rulesPackId: campaignRuntime.rulesPack.id,
    turnContextAvailable: input.turnContextAvailable,
    transaction: storage.transaction,
    eventLog: storage.audit.eventLog,
    getEventMetadata: input.getEventMetadata,
    characters: storage.actors.characters,
    resourceRepo: storage.actors.runtimeSubjectResources,
    effectRepo: storage.actors.runtimeSubjectEffects,
    resourceStateService: actors.resourceStateService,
    effectStateService: actors.effectStateService,
    recoveryService: actors.recoveryService,
    ownedRuntimeCollections: actors.ownedRuntimeCollections,
    entityInstantiation: actors.entityInstantiation,
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId: campaign.id,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    explanations: storage.audit.explanations,
    pendingNarrativeInfluences: storage.narrative.pendingNarrativeInfluences,
    narrativeStateService: campaignRuntime.narrative.narrativeStateService,
    rules: storage.rules.rules,
    sessions: storage.campaign.sessions,
    checkpoints: storage.campaign.checkpoints,
    saveCheckpoint: session.saveCheckpoint,
    listScopedCharacterSummaries: () => actors.characterScope.listSummaries(),
    characterService,
    cadenceService: session.cadence.cadenceService,
    resolutionService: campaignRuntime.resolution.resolutionService
  };
}

/**
 * Builds the session-scope modules on a campaign runtime, plus `saveCheckpoint` and the one
 * `ToolContext` for the tool registry, the same for every caller of the registry, in the live
 * session and in the MCP server process alike.
 */
export function createSessionRuntime(
  campaignRuntime: CampaignRuntime,
  input: SessionRuntimeInput
): SessionRuntime {
  const { storage, campaign, system, actors } = campaignRuntime;
  const { sessionId } = input;
  const cadence = new CadenceSessionModule({
    scope: {
      sessionId,
      getEventMetadata: input.getEventMetadata,
      transaction: storage.transaction,
      system
    },
    cadence: storage.cadence,
    audit: storage.audit,
    actors
  });
  const campaignSession = new CampaignSessionModule(
    { sessionId, campaignId: campaign.id, dataDir: storage.dataDir },
    storage.campaign,
    storage.audit
  );
  const saveCheckpoint = buildSaveCheckpoint(campaignRuntime, sessionId);

  return {
    campaignRuntime,
    sessionId,
    cadence,
    campaign: campaignSession,
    saveCheckpoint,
    toolContext: buildToolContext(campaignRuntime, { cadence, saveCheckpoint }, input)
  };
}

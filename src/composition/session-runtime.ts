import { ActorsSessionModule } from '#domains/actors/index.js';
import { CadenceSessionModule } from '#domains/cadence/index.js';
import { CampaignSessionModule } from '#domains/campaign/index.js';
import { NarrativeSessionModule } from '#domains/narrative/index.js';
import type { ToolEventMetadata } from '#tools/context.js';
import { ToolsModule } from '#tools/tools-module.js';
import type { CampaignRuntime } from './campaign-runtime.js';

/**
 * The session scope: the campaign scope it was built on, the session-scope module of each domain,
 * and the session's tools.
 */
export type SessionRuntime = {
  campaignRuntime: CampaignRuntime;
  sessionId: string;
  actors: ActorsSessionModule;
  narrative: NarrativeSessionModule;
  cadence: CadenceSessionModule;
  campaign: CampaignSessionModule;
  tools: ToolsModule;
};

export type SessionRuntimeInput = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => ToolEventMetadata | undefined;
  turnContextAvailable: boolean;
  /** Saves a checkpoint of the session; the use case the `save_checkpoint` tool runs. */
  saveCheckpoint: (label: string) => Promise<string>;
};

/**
 * Builds the session-scope modules on a campaign runtime, each after the modules it receives, and
 * last the tools module over all three scopes. Its registry is the same for every caller, in the
 * live session and in the MCP server process alike.
 */
export function createSessionRuntime(
  campaignRuntime: CampaignRuntime,
  input: SessionRuntimeInput
): SessionRuntime {
  const { storage, campaign, system } = campaignRuntime;
  const { sessionId, getEventMetadata } = input;
  const actors = new ActorsSessionModule(
    { sessionId, getEventMetadata },
    storage.actors,
    storage.audit
  );
  const narrative = new NarrativeSessionModule(
    { sessionId, transaction: storage.transaction },
    storage.narrative,
    storage.audit
  );
  const cadence = new CadenceSessionModule({
    scope: { sessionId, getEventMetadata, transaction: storage.transaction, system },
    cadence: storage.cadence,
    audit: storage.audit,
    actors: campaignRuntime.actors
  });
  const campaignSession = new CampaignSessionModule(
    { sessionId, campaignId: campaign.id, dataDir: storage.dataDir },
    storage.campaign,
    storage.audit
  );
  const tools = new ToolsModule({
    scope: {
      campaignId: campaign.id,
      sessionId,
      systemModuleId: campaign.systemModuleId,
      systemModuleVersion: campaign.systemModuleVersion,
      rulesPackId: campaignRuntime.rulesPack.id,
      turnContextAvailable: input.turnContextAvailable,
      transaction: storage.transaction,
      getEventMetadata,
      saveCheckpoint: input.saveCheckpoint
    },
    audit: storage.audit,
    rules: storage.rules,
    actors: storage.actors,
    campaign: storage.campaign,
    narrative: storage.narrative,
    actorsCampaign: campaignRuntime.actors,
    narrativeCampaign: campaignRuntime.narrative,
    resolutionCampaign: campaignRuntime.resolution,
    actorsSession: actors,
    narrativeSession: narrative,
    cadenceSession: cadence
  });

  return {
    campaignRuntime,
    sessionId,
    actors,
    narrative,
    cadence,
    campaign: campaignSession,
    tools
  };
}

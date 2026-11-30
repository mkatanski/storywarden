import { HostCampaignTools } from './host-campaign.tools';
import { HostCharacterTools } from './host-character.tools';
import { HostOwnerTools } from './host-owner.tools';
import { HostSessionTools } from './host-session.tools';

/**
 * Play's own tool classes, in registration order, whose tools take the client connection
 * (`HostConnection`) as the context of each call, not a session. `tools/list` of the MCP server
 * lists their tools before the session tools. They stay out of `TOOL_PROVIDERS`, so the external
 * GM's wrapper (`ExternalGmToolRegistries`) never runs one: a play command that queues a turn
 * change, called from inside a queued call, would wait for that call forever.
 */
export const HOST_TOOL_PROVIDERS = [
  HostCampaignTools,
  HostCharacterTools,
  HostSessionTools,
  HostOwnerTools
] as const;

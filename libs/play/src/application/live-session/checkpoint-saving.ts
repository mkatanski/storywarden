import { buildCheckpointSnapshot, DEFAULT_SCENE_STATE } from '@storywarden/campaigns';
import { promiseTry } from '@storywarden/shared/util';
import type { CampaignScope } from '../scopes';

/**
 * Saves a checkpoint of the session's party, recap, recent dialogue and scene under `label`,
 * records `checkpoint_saved`, and returns the checkpoint id. Rejects when the session row is
 * missing. The live session, the MCP server process and module examples hand it to the session
 * scope, which gives it to the `save_checkpoint` tool.
 */
export function saveSessionCheckpoint(
  campaignScope: CampaignScope,
  sessionId: string,
  label: string
): Promise<string> {
  const { appScope, campaign, campaignContext } = campaignScope;
  const { characterScope } = appScope.characters;
  const { sessions, checkpoints } = appScope.campaign;
  const { eventLog } = appScope;

  return promiseTry(() => {
    const session = sessions.get(sessionId);

    if (!session) {
      throw new Error(`Missing session: ${sessionId}`);
    }

    const snapshot = buildCheckpointSnapshot({
      campaignId: campaign.id,
      recap: session.recap,
      scene: sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE,
      sessionId,
      characters: { listSummaries: () => characterScope.listSummaries(campaignContext) },
      events: eventLog
    });
    const checkpointId = checkpoints.save(label, snapshot);

    eventLog.append(sessionId, 'checkpoint_saved', {
      checkpointId,
      label
    });

    return checkpointId;
  });
}

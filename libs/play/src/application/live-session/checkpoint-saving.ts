import { buildCheckpointSnapshot, DEFAULT_SCENE_STATE } from '#domains/campaign/index.js';
import { promiseTry } from '#shared/promise-try.js';
import type { CampaignScope } from '../scopes/index.js';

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
  const { appScope, campaign } = campaignScope;
  const { characterScope } = campaignScope.actors;
  const { sessions, checkpoints } = appScope.campaign;
  const { eventLog } = appScope.audit;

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
      characters: characterScope,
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

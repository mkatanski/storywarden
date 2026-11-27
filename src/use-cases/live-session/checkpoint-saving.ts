import type { CampaignRuntime } from '#composition/index.js';
import { buildCheckpointSnapshot, DEFAULT_SCENE_STATE } from '#domains/campaign/index.js';
import { promiseTry } from '#shared/promise-try.js';

/**
 * Saves a checkpoint of the session's party, recap, recent dialogue and scene under `label`,
 * records `checkpoint_saved`, and returns the checkpoint id. Rejects when the session row is
 * missing. The live session, the MCP server process and module examples hand it to the session
 * runtime, which gives it to the `save_checkpoint` tool.
 */
export function saveSessionCheckpoint(
  campaignRuntime: CampaignRuntime,
  sessionId: string,
  label: string
): Promise<string> {
  const { storage, campaign } = campaignRuntime;
  const { characterScope } = campaignRuntime.actors;
  const { sessions, checkpoints } = storage.campaign;
  const { eventLog } = storage.audit;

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

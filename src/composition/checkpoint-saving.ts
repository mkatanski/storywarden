import { buildCheckpointSnapshot, DEFAULT_SCENE_STATE } from '#domains/campaign/index.js';
import { promiseTry } from '#shared/promise-try.js';
import type { CampaignRuntime } from './campaign-runtime.js';

/**
 * Saves a checkpoint of the session's party, recap, recent dialogue and scene, and records
 * `checkpoint_saved`. It moves into the use cases in SW-66 part 2.
 */
export function buildSaveCheckpoint(campaignRuntime: CampaignRuntime, sessionId: string) {
  const { storage, campaign } = campaignRuntime;
  const { characterScope } = campaignRuntime.actors;
  const { sessions, checkpoints } = storage.campaign;
  const { eventLog } = storage.audit;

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

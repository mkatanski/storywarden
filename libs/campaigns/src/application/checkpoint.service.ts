import { Injectable } from '@nestjs/common';
import type { SessionContext } from '@storywarden/shared/domain';
import { EventLogRepository } from '@storywarden/audit';
import { CharacterScope } from '@storywarden/characters';
import { CheckpointRepository } from './ports/checkpoint.repository';
import { SessionRepository } from './ports/session.repository';
import { buildCheckpointSnapshot, DEFAULT_SCENE_STATE } from './session-records';

/**
 * Saves checkpoints of a session: the campaign's party, the session's recap, recent dialogue and
 * scene, under a label. The `save_checkpoint` tool and the live session's command save through it.
 */
@Injectable()
export class CheckpointService {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly checkpoints: CheckpointRepository,
    private readonly eventLog: EventLogRepository,
    private readonly characterScope: CharacterScope
  ) {}

  /**
   * Saves a checkpoint of the session under `label`, records `checkpoint_saved`, and returns the
   * checkpoint id. Throws when the session row is missing.
   */
  save(session: SessionContext, label: string): string {
    const { sessionId } = session;
    const record = this.sessions.get(sessionId);

    if (!record) {
      throw new Error(`Missing session: ${sessionId}`);
    }

    const scene = this.sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
    const snapshot = buildCheckpointSnapshot({
      party: this.characterScope.listSummaries(session),
      recap: record.recap,
      scene,
      sessionId,
      events: this.eventLog
    });
    const checkpointId = this.checkpoints.save(label, snapshot);

    this.eventLog.append(sessionId, 'checkpoint_saved', {
      checkpointId,
      label
    });

    return checkpointId;
  }
}

import type { SessionRuntime, Storage } from '../../../runtime/index.js';
import type { LiveCommandHandler, TranscriptCommandHandler } from '../types.js';

export type CheckpointCommandDeps = {
  saveCheckpoint: SessionRuntime['saveCheckpoint'];
};

export type TranscriptCheckpointCommandDeps = {
  sessionId: string;
  checkpointService: Storage['checkpoints'];
  eventLog: Storage['eventLog'];
  /** Collects every checkpoint the transcript saves. */
  checkpoints: Array<{ id: string; label: string }>;
};

/** `/checkpoint <label>`: saves a session snapshot through the session runtime. */
export function createCheckpointCommandHandler(deps: CheckpointCommandDeps): LiveCommandHandler {
  const { saveCheckpoint } = deps;

  return async (args) => {
    const label = args.join(' ').trim();

    if (!label) {
      return { output: 'Usage: /checkpoint <label>' };
    }

    const checkpointId = await saveCheckpoint(label);

    return {
      output: `Checkpoint saved: ${label}`,
      checkpoint: { id: checkpointId, label }
    };
  };
}

/** `/checkpoint <label>` in a transcript: saves the transcript so far as the snapshot. */
export function createTranscriptCheckpointCommandHandler(
  deps: TranscriptCheckpointCommandDeps
): TranscriptCommandHandler {
  const { sessionId, checkpointService, eventLog, checkpoints } = deps;

  return (args, transcript) => {
    const label = args.join(' ').trim();

    if (!label) {
      return { output: 'Usage: /checkpoint <label>' };
    }

    const checkpointId = checkpointService.save(label, {
      label,
      transcript
    });
    const checkpoint = { id: checkpointId, label };

    checkpoints.push(checkpoint);
    eventLog.append(sessionId, 'checkpoint_saved', { label, checkpointId });

    return {
      output: `Checkpoint saved: ${label}`,
      checkpoint
    };
  };
}

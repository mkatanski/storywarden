import type { SessionRuntime } from '../../../runtime/index.js';
import type { LiveCommandHandler } from '../types.js';

export type CheckpointCommandDeps = {
  saveCheckpoint: SessionRuntime['saveCheckpoint'];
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

import type { SessionHandle } from '../../api/handles.js';
import type { LiveCommandHandler } from '../types.js';

/** Transitional `/checkpoint <label>` adapter over `saveCheckpoint`. */
export function createCheckpointCommandHandler(
  session: Pick<SessionHandle, 'saveCheckpoint'>
): LiveCommandHandler {
  return async (args) => {
    const label = args.join(' ').trim();

    if (!label) {
      return { output: 'Usage: /checkpoint <label>' };
    }

    const checkpoint = await session.saveCheckpoint(label);

    return {
      output: `Checkpoint saved: ${label}`,
      checkpoint
    };
  };
}

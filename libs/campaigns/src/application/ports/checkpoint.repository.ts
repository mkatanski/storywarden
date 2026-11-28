import type { CheckpointSummary } from '../../domain/checkpoint.types';

/** Named snapshots of play, saved during a session and loaded again by id. */
export abstract class CheckpointRepository {
  /** Saves the snapshot as JSON under a new id, and returns the id. */
  abstract save(label: string, snapshot: unknown): string;
  /** The snapshot saved under `id`, or `null` when there is none. */
  abstract load(id: string): unknown;
  /** The newest `limit` checkpoints, newest first. */
  abstract listRecent(limit?: number): CheckpointSummary[];
}

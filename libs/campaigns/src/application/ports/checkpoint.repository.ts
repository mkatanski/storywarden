import type { NewCheckpoint } from '../../domain/checkpoint.types';

/** Named snapshots of play, each saved in a session and loaded again by id in its campaign. */
export abstract class CheckpointRepository {
  /** Saves the snapshot as JSON under a new id, and returns the id. */
  abstract save(checkpoint: NewCheckpoint): string;
  /**
   * The snapshot saved under `id` in the campaign, or `null` when the campaign has none with the
   * id: a checkpoint of another campaign is not found.
   */
  abstract load(campaignId: string, id: string): unknown;
}

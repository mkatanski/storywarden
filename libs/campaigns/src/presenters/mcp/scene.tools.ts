import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import type { EventLogRepository } from '@storywarden/audit';
import { coerceSceneState, DEFAULT_SCENE_STATE } from '../../application/session-records';
import type { CheckpointService } from '../../infrastructure/persistence/sqlite-checkpoint.repository';
import type { SessionRepository } from '../../infrastructure/persistence/sqlite-session.repository';
import {
  characterSummaryOutputSchema,
  matchesSchema,
  nonEmptyStringInputSchema,
  Tool
} from '@storywarden/core/mcp';

const sceneStateSchema = z.object({
  locationId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  activeNpcIds: z.array(z.string()),
  openThreads: z.array(z.string()),
  round: z.number().int().min(0)
});

const checkpointSnapshotSchema = z.object({
  party: z.array(characterSummaryOutputSchema),
  recap: z.string(),
  recentDialogue: z.array(z.string()),
  scene: sceneStateSchema
});

const getSceneStateInput = z.object({});

const updateSceneStateInput = z.object({
  locationId: nonEmptyStringInputSchema.optional(),
  title: nonEmptyStringInputSchema.optional(),
  summary: z.string().optional(),
  activeNpcIds: z.array(z.string()).optional(),
  openThreads: z.array(z.string()).optional(),
  round: z.number().int().min(0).optional()
});

const updateSceneStateOutput = z.object({
  ok: z.literal(true),
  scene: sceneStateSchema
});

const saveCheckpointInput = z.object({
  label: nonEmptyStringInputSchema
});

const saveCheckpointOutput = z.object({
  checkpointId: z.string()
});

const loadCheckpointInput = z.object({
  checkpointId: nonEmptyStringInputSchema
});

const loadCheckpointOutput = z.object({
  checkpoint: checkpointSnapshotSchema.nullable()
});

/** What the scene tools use: the session, its scene state and event log, and its checkpoints. */
export type SceneToolsDeps = {
  sessionId: string;
  sessions: Pick<SessionRepository, 'getSceneState' | 'setSceneState'>;
  eventLog: Pick<EventLogRepository, 'append'>;
  checkpoints: Pick<CheckpointService, 'load'>;
  /** Saves a checkpoint of the session; the use case `save_checkpoint` runs. */
  saveCheckpoint: (label: string) => Promise<string>;
};

/** The tools for the session's scene state and its checkpoints. */
export class SceneTools {
  constructor(private readonly deps: SceneToolsDeps) {}

  @Tool({
    name: 'get_scene_state',
    description: 'Load the current persisted scene state.',
    input: getSceneStateInput,
    output: sceneStateSchema
  })
  getSceneState(): Promise<z.output<typeof sceneStateSchema>> {
    return promiseTry(() => this.currentScene());
  }

  @Tool({
    name: 'update_scene_state',
    description: 'Persist updates to the current scene state.',
    input: updateSceneStateInput,
    output: updateSceneStateOutput
  })
  updateSceneState(
    patch: z.output<typeof updateSceneStateInput>
  ): Promise<z.output<typeof updateSceneStateOutput>> {
    return promiseTry(() => {
      const scene = coerceSceneState(patch, this.currentScene());

      this.deps.sessions.setSceneState(this.deps.sessionId, scene);
      this.deps.eventLog.append(this.deps.sessionId, 'scene_updated', scene);

      return { ok: true as const, scene };
    });
  }

  @Tool({
    name: 'save_checkpoint',
    description: 'Persist a recoverable checkpoint before major changes.',
    input: saveCheckpointInput,
    output: saveCheckpointOutput
  })
  async saveCheckpoint({
    label
  }: z.output<typeof saveCheckpointInput>): Promise<z.output<typeof saveCheckpointOutput>> {
    return { checkpointId: await this.deps.saveCheckpoint(label) };
  }

  @Tool({
    name: 'load_checkpoint',
    description: 'Load a previously saved checkpoint by identifier.',
    input: loadCheckpointInput,
    output: loadCheckpointOutput
  })
  loadCheckpoint({
    checkpointId
  }: z.output<typeof loadCheckpointInput>): Promise<z.output<typeof loadCheckpointOutput>> {
    return promiseTry(() => {
      const checkpoint = this.deps.checkpoints.load(checkpointId);

      if (checkpoint !== null && !matchesSchema(checkpointSnapshotSchema, checkpoint)) {
        throw new Error(`Invalid checkpoint snapshot: ${checkpointId}`);
      }

      return { checkpoint };
    });
  }

  private currentScene() {
    return this.deps.sessions.getSceneState(this.deps.sessionId) ?? DEFAULT_SCENE_STATE;
  }
}

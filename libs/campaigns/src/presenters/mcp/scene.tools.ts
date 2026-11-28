import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import type { EventLogRepository } from '@storywarden/audit';
import type { CheckpointService } from '../../application/checkpoint.service';
import type { CheckpointRepository } from '../../application/ports/checkpoint.repository';
import type { SessionRepository } from '../../application/ports/session.repository';
import { coerceSceneState, DEFAULT_SCENE_STATE } from '../../application/session-records';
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

/**
 * What the scene tools use: the session of each call, its scene state and event log, the
 * checkpoint service that saves a checkpoint of it, and the checkpoints it loads.
 */
export type SceneToolsDeps = {
  /** The session the tools serve, with the turn in progress at the moment of the call. */
  session: () => SessionContext;
  sessions: Pick<SessionRepository, 'getSceneState' | 'setSceneState'>;
  eventLog: Pick<EventLogRepository, 'append'>;
  checkpointService: Pick<CheckpointService, 'save'>;
  checkpoints: Pick<CheckpointRepository, 'load'>;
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
    return promiseTry(() => this.currentScene(this.deps.session().sessionId));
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
      const { sessionId } = this.deps.session();
      const scene = coerceSceneState(patch, this.currentScene(sessionId));

      this.deps.sessions.setSceneState(sessionId, scene);
      this.deps.eventLog.append(sessionId, 'scene_updated', scene);

      return { ok: true as const, scene };
    });
  }

  @Tool({
    name: 'save_checkpoint',
    description: 'Persist a recoverable checkpoint before major changes.',
    input: saveCheckpointInput,
    output: saveCheckpointOutput
  })
  saveCheckpoint({
    label
  }: z.output<typeof saveCheckpointInput>): Promise<z.output<typeof saveCheckpointOutput>> {
    return promiseTry(() => ({
      checkpointId: this.deps.checkpointService.save(this.deps.session(), label)
    }));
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

  private currentScene(sessionId: string) {
    return this.deps.sessions.getSceneState(sessionId) ?? DEFAULT_SCENE_STATE;
  }
}

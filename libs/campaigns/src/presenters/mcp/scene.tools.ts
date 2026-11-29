import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { SaveCheckpointCommand } from '../../application/commands/save-checkpoint.command';
import { UpdateSceneCommand } from '../../application/commands/update-scene.command';
import { GetCheckpointQuery } from '../../application/queries/get-checkpoint.query';
import { GetSceneStateQuery } from '../../application/queries/get-scene-state.query';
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
 * The tools for the session's scene, whose updates the session's event log records, and its
 * checkpoints, of which a load finds only the campaign's. Each dispatches a command or a query of
 * the campaigns context.
 */
@Injectable()
export class SceneTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'get_scene_state',
    description: 'Load the current persisted scene state.',
    input: getSceneStateInput,
    output: sceneStateSchema,
    readOnly: true
  })
  getSceneState(
    _input: z.output<typeof getSceneStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof sceneStateSchema>> {
    return this.queryBus.execute(new GetSceneStateQuery(session));
  }

  @Tool({
    name: 'update_scene_state',
    description: 'Persist updates to the current scene state.',
    input: updateSceneStateInput,
    output: updateSceneStateOutput
  })
  async updateSceneState(
    patch: z.output<typeof updateSceneStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof updateSceneStateOutput>> {
    const scene = await this.commandBus.execute(new UpdateSceneCommand(session, patch));

    return { ok: true as const, scene };
  }

  @Tool({
    name: 'save_checkpoint',
    description: 'Persist a recoverable checkpoint before major changes.',
    input: saveCheckpointInput,
    output: saveCheckpointOutput
  })
  async saveCheckpoint(
    { label }: z.output<typeof saveCheckpointInput>,
    session: SessionContext
  ): Promise<z.output<typeof saveCheckpointOutput>> {
    return {
      checkpointId: await this.commandBus.execute(new SaveCheckpointCommand(session, label))
    };
  }

  @Tool({
    name: 'load_checkpoint',
    description: 'Load a previously saved checkpoint by identifier.',
    input: loadCheckpointInput,
    output: loadCheckpointOutput,
    readOnly: true
  })
  async loadCheckpoint(
    { checkpointId }: z.output<typeof loadCheckpointInput>,
    session: SessionContext
  ): Promise<z.output<typeof loadCheckpointOutput>> {
    const checkpoint = await this.queryBus.execute(new GetCheckpointQuery(session, checkpointId));

    if (checkpoint !== null && !matchesSchema(checkpointSnapshotSchema, checkpoint)) {
      throw new Error(`Invalid checkpoint snapshot: ${checkpointId}`);
    }

    return { checkpoint };
  }
}

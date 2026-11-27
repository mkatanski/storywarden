import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { coerceSceneState, DEFAULT_SCENE_STATE } from '#domains/campaign/sessions/support.js';
import { defineTool, type Tool } from './define-tool.js';
import {
  characterSummaryOutputSchema,
  matchesSchema,
  nonEmptyStringInputSchema
} from './schemas.js';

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

export const sceneTools: readonly Tool[] = [
  defineTool({
    name: 'get_scene_state',
    description: 'Load the current persisted scene state.',
    input: z.object({}),
    output: sceneStateSchema,
    handler: (_input, ctx) =>
      promiseTry(() => ctx.sessions.getSceneState(ctx.sessionId) ?? DEFAULT_SCENE_STATE)
  }),
  defineTool({
    name: 'update_scene_state',
    description: 'Persist updates to the current scene state.',
    input: z.object({
      locationId: nonEmptyStringInputSchema.optional(),
      title: nonEmptyStringInputSchema.optional(),
      summary: z.string().optional(),
      activeNpcIds: z.array(z.string()).optional(),
      openThreads: z.array(z.string()).optional(),
      round: z.number().int().min(0).optional()
    }),
    output: z.object({
      ok: z.literal(true),
      scene: sceneStateSchema
    }),
    handler: (patch, ctx) =>
      promiseTry(() => {
        const current = ctx.sessions.getSceneState(ctx.sessionId) ?? DEFAULT_SCENE_STATE;
        const scene = coerceSceneState(patch, current);

        ctx.sessions.setSceneState(ctx.sessionId, scene);
        ctx.eventLog.append(ctx.sessionId, 'scene_updated', scene);

        return { ok: true as const, scene };
      })
  }),
  defineTool({
    name: 'save_checkpoint',
    description: 'Persist a recoverable checkpoint before major changes.',
    input: z.object({
      label: nonEmptyStringInputSchema
    }),
    output: z.object({
      checkpointId: z.string()
    }),
    handler: async ({ label }, ctx) => ({ checkpointId: await ctx.saveCheckpoint(label) })
  }),
  defineTool({
    name: 'load_checkpoint',
    description: 'Load a previously saved checkpoint by identifier.',
    input: z.object({
      checkpointId: nonEmptyStringInputSchema
    }),
    output: z.object({
      checkpoint: checkpointSnapshotSchema.nullable()
    }),
    handler: ({ checkpointId }, ctx) =>
      promiseTry(() => {
        const checkpoint = ctx.checkpoints.load(checkpointId);

        if (checkpoint !== null && !matchesSchema(checkpointSnapshotSchema, checkpoint)) {
          throw new Error(`Invalid checkpoint snapshot: ${checkpointId}`);
        }

        return { checkpoint };
      })
  })
];

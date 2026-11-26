import * as z from 'zod';
import type {
  RecoveryApplicationResult,
  RecoveryContext
} from '../character-state/recovery-service.js';
import { promiseTry } from '../core/promise-try.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { ToolContext } from './context.js';
import { defineTool, type Tool } from './define-tool.js';
import { removeEffectResultSchema } from './effects.js';
import { resourceMutationSchema } from './runtime-state.js';
import { nonEmptyStringInputSchema, stringOrIntIdInputSchema } from './schemas.js';
import { characterSubject, withCharacterId } from './support/character-subject.js';
import {
  aggregateRuntimeEventVisibility,
  appendEffectStateChangedEvent,
  appendResourceStateChangedEvent
} from './support/runtime-events.js';
import { assertScopedSubject } from './support/scope.js';

const recoveryContextInputSchema = z.object({
  elapsed: z.object({
    unit: nonEmptyStringInputSchema,
    amount: z.number().int().positive()
  }),
  interrupted: z.boolean()
});

export function applySubjectRecovery(
  ctx: ToolContext,
  input: {
    subject: RuntimeSubjectRef;
    recoveryId: string;
    context: RecoveryContext;
    reasonCode: string;
  }
): RecoveryApplicationResult {
  const { subject, recoveryId, context, reasonCode } = input;
  const metadata = ctx.getEventMetadata();

  assertScopedSubject(ctx, subject);

  const result = ctx.recoveryService.applyRecovery({ subject, recoveryId, context, reasonCode });

  for (const resourceChange of result.resourceChanges) {
    appendResourceStateChangedEvent({
      eventLog: ctx.eventLog,
      metadata,
      result: resourceChange,
      sessionId: ctx.sessionId,
      source: 'recovery'
    });
  }

  for (const effectChange of result.effectChanges) {
    const effect = ctx.effectRepo.get(effectChange.effectStateId);

    appendEffectStateChangedEvent({
      eventLog: ctx.eventLog,
      metadata,
      sessionId: ctx.sessionId,
      effectStateId: effectChange.effectStateId,
      subject: effectChange.subject,
      effectId: effectChange.effectId,
      changeKind: 'removed',
      beforeStatus: 'active',
      afterStatus: 'removed',
      exclusiveSlotKey: effect?.exclusiveSlotKey ?? null,
      reasonCode: effectChange.reasonCode,
      visibility: effectChange.visibility,
      source: 'recovery'
    });
  }

  ctx.eventLog.append(
    ctx.sessionId,
    'recovery_applied',
    { ...result, context },
    aggregateRuntimeEventVisibility([
      ...result.resourceChanges.map((change) => change.visibility),
      ...result.effectChanges.map((change) => change.visibility)
    ]),
    metadata
  );

  return result;
}

export const recoveryTools: readonly Tool[] = [
  defineTool({
    name: 'apply_recovery',
    description: 'Apply a module-defined recovery to runtime resources and effects.',
    input: z.object({
      characterId: nonEmptyStringInputSchema,
      recoveryId: stringOrIntIdInputSchema,
      context: recoveryContextInputSchema,
      reasonCode: nonEmptyStringInputSchema
    }),
    output: z.object({
      characterId: z.string().min(1),
      recoveryId: z.string().min(1),
      reasonCode: z.string().min(1),
      resourceChanges: z.array(resourceMutationSchema),
      effectChanges: z.array(removeEffectResultSchema)
    }),
    handler: ({ characterId, recoveryId, context, reasonCode }, ctx) =>
      promiseTry(() => {
        const result = ctx.transaction(() =>
          applySubjectRecovery(ctx, {
            subject: characterSubject(characterId),
            recoveryId,
            context,
            reasonCode
          })
        );

        return {
          ...withCharacterId(result, characterId),
          resourceChanges: result.resourceChanges.map((change) =>
            withCharacterId(change, characterId)
          ),
          effectChanges: result.effectChanges.map((change) => withCharacterId(change, characterId))
        };
      })
  })
];

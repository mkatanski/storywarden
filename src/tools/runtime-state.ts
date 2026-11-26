import * as z from 'zod';
import { visibilitySchema } from '../audit/types.js';
import type { ResourceMutationResult } from '../character-state/resource-state-service.js';
import { promiseTry } from '../core/promise-try.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type { ToolContext } from './context.js';
import { defineTool, type Tool } from './define-tool.js';
import { nonEmptyStringInputSchema } from './schemas.js';
import { characterSubject, withCharacterId } from './support/character-subject.js';
import { appendResourceStateChangedEvent } from './support/runtime-events.js';
import { assertScopedSubject } from './support/scope.js';

export const runtimeResourceStateSchema = z.object({
  characterId: z.string().min(1),
  resourceId: z.string().min(1),
  currentValue: z.number().int(),
  maxValue: z.number().int(),
  visibility: visibilitySchema
});

export const runtimeEffectStateSchema = z.object({
  id: z.string().min(1),
  characterId: z.string().min(1),
  effectId: z.string().min(1),
  status: z.enum(['active', 'expired', 'removed', 'superseded']),
  visibility: visibilitySchema,
  exclusiveSlotKey: z.string().min(1).optional(),
  durationJson: z.string(),
  stateJson: z.string()
});

export const runtimeStateEnvelopeSchema = z.object({
  characterId: z.string().min(1),
  resources: z.array(runtimeResourceStateSchema),
  effects: z.array(runtimeEffectStateSchema)
});

export const resourceMutationSchema = z.object({
  characterId: z.string().min(1),
  resourceId: z.string().min(1),
  changeKind: z.enum(['spent', 'restored', 'set']),
  before: z.object({
    currentValue: z.number().int(),
    maxValue: z.number().int()
  }),
  after: z.object({
    currentValue: z.number().int(),
    maxValue: z.number().int()
  }),
  reasonCode: z.string().min(1),
  visibility: visibilitySchema
});

function normalizeRuntimeEffectState<T extends { exclusiveSlotKey: string | null }>(effect: T) {
  const { exclusiveSlotKey, ...rest } = effect;

  return {
    ...rest,
    ...(exclusiveSlotKey ? { exclusiveSlotKey } : {})
  };
}

function maybeCharacterIdFromSubject(subject: RuntimeSubjectRef) {
  return subject.kind === 'character' ? subject.id : undefined;
}

export function getSubjectRuntimeState(ctx: ToolContext, subject: RuntimeSubjectRef) {
  const scopedSubject = assertScopedSubject(ctx, subject);

  return {
    subject: scopedSubject,
    resources: ctx.resourceStateService.listResources(scopedSubject).map((resource) => ({
      subject: resource.subject,
      ...(maybeCharacterIdFromSubject(resource.subject)
        ? { characterId: resource.subject.id }
        : {}),
      resourceId: resource.resourceId,
      currentValue: resource.currentValue,
      maxValue: resource.maxValue,
      visibility: resource.visibility
    })),
    effects: ctx.effectStateService.listEffects(scopedSubject).map((effect) =>
      normalizeRuntimeEffectState({
        id: effect.id,
        subject: effect.subject,
        ...(maybeCharacterIdFromSubject(effect.subject) ? { characterId: effect.subject.id } : {}),
        effectId: effect.effectId,
        status: effect.status,
        visibility: effect.visibility,
        exclusiveSlotKey: effect.exclusiveSlotKey,
        durationJson: effect.durationJson,
        stateJson: effect.stateJson
      })
    )
  };
}

export type SubjectRuntimeState = ReturnType<typeof getSubjectRuntimeState>;

type ResourceAmountInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

function mutateSubjectResource(
  ctx: ToolContext,
  subject: RuntimeSubjectRef,
  mutate: () => ResourceMutationResult
): ResourceMutationResult {
  const metadata = ctx.getEventMetadata();

  assertScopedSubject(ctx, subject);

  const result = mutate();

  appendResourceStateChangedEvent({
    eventLog: ctx.eventLog,
    metadata,
    result,
    sessionId: ctx.sessionId,
    source: 'runtime_tool'
  });

  return result;
}

export function spendSubjectResource(
  ctx: ToolContext,
  input: ResourceAmountInput
): ResourceMutationResult {
  return mutateSubjectResource(ctx, input.subject, () =>
    ctx.resourceStateService.spendResource(input)
  );
}

export function restoreSubjectResource(
  ctx: ToolContext,
  input: ResourceAmountInput
): ResourceMutationResult {
  return mutateSubjectResource(ctx, input.subject, () =>
    ctx.resourceStateService.restoreResource(input)
  );
}

export function setSubjectResourceValue(
  ctx: ToolContext,
  input: { subject: RuntimeSubjectRef; resourceId: string; value: number; reasonCode: string }
): ResourceMutationResult {
  return mutateSubjectResource(ctx, input.subject, () =>
    ctx.resourceStateService.setResourceValue(input)
  );
}

const resourceAmountInputSchema = z.object({
  characterId: nonEmptyStringInputSchema,
  resourceId: nonEmptyStringInputSchema,
  amount: z.number().int().min(1),
  reasonCode: nonEmptyStringInputSchema
});

export const runtimeStateTools: readonly Tool[] = [
  defineTool({
    name: 'get_character_runtime_state',
    description: 'Return live runtime resources and active effects for one character.',
    input: z.object({
      characterId: nonEmptyStringInputSchema
    }),
    output: runtimeStateEnvelopeSchema,
    handler: ({ characterId }, ctx) =>
      promiseTry(() => {
        const runtimeState = getSubjectRuntimeState(ctx, characterSubject(characterId));

        return {
          characterId,
          resources: runtimeState.resources.map((resource) => ({ ...resource, characterId })),
          effects: runtimeState.effects.map((effect) => ({ ...effect, characterId }))
        };
      })
  }),
  defineTool({
    name: 'spend_resource',
    description: 'Spend a live runtime resource from a character.',
    input: resourceAmountInputSchema,
    output: resourceMutationSchema,
    handler: ({ characterId, resourceId, amount, reasonCode }, ctx) =>
      promiseTry(() =>
        withCharacterId(
          ctx.transaction(() =>
            spendSubjectResource(ctx, {
              subject: characterSubject(characterId),
              resourceId,
              amount,
              reasonCode
            })
          ),
          characterId
        )
      )
  }),
  defineTool({
    name: 'restore_resource',
    description: 'Restore a live runtime resource for a character.',
    input: resourceAmountInputSchema,
    output: resourceMutationSchema,
    handler: ({ characterId, resourceId, amount, reasonCode }, ctx) =>
      promiseTry(() =>
        withCharacterId(
          ctx.transaction(() =>
            restoreSubjectResource(ctx, {
              subject: characterSubject(characterId),
              resourceId,
              amount,
              reasonCode
            })
          ),
          characterId
        )
      )
  }),
  defineTool({
    name: 'set_resource_value',
    description: 'Set a live runtime resource to an exact value.',
    input: z.object({
      characterId: nonEmptyStringInputSchema,
      resourceId: nonEmptyStringInputSchema,
      value: z.number().int().min(0),
      reasonCode: nonEmptyStringInputSchema
    }),
    output: resourceMutationSchema,
    handler: ({ characterId, resourceId, value, reasonCode }, ctx) =>
      promiseTry(() =>
        withCharacterId(
          ctx.transaction(() =>
            setSubjectResourceValue(ctx, {
              subject: characterSubject(characterId),
              resourceId,
              value,
              reasonCode
            })
          ),
          characterId
        )
      )
  })
];

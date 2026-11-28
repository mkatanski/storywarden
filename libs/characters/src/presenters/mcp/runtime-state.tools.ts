import * as z from 'zod';
import {
  visibilitySchema,
  type RuntimeSubjectRef,
  type SessionContext
} from '@storywarden/shared/domain';
import type { CharacterScope } from '../../application/characters/character-scope';
import type { EffectStateService } from '../../application/state/effect-state.service';
import type {
  ResourceMutationResult,
  ResourceStateService
} from '../../application/state/resource-state.service';
import type { EventLogRepository } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import { appendResourceStateChangedEvent } from './runtime-state-events';
import { assertScopedSubject, characterSubject } from './runtime-subjects';

export const runtimeResourceStateSchema = z.object({
  subject: runtimeSubjectRefOutputSchema,
  resourceId: z.string().min(1),
  currentValue: z.number().int(),
  maxValue: z.number().int(),
  visibility: visibilitySchema
});

export const runtimeEffectStateSchema = z.object({
  id: z.string().min(1),
  subject: runtimeSubjectRefOutputSchema,
  effectId: z.string().min(1),
  status: z.enum(['active', 'expired', 'removed', 'superseded']),
  visibility: visibilitySchema,
  exclusiveSlotKey: z.string().min(1).optional(),
  durationJson: z.string(),
  stateJson: z.string()
});

export const runtimeStateEnvelopeSchema = z.object({
  subject: runtimeSubjectRefOutputSchema,
  resources: z.array(runtimeResourceStateSchema),
  effects: z.array(runtimeEffectStateSchema)
});

export const resourceMutationSchema = z.object({
  subject: runtimeSubjectRefOutputSchema,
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

const getCharacterRuntimeStateInput = z.object({
  characterId: nonEmptyStringInputSchema
});

const resourceAmountInput = z.object({
  characterId: nonEmptyStringInputSchema,
  resourceId: nonEmptyStringInputSchema,
  amount: z.number().int().min(1),
  reasonCode: nonEmptyStringInputSchema
});

const setResourceValueInput = z.object({
  characterId: nonEmptyStringInputSchema,
  resourceId: nonEmptyStringInputSchema,
  value: z.number().int().min(0),
  reasonCode: nonEmptyStringInputSchema
});

type ResourceAmountInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  amount: number;
  reasonCode: string;
};

type ResourceValueInput = {
  subject: RuntimeSubjectRef;
  resourceId: string;
  value: number;
  reasonCode: string;
};

function normalizeRuntimeEffectState<T extends { exclusiveSlotKey: string | null }>(effect: T) {
  const { exclusiveSlotKey, ...rest } = effect;

  return {
    ...rest,
    ...(exclusiveSlotKey ? { exclusiveSlotKey } : {})
  };
}

/**
 * What the runtime-state tools use: the session of each call, the character scope, the event log
 * and transaction runner, and the resource and effect state services.
 */
export type RuntimeStateToolsDeps = {
  /** The session the tools serve, with the turn in progress at the moment of the call. */
  session: () => SessionContext;
  characterScope: Pick<CharacterScope, 'require'>;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
  resourceStateService: Pick<
    ResourceStateService,
    'listResources' | 'restoreResource' | 'setResourceValue' | 'spendResource'
  >;
  effectStateService: Pick<EffectStateService, 'listEffects'>;
};

/** The tools for a character's live runtime resources and effects. */
export class RuntimeStateTools {
  constructor(private readonly deps: RuntimeStateToolsDeps) {}

  @Tool({
    name: 'get_character_runtime_state',
    description: 'Return live runtime resources and active effects for one character.',
    input: getCharacterRuntimeStateInput,
    output: runtimeStateEnvelopeSchema
  })
  getCharacterRuntimeState({
    characterId
  }: z.output<typeof getCharacterRuntimeStateInput>): Promise<
    z.output<typeof runtimeStateEnvelopeSchema>
  > {
    return promiseTry(() => this.getSubjectRuntimeState(characterSubject(characterId)));
  }

  @Tool({
    name: 'spend_resource',
    description: 'Spend a live runtime resource from a character.',
    input: resourceAmountInput,
    output: resourceMutationSchema
  })
  spendResource({
    characterId,
    resourceId,
    amount,
    reasonCode
  }: z.output<typeof resourceAmountInput>): Promise<z.output<typeof resourceMutationSchema>> {
    return promiseTry(() =>
      this.deps.transaction.run(() =>
        this.spendSubjectResource({
          subject: characterSubject(characterId),
          resourceId,
          amount,
          reasonCode
        })
      )
    );
  }

  @Tool({
    name: 'restore_resource',
    description: 'Restore a live runtime resource for a character.',
    input: resourceAmountInput,
    output: resourceMutationSchema
  })
  restoreResource({
    characterId,
    resourceId,
    amount,
    reasonCode
  }: z.output<typeof resourceAmountInput>): Promise<z.output<typeof resourceMutationSchema>> {
    return promiseTry(() =>
      this.deps.transaction.run(() =>
        this.restoreSubjectResource({
          subject: characterSubject(characterId),
          resourceId,
          amount,
          reasonCode
        })
      )
    );
  }

  @Tool({
    name: 'set_resource_value',
    description: 'Set a live runtime resource to an exact value.',
    input: setResourceValueInput,
    output: resourceMutationSchema
  })
  setResourceValue({
    characterId,
    resourceId,
    value,
    reasonCode
  }: z.output<typeof setResourceValueInput>): Promise<z.output<typeof resourceMutationSchema>> {
    return promiseTry(() =>
      this.deps.transaction.run(() =>
        this.setSubjectResourceValue({
          subject: characterSubject(characterId),
          resourceId,
          value,
          reasonCode
        })
      )
    );
  }

  /**
   * Spends a resource of a runtime subject and logs the change with the subject in its payload.
   * The tools pass a character subject; it runs in the caller's transaction.
   */
  private spendSubjectResource(input: ResourceAmountInput): ResourceMutationResult {
    return this.mutateSubjectResource(input.subject, (session) =>
      this.deps.resourceStateService.spendResource(session, input)
    );
  }

  /** Like `spendSubjectResource`, for restoring a resource. */
  private restoreSubjectResource(input: ResourceAmountInput): ResourceMutationResult {
    return this.mutateSubjectResource(input.subject, (session) =>
      this.deps.resourceStateService.restoreResource(session, input)
    );
  }

  /** Like `spendSubjectResource`, for setting a resource to an exact value. */
  private setSubjectResourceValue(input: ResourceValueInput): ResourceMutationResult {
    return this.mutateSubjectResource(input.subject, (session) =>
      this.deps.resourceStateService.setResourceValue(session, input)
    );
  }

  private getSubjectRuntimeState(subject: RuntimeSubjectRef) {
    const scopedSubject = assertScopedSubject(
      this.deps.characterScope,
      this.deps.session(),
      subject
    );

    return {
      subject: scopedSubject,
      resources: this.deps.resourceStateService.listResources(scopedSubject).map((resource) => ({
        subject: resource.subject,
        resourceId: resource.resourceId,
        currentValue: resource.currentValue,
        maxValue: resource.maxValue,
        visibility: resource.visibility
      })),
      effects: this.deps.effectStateService.listEffects(scopedSubject).map((effect) =>
        normalizeRuntimeEffectState({
          id: effect.id,
          subject: effect.subject,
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

  private mutateSubjectResource(
    subject: RuntimeSubjectRef,
    mutate: (session: SessionContext) => ResourceMutationResult
  ): ResourceMutationResult {
    const session = this.deps.session();

    assertScopedSubject(this.deps.characterScope, session, subject);

    const result = mutate(session);

    appendResourceStateChangedEvent({
      eventLog: this.deps.eventLog,
      metadata: session.turn,
      result,
      sessionId: session.sessionId,
      source: 'runtime_tool'
    });

    return result;
  }
}

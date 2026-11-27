import * as z from 'zod';
import type {
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryStateService,
  RuntimeSubjectEffectRepository,
  RuntimeSubjectRef
} from '#domains/actors/index.js';
import type { EventLog, EventMetadata } from '#domains/audit/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import { promiseTry } from '#shared/promise-try.js';
import { mostRestrictiveVisibility } from '#shared/visibility.js';
import { removeEffectResultSchema } from './effects.js';
import { resourceMutationSchema } from './runtime-state.js';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema
} from './schemas.js';
import { characterSubject } from './support/character-subject.js';
import {
  appendEffectStateChangedEvent,
  appendResourceStateChangedEvent
} from './support/runtime-events.js';
import { assertScopedSubject, type ScopeContext } from './support/scope.js';
import { Tool } from './tool-decorator.js';

const recoveryContextInputSchema = z.object({
  elapsed: z.object({
    unit: nonEmptyStringInputSchema,
    amount: z.number().int().positive()
  }),
  interrupted: z.boolean()
});

const applyRecoveryInput = z.object({
  characterId: nonEmptyStringInputSchema,
  recoveryId: stringOrIntIdInputSchema,
  context: recoveryContextInputSchema,
  reasonCode: nonEmptyStringInputSchema
});

const applyRecoveryOutput = z.object({
  subject: runtimeSubjectRefOutputSchema,
  recoveryId: z.string().min(1),
  reasonCode: z.string().min(1),
  resourceChanges: z.array(resourceMutationSchema),
  effectChanges: z.array(removeEffectResultSchema)
});

/**
 * What the recovery tools use: the campaign scope and its characters, the session's event log and
 * transaction runner, the stored effect states, and the recovery service.
 */
export type RecoveryToolsDeps = ScopeContext & {
  sessionId: string;
  transaction: TransactionRunner;
  eventLog: Pick<EventLog, 'append'>;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => EventMetadata | undefined;
  runtimeSubjectEffects: Pick<RuntimeSubjectEffectRepository, 'get'>;
  recoveryService: Pick<RecoveryStateService, 'applyRecovery'>;
};

/** The tool that applies a module-defined recovery to a character's resources and effects. */
export class RecoveryTools {
  constructor(private readonly deps: RecoveryToolsDeps) {}

  @Tool({
    name: 'apply_recovery',
    description: 'Apply a module-defined recovery to runtime resources and effects.',
    input: applyRecoveryInput,
    output: applyRecoveryOutput
  })
  applyRecovery({
    characterId,
    recoveryId,
    context,
    reasonCode
  }: z.output<typeof applyRecoveryInput>): Promise<z.output<typeof applyRecoveryOutput>> {
    return promiseTry(() =>
      this.deps.transaction(() =>
        this.applySubjectRecovery({
          subject: characterSubject(characterId),
          recoveryId,
          context,
          reasonCode
        })
      )
    );
  }

  private applySubjectRecovery(input: {
    subject: RuntimeSubjectRef;
    recoveryId: string;
    context: RecoveryContext;
    reasonCode: string;
  }): RecoveryApplicationResult {
    const { subject, recoveryId, context, reasonCode } = input;
    const metadata = this.deps.getEventMetadata();

    assertScopedSubject(this.deps, subject);

    const result = this.deps.recoveryService.applyRecovery({
      subject,
      recoveryId,
      context,
      reasonCode
    });

    for (const resourceChange of result.resourceChanges) {
      appendResourceStateChangedEvent({
        eventLog: this.deps.eventLog,
        metadata,
        result: resourceChange,
        sessionId: this.deps.sessionId,
        source: 'recovery'
      });
    }

    for (const effectChange of result.effectChanges) {
      const effect = this.deps.runtimeSubjectEffects.get(effectChange.effectStateId);

      appendEffectStateChangedEvent({
        eventLog: this.deps.eventLog,
        metadata,
        sessionId: this.deps.sessionId,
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

    this.deps.eventLog.append(
      this.deps.sessionId,
      'recovery_applied',
      { ...result, context },
      mostRestrictiveVisibility([
        ...result.resourceChanges.map((change) => change.visibility),
        ...result.effectChanges.map((change) => change.visibility)
      ]),
      metadata
    );

    return result;
  }
}

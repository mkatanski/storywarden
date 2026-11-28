import * as z from 'zod';
import type { CharacterScope } from '../../application/characters/character-scope';
import type {
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryStateService
} from '../../application/state/recovery-state.service';
import type { RuntimeSubjectEffectRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import { type RuntimeSubjectRef, mostRestrictiveVisibility } from '@storywarden/shared/domain';
import type { EventLogRepository, EventMetadata } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { removeEffectResultSchema } from './effect.tools';
import { resourceMutationSchema } from './runtime-state.tools';
import {
  nonEmptyStringInputSchema,
  runtimeSubjectRefOutputSchema,
  stringOrIntIdInputSchema,
  Tool
} from '@storywarden/core/mcp';
import {
  appendEffectStateChangedEvent,
  appendResourceStateChangedEvent
} from './runtime-state-events';
import { assertScopedSubject, characterSubject } from './runtime-subjects';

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
 * What the recovery tools use: the campaign's character scope, the session's event log and
 * transaction runner, the stored effect states, and the recovery service.
 */
export type RecoveryToolsDeps = {
  characterScope: Pick<CharacterScope, 'require'>;
  sessionId: string;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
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
      this.deps.transaction.run(() =>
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

    assertScopedSubject(this.deps.characterScope, subject);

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

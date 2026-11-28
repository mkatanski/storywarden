import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import { CharacterScope } from '../../application/characters/character-scope';
import {
  RecoveryStateService,
  type RecoveryApplicationResult,
  type RecoveryContext
} from '../../application/state/recovery-state.service';
import { RuntimeSubjectEffectRepository } from '../../application/ports/runtime-subject-effect.repository';
import {
  type RuntimeSubjectRef,
  type SessionContext,
  mostRestrictiveVisibility
} from '@storywarden/shared/domain';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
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
 * The tool that applies a module-defined recovery to the resources and effects of a character in
 * the campaign's character scope, through the recovery service; each change is logged.
 */
@Injectable()
export class RecoveryTools {
  constructor(
    private readonly characterScope: CharacterScope,
    private readonly runtimeSubjectEffects: RuntimeSubjectEffectRepository,
    private readonly recoveryService: RecoveryStateService,
    private readonly eventLog: EventLogRepository,
    private readonly transaction: TransactionRunner
  ) {}

  @Tool({
    name: 'apply_recovery',
    description: 'Apply a module-defined recovery to runtime resources and effects.',
    input: applyRecoveryInput,
    output: applyRecoveryOutput
  })
  applyRecovery(
    { characterId, recoveryId, context, reasonCode }: z.output<typeof applyRecoveryInput>,
    session: SessionContext
  ): Promise<z.output<typeof applyRecoveryOutput>> {
    return promiseTry(() =>
      this.transaction.run(() =>
        this.applySubjectRecovery(session, {
          subject: characterSubject(characterId),
          recoveryId,
          context,
          reasonCode
        })
      )
    );
  }

  private applySubjectRecovery(
    session: SessionContext,
    input: {
      subject: RuntimeSubjectRef;
      recoveryId: string;
      context: RecoveryContext;
      reasonCode: string;
    }
  ): RecoveryApplicationResult {
    const { subject, recoveryId, context, reasonCode } = input;
    const metadata = session.turn;

    assertScopedSubject(this.characterScope, session, subject);

    const result = this.recoveryService.applyRecovery(session, {
      subject,
      recoveryId,
      context,
      reasonCode
    });

    for (const resourceChange of result.resourceChanges) {
      appendResourceStateChangedEvent({
        eventLog: this.eventLog,
        metadata,
        result: resourceChange,
        sessionId: session.sessionId,
        source: 'recovery'
      });
    }

    for (const effectChange of result.effectChanges) {
      const effect = this.runtimeSubjectEffects.get(effectChange.effectStateId);

      appendEffectStateChangedEvent({
        eventLog: this.eventLog,
        metadata,
        sessionId: session.sessionId,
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

    this.eventLog.append(
      session.sessionId,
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

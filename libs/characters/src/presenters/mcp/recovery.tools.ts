import * as z from 'zod';
import type { CharacterScope } from '../../application/characters/character-scope';
import type {
  RecoveryApplicationResult,
  RecoveryContext,
  RecoveryStateService
} from '../../application/state/recovery-state.service';
import type { RuntimeSubjectEffectRepository } from '../../application/ports/runtime-subject-effect.repository';
import {
  type RuntimeSubjectRef,
  type SessionContext,
  mostRestrictiveVisibility
} from '@storywarden/shared/domain';
import type { EventLogRepository } from '@storywarden/audit';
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
 * What the recovery tools use: the session of each call, the character scope, the event log and
 * transaction runner, the stored effect states, and the recovery service.
 */
export type RecoveryToolsDeps = {
  /** The session the tools serve, with the turn in progress at the moment of the call. */
  session: () => SessionContext;
  characterScope: Pick<CharacterScope, 'require'>;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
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
    const session = this.deps.session();
    const metadata = session.turn;

    assertScopedSubject(this.deps.characterScope, session, subject);

    const result = this.deps.recoveryService.applyRecovery(session, {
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
        sessionId: session.sessionId,
        source: 'recovery'
      });
    }

    for (const effectChange of result.effectChanges) {
      const effect = this.deps.runtimeSubjectEffects.get(effectChange.effectStateId);

      appendEffectStateChangedEvent({
        eventLog: this.deps.eventLog,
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

    this.deps.eventLog.append(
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

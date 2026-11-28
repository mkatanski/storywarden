import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext } from '@storywarden/shared/domain';
import { RuntimeStateDefinitions } from '../../domain/runtime-state-definitions';
import type { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import type {
  ApplyRecoveryInput,
  RecoveryApplicationResult
} from '../../domain/runtime-subject-state.types';
import { ReasonCode } from '../../domain/value-objects/reason-code';
import { RecoveryContext } from '../../domain/value-objects/recovery-context';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { RuntimeSubjectStateRepository } from '../ports/runtime-subject-state.repository';

/** A recovery's result, and the state it saved, whose events the caller commits. */
export type Recovery = { result: RecoveryApplicationResult; state: RuntimeSubjectState };

/**
 * Applies a recovery from the definitions of the campaign's pinned module to a subject: checks the
 * elapsed time and interruption against its requirements, then changes its resources and removes
 * its effects in one transaction. A recovery that names a resource or effect the module does not
 * define is refused before anything else. Combat applies a completed rest's recoveries through it,
 * inside its own transaction; the recovery command applies one and commits its events.
 */
@Injectable()
export class RecoveryStateService {
  constructor(
    private readonly systems: CharactersSystemSource,
    private readonly states: RuntimeSubjectStateRepository,
    private readonly transaction: TransactionRunner
  ) {}

  /** Applies the recovery. The state's events are not published: the caller's transaction is still open. */
  applyRecovery(campaign: CampaignContext, input: ApplyRecoveryInput): RecoveryApplicationResult {
    return this.recover(campaign, input).result;
  }

  /** Like `applyRecovery`, and hands back the saved state. */
  recover(
    campaign: CampaignContext,
    { subject, recoveryId, context, reasonCode }: ApplyRecoveryInput
  ): Recovery {
    const definitions = RuntimeStateDefinitions.of(this.systems.get(campaign.system));

    definitions.assertRecoveryTargetsKnown();

    const reason = ReasonCode.of(reasonCode);
    const recoveryContext = RecoveryContext.parse(context);
    const recovery = definitions.recovery(recoveryId);

    recoveryContext.assertMeets(recovery);

    return this.transaction.run(() => {
      const state = this.states.load(subject);
      const result = state.applyRecovery(recovery, reason);

      this.states.save(state);
      return { result, state };
    });
  }
}

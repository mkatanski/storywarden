import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { TurnExplanationDossier } from '../../domain/audit.types';

/**
 * The explanation dossier of one turn of the session: `latest` for its latest turn, or a turn id;
 * null when the session has no such turn. The dossier lists the turn's owner audit, its structured
 * explanations and the hidden events no explanation covers, and compares the turn's policy version
 * with `currentActivePolicyVersion`, the campaign's active one, which the caller reads.
 */
export class GetTurnExplanationQuery extends Query<TurnExplanationDossier | null> {
  constructor(
    readonly session: SessionContext,
    readonly selector: string,
    readonly currentActivePolicyVersion: number
  ) {
    super();
  }
}

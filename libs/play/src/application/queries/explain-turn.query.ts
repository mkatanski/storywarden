import { Query } from '@nestjs/cqrs';
import type { TurnExplanationDossier } from '@storywarden/audit';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * The explanation dossier of one turn of the session, `latest` or a turn id, against the
 * campaign's active policy version; null when the session has no such turn.
 */
export class ExplainTurnQuery extends Query<TurnExplanationDossier | null> {
  constructor(
    readonly session: SessionContext,
    readonly selector: string
  ) {
    super();
  }
}

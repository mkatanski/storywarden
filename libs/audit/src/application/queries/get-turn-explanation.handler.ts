import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { TurnExplanationDossier } from '../../domain/audit.types';
import { buildTurnExplanationDossier } from '../../domain/turn-explanation-dossier';
import type { TurnRecord } from '../../domain/turn.types';
import { EventLogRepository } from '../ports/event-log.repository';
import { ExplanationRepository } from '../ports/explanation.repository';
import { TurnRepository } from '../ports/turn.repository';
import { GetTurnExplanationQuery } from './get-turn-explanation.query';

/**
 * Finds the turn, then builds its dossier from the turn's structured explanations and the events
 * its owner audit lists: its rolls, whatever their visibility, and its other non-public events.
 */
@QueryHandler(GetTurnExplanationQuery)
export class GetTurnExplanationHandler implements IQueryHandler<GetTurnExplanationQuery> {
  constructor(
    private readonly turns: TurnRepository,
    private readonly explanations: ExplanationRepository,
    private readonly eventLog: EventLogRepository
  ) {}

  execute({
    session,
    selector,
    currentActivePolicyVersion
  }: GetTurnExplanationQuery): Promise<TurnExplanationDossier | null> {
    return promiseTry(() => {
      const turn = this.findTurn(session.sessionId, selector);

      if (!turn) {
        return null;
      }

      return buildTurnExplanationDossier({
        turn,
        currentActivePolicyVersion,
        explanations: this.explanations.listByTurn(turn.id),
        events: this.eventLog.listOwnerAuditOfTurn(session.sessionId, turn.id)
      });
    });
  }

  /** `latest`, or a turn id of this session; anything else finds no turn. */
  private findTurn(sessionId: string, selector: string): TurnRecord | null {
    if (selector === 'latest') {
      return this.turns.getLatestForSession(sessionId);
    }

    const turn = this.turns.get(selector);

    return turn && turn.sessionId === sessionId ? turn : null;
  }
}

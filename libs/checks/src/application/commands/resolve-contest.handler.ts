import { CommandHandler, EventBus, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { assertNoAutomaticParticipant, resolveContest } from '../../domain/check-resolution';
import type { ContestResolutionResult } from '../../domain/check.types';
import { ContestResolvedEvent } from '../../domain/events/contest-resolved.event';
import { CheckSubjects } from '../check-subjects';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { GetCheckProfileQuery } from '../queries/get-check-profile.query';
import { appendResolution } from './append-resolution';
import { ResolveContestCommand } from './resolve-contest.command';

/**
 * Resolves the contest against its profile and both sides' sheets, with each roll's seed drawn from
 * `DiceSeeds`, logs the result, then publishes `ContestResolvedEvent`. An automatic participant is
 * refused before the sheets are read.
 */
@CommandHandler(ResolveContestCommand)
export class ResolveContestHandler implements ICommandHandler<ResolveContestCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly subjects: CheckSubjects,
    private readonly diceSeeds: DiceSeeds,
    private readonly eventLog: EventLogRepository,
    private readonly eventBus: EventBus
  ) {}

  async execute({ session, request }: ResolveContestCommand): Promise<ContestResolutionResult> {
    const profile = await this.queryBus.execute(
      new GetCheckProfileQuery(session, request.profileId, 'contest')
    );

    assertNoAutomaticParticipant(request);

    const actor = this.subjects.find(session, request.actorSubject);
    const opponent = this.subjects.find(session, request.opponentSubject);
    const result = resolveContest(profile, actor, opponent, request, () => this.diceSeeds.next());

    appendResolution(this.eventLog, session, result);
    this.eventBus.publish(new ContestResolvedEvent(session.sessionId, result));

    return result;
  }
}

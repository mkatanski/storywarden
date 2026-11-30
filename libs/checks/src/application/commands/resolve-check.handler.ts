import { CommandHandler, EventBus, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { resolveCheck } from '../../domain/check-resolution';
import type { CheckResolutionResult } from '../../domain/check.types';
import { CheckResolvedEvent } from '../../domain/events/check-resolved.event';
import { CheckSubjects } from '../check-subjects';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { GetCheckProfileQuery } from '../queries/get-check-profile.query';
import { appendResolution } from './append-resolution';
import { ResolveCheckCommand } from './resolve-check.command';

/**
 * Resolves the check against its profile and its actor's sheet, with a roll's seed drawn from
 * `DiceSeeds`, logs the result with the seed, then publishes `CheckResolvedEvent`. The one write is
 * the audit append, so it needs no transaction.
 */
@CommandHandler(ResolveCheckCommand)
export class ResolveCheckHandler implements ICommandHandler<ResolveCheckCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly subjects: CheckSubjects,
    private readonly diceSeeds: DiceSeeds,
    private readonly eventLog: EventLogRepository,
    private readonly eventBus: EventBus
  ) {}

  async execute({ session, request }: ResolveCheckCommand): Promise<CheckResolutionResult> {
    const profile = await this.queryBus.execute(
      new GetCheckProfileQuery(session, request.profileId, 'check')
    );
    const result = resolveCheck(
      profile,
      this.subjects.find(session, request.actorSubject),
      request,
      () => this.diceSeeds.next()
    );

    appendResolution(this.eventLog, session, result);
    this.eventBus.publish(new CheckResolvedEvent(session.sessionId, result));

    return result;
  }
}

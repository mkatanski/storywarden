import { CommandHandler, EventBus, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { resolveCheck } from '../../domain/check-resolution';
import type { CheckResolutionResult } from '../../domain/check.types';
import { CheckResolvedEvent } from '../../domain/events/check-resolved.event';
import { ProfileArguments } from '../../domain/value-objects/profile-arguments';
import { CheckSubjects } from '../check-subjects';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { GetCheckProfileQuery } from '../queries/get-check-profile.query';
import { appendResolution } from './append-resolution';
import { ResolveCheckCommand } from './resolve-check.command';

/**
 * Resolves the check against its profile, with the request's arguments for the profile's
 * parameters, and its actor's sheet, with a roll's seed drawn from `DiceSeeds`, logs the result
 * with the seed, then publishes `CheckResolvedEvent`. Arguments the profile does not take are
 * refused before the sheet is read. The one write is the audit append, so it needs no transaction.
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
    const profileArguments = ProfileArguments.of(profile, request.profileArguments);
    const result = resolveCheck(
      profile,
      profileArguments,
      this.subjects.find(session, request.actorSubject),
      request,
      () => this.diceSeeds.next()
    );

    appendResolution(this.eventLog, session, result);
    this.eventBus.publish(new CheckResolvedEvent(session.sessionId, result));

    return result;
  }
}

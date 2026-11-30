import { CommandHandler, EventBus, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { resolveSave } from '../../domain/check-resolution';
import type { SaveResolutionResult } from '../../domain/check.types';
import { SaveResolvedEvent } from '../../domain/events/save-resolved.event';
import { CheckSubjects } from '../check-subjects';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { GetCheckProfileQuery } from '../queries/get-check-profile.query';
import { appendResolution } from './append-resolution';
import { ResolveSaveCommand } from './resolve-save.command';

/**
 * Resolves the save against its profile and its actor's sheet, with a roll's seed drawn from
 * `DiceSeeds`, logs the result, then publishes `SaveResolvedEvent`.
 */
@CommandHandler(ResolveSaveCommand)
export class ResolveSaveHandler implements ICommandHandler<ResolveSaveCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly subjects: CheckSubjects,
    private readonly diceSeeds: DiceSeeds,
    private readonly eventLog: EventLogRepository,
    private readonly eventBus: EventBus
  ) {}

  async execute({ session, request }: ResolveSaveCommand): Promise<SaveResolutionResult> {
    const profile = await this.queryBus.execute(
      new GetCheckProfileQuery(session, request.profileId, 'save')
    );
    const result = resolveSave(
      profile,
      this.subjects.find(session, request.actorSubject),
      request,
      () => this.diceSeeds.next()
    );

    appendResolution(this.eventLog, session, result);
    this.eventBus.publish(new SaveResolvedEvent(session.sessionId, result));

    return result;
  }
}

import { CommandHandler, EventBus, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { resolveAttack } from '../../domain/check-resolution';
import type { AttackResolutionResult } from '../../domain/check.types';
import { AttackResolvedEvent } from '../../domain/events/attack-resolved.event';
import { ProfileArguments } from '../../domain/value-objects/profile-arguments';
import { CheckSubjects } from '../check-subjects';
import { DiceSeeds } from '../ports/dice-seeds.port';
import { GetCheckProfileQuery } from '../queries/get-check-profile.query';
import { appendResolution } from './append-resolution';
import { ResolveAttackCommand } from './resolve-attack.command';

/**
 * Resolves the attack against its profile, with the request's arguments for the profile's
 * parameters, its actor's sheet and, when the request names one, its opponent's, with a roll's seed
 * drawn from `DiceSeeds`, logs the result, then publishes `AttackResolvedEvent`. Arguments the
 * profile does not take are refused before the sheets are read.
 */
@CommandHandler(ResolveAttackCommand)
export class ResolveAttackHandler implements ICommandHandler<ResolveAttackCommand> {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly subjects: CheckSubjects,
    private readonly diceSeeds: DiceSeeds,
    private readonly eventLog: EventLogRepository,
    private readonly eventBus: EventBus
  ) {}

  async execute({ session, request }: ResolveAttackCommand): Promise<AttackResolutionResult> {
    const profile = await this.queryBus.execute(
      new GetCheckProfileQuery(session, request.profileId, 'attack')
    );
    const profileArguments = ProfileArguments.of(profile, request.profileArguments);
    const actor = this.subjects.find(session, request.actorSubject);
    const opponent = request.opponentSubject
      ? this.subjects.find(session, request.opponentSubject)
      : null;
    const result = resolveAttack(profile, profileArguments, actor, opponent, request, () =>
      this.diceSeeds.next()
    );

    appendResolution(this.eventLog, session, result);
    this.eventBus.publish(new AttackResolvedEvent(session.sessionId, result));

    return result;
  }
}

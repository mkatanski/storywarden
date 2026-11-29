import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import type { RulesSectionResult } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { LookUpRulesCommand } from './look-up-rules.command';

/** How many sections a lookup returns, best match first. */
const MAX_HITS = 5;

/**
 * Searches the pinned pack and appends `rules_lookup` with the query, in the turn in progress when
 * there is one. The one write is the audit append, so it needs no transaction; the turn is read
 * only at the append.
 */
@CommandHandler(LookUpRulesCommand)
export class LookUpRulesHandler implements ICommandHandler<LookUpRulesCommand> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource,
    private readonly eventLog: EventLogRepository
  ) {}

  execute({ session, query }: LookUpRulesCommand): Promise<RulesSectionResult[]> {
    return promiseTry(() => {
      const hits = this.rules
        .search({ packId: pinnedRulesPackId(this.systems, session), term: query })
        .slice(0, MAX_HITS);

      this.eventLog.append(
        session.sessionId,
        'rules_lookup',
        { query },
        { visibility: 'public', turn: session.turn }
      );

      return hits;
    });
  }
}

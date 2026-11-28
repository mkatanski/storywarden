import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { createRulesPackFromModule } from '../rules-pack';
import { IndexRulesPackCommand } from './index-rules-pack.command';

/**
 * Builds the pack from the pinned module and indexes it. The repository checks the pack and writes
 * it in one transaction of its own, so a pack that fails leaves the previous index in place.
 */
@CommandHandler(IndexRulesPackCommand)
export class IndexRulesPackHandler implements ICommandHandler<IndexRulesPackCommand> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign }: IndexRulesPackCommand): Promise<void> {
    return promiseTry(() => {
      this.rules.indexPack(createRulesPackFromModule(this.systems.get(campaign.system)));
    });
  }
}

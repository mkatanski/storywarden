import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ReconcileCharactersCommand } from '@storywarden/characters';
import { IndexRulesPackCommand } from '@storywarden/rules';
import type { SessionContext } from '@storywarden/shared/domain';

/**
 * The explicit startup step of a session: indexes the pinned rules pack, then repairs stale derived
 * state and reconciles every scoped character. It never touches pending narrative influences; only
 * the live session drains them. The live session and the MCP server process run it once, when they
 * open the session.
 */
@Injectable()
export class SessionStartup {
  constructor(private readonly commandBus: CommandBus) {}

  /**
   * Runs the startup step for `session`; its events carry the turn current at each append. The
   * characters are repaired and reconciled after the pack is indexed, in one synchronous
   * transaction.
   */
  async run(session: SessionContext): Promise<void> {
    await this.commandBus.execute(new IndexRulesPackCommand(session));
    await this.commandBus.execute(new ReconcileCharactersCommand(session));
  }
}

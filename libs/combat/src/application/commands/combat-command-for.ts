import type { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatCommand, CombatMutationResult } from '../../domain/combat.types';
import { AddCombatantCommand } from './add-combatant.command';
import { AdvanceRoundCommand } from './advance-round.command';
import { AdvanceTimeCommand } from './advance-time.command';
import { CompleteRestCommand } from './complete-rest.command';
import { ConsumeActionSlotCommand } from './consume-action-slot.command';
import { EndCombatCommand } from './end-combat.command';
import { EndCombatTurnCommand } from './end-combat-turn.command';
import { InterruptRestCommand } from './interrupt-rest.command';
import { RemoveCombatantCommand } from './remove-combatant.command';
import { SetInitiativeOrderCommand } from './set-initiative-order.command';
import { SetTravelPaceCommand } from './set-travel-pace.command';
import { StartCombatCommand } from './start-combat.command';
import { StartCombatTurnCommand } from './start-combat-turn.command';
import { StartRestCommand } from './start-rest.command';

/**
 * The command that runs `command`, a combat command as data, in the session: a module's `cadence`
 * example names its command by `kind`. The request is the data itself; its `kind` is one field
 * more, which no handler reads.
 */
export function combatCommandFor(
  session: SessionContext,
  command: CombatCommand
): Command<CombatMutationResult> {
  switch (command.kind) {
    case 'start_combat':
      return new StartCombatCommand(session, command);
    case 'end_combat':
      return new EndCombatCommand(session, command);
    case 'add_combatant':
      return new AddCombatantCommand(session, command);
    case 'remove_combatant':
      return new RemoveCombatantCommand(session, command);
    case 'set_initiative_order':
      return new SetInitiativeOrderCommand(session, command);
    case 'advance_round':
      return new AdvanceRoundCommand(session, command);
    case 'start_combat_turn':
      return new StartCombatTurnCommand(session, command);
    case 'end_combat_turn':
      return new EndCombatTurnCommand(session, command);
    case 'consume_action_slot':
      return new ConsumeActionSlotCommand(session, command);
    case 'advance_time':
      return new AdvanceTimeCommand(session, command);
    case 'set_travel_pace':
      return new SetTravelPaceCommand(session, command);
    case 'start_rest':
      return new StartRestCommand(session, command);
    case 'complete_rest':
      return new CompleteRestCommand(session, command);
    case 'interrupt_rest':
      return new InterruptRestCommand(session, command);
    default: {
      // Only input that skipped the schema reaches this.
      const unsupported: { kind: string } = command;
      throw new Error(`Unsupported cadence command: ${unsupported.kind}`);
    }
  }
}

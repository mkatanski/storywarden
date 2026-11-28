import type { CombatCommand, CombatMutationResult } from '../../domain/combat.types';
import type { CombatCall } from './types';

export type CombatCommandByKind = { [Command in CombatCommand as Command['kind']]: Command };

export type CombatCommandKind = keyof CombatCommandByKind;

export type CombatCommandHandlers = {
  [Kind in CombatCommandKind]: (
    call: CombatCall,
    command: CombatCommandByKind[Kind]
  ) => CombatMutationResult;
};

export function dispatchCombatCommand<Kind extends CombatCommandKind>(
  handlers: CombatCommandHandlers,
  call: CombatCall,
  kind: Kind,
  command: CombatCommandByKind[Kind]
): CombatMutationResult {
  if (!Object.hasOwn(handlers, kind)) {
    throw new Error(`Unsupported cadence command: ${kind}`);
  }

  return handlers[kind](call, command);
}

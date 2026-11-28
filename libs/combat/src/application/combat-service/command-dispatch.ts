import type { CadenceCommand, CadenceMutationResult } from '../../domain/combat.types';

export type CadenceCommandByKind = { [Command in CadenceCommand as Command['kind']]: Command };

export type CadenceCommandKind = keyof CadenceCommandByKind;

export type CadenceCommandHandlers = {
  [Kind in CadenceCommandKind]: (command: CadenceCommandByKind[Kind]) => CadenceMutationResult;
};

export function dispatchCadenceCommand<Kind extends CadenceCommandKind>(
  handlers: CadenceCommandHandlers,
  kind: Kind,
  command: CadenceCommandByKind[Kind]
): CadenceMutationResult {
  if (!Object.hasOwn(handlers, kind)) {
    throw new Error(`Unsupported cadence command: ${kind}`);
  }

  return handlers[kind](command);
}

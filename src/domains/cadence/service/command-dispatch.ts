import type {
  CadenceCommand,
  CadenceDefinitionsDocument,
  CadenceMutationResult
} from '../types.js';
import type { CadenceCommit } from './commit.js';
import type { CadenceStateRepository } from './types.js';

export type CadenceCommandByKind = { [Command in CadenceCommand as Command['kind']]: Command };

export type CadenceCommandKind = keyof CadenceCommandByKind;

export type CadenceCommandHandlers = {
  [Kind in CadenceCommandKind]: (command: CadenceCommandByKind[Kind]) => CadenceMutationResult;
};

// What command handlers may use. Each handler module picks the subset it needs.
export type CadenceCommandDeps = {
  sessionId: string;
  cadenceState: CadenceStateRepository;
  cadenceDefinitions: CadenceDefinitionsDocument;
  commit: CadenceCommit;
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

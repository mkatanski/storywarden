import { serializeOwnerAudit, serializeTurnExplanation } from '#domains/audit/index.js';
import type { SessionHandle } from '../../api/handles.js';
import type { LiveCommandHandler } from '../types.js';

/** Transitional `/audit` adapter over `getAudit`. */
export function createAuditCommandHandler(
  session: Pick<SessionHandle, 'getAudit'>
): LiveCommandHandler {
  return () => ({ output: serializeOwnerAudit(session.getAudit()) });
}

/** Transitional `/explain-turn [latest|<turn-id>]` adapter over `explainTurn`. */
export function createExplainTurnCommandHandler(
  session: Pick<SessionHandle, 'explainTurn'>
): LiveCommandHandler {
  return (args) => ({
    output: serializeTurnExplanation(session.explainTurn(args[0] ?? 'latest'))
  });
}

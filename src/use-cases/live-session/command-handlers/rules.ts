import type { SessionHandle } from '../../api/handles.js';
import type { LiveCommandHandler } from '../types.js';

/** Transitional `/rules <query>` adapter over `searchRules`. */
export function createRulesCommandHandler(
  session: Pick<SessionHandle, 'searchRules'>
): LiveCommandHandler {
  return (args) => {
    const query = args.join(' ').trim();

    if (!query) {
      return { output: 'Usage: /rules <query>' };
    }

    const hit = session.searchRules(query);

    return {
      output: hit ? `Rule: ${hit.title} (${query})` : 'Rule: not found'
    };
  };
}

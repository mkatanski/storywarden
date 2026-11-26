import type { Storage } from '../../../runtime/index.js';
import type { SessionInputResult } from '../types.js';

export type RulesCommandDeps = {
  sessionId: string;
  rulesPackId: string;
  rules: Storage['rules'];
  eventLog: Storage['eventLog'];
};

/** `/rules <query>`: looks the query up in the active rules pack only. */
export function createRulesCommandHandler(deps: RulesCommandDeps) {
  const { sessionId, rulesPackId, rules, eventLog } = deps;

  return (args: string[]): SessionInputResult => {
    const query = args.join(' ').trim();

    if (!query) {
      return { output: 'Usage: /rules <query>' };
    }

    const hit = rules.search(query, { packId: rulesPackId }).at(0);
    eventLog.append(sessionId, 'rules_lookup', { query });

    return {
      output: hit ? `Rule: ${hit.title} (${query})` : 'Rule: not found'
    };
  };
}

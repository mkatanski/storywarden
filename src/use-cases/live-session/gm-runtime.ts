import type { Storage } from '#composition/index.js';
import type { AgentRuntime, AgentToolAccess } from '#infra/ai/runtime.js';
import { createGmSession } from './gm/gm-session.js';
import type { GmLifecycleContext, GmRunContext } from './gm/types.js';
import type {
  LifecycleNarrationRunner,
  LiveSessionOptions,
  NarrationRunner,
  TurnHelpers
} from './types.js';

export type GmRuntimeDeps = {
  agentRuntime: AgentRuntime;
  gmToolAccess: AgentToolAccess;
  gmPaths: { workDir: string; turnContextFile: string };
  campaignId: string;
  campaigns: Storage['repos']['campaigns'];
};

export type NarrationOptions = Pick<LiveSessionOptions, 'runNarration' | 'runLifecycleNarration'>;

/**
 * Picks the narration runners: the injected callbacks when given, otherwise the GM session. When
 * only `runNarration` is injected, lifecycle narration is adapted onto it.
 */
export function createNarrationRunners(
  deps: GmRuntimeDeps,
  options: NarrationOptions
): { runNarration: NarrationRunner; runLifecycleNarration: LifecycleNarrationRunner } {
  const { campaignId, campaigns } = deps;
  const gmSession =
    options.runNarration && options.runLifecycleNarration
      ? null
      : createGmSession({
          runtime: deps.agentRuntime,
          toolAccess: deps.gmToolAccess,
          ...deps.gmPaths
        });
  // gmSession is only null when both narration callbacks are injected, so the fallbacks below
  // that need it are never used in that case.
  const requireGmSession = () => {
    if (!gmSession) {
      throw new Error('GM session is not available when narration callbacks are injected');
    }

    return gmSession;
  };
  const injectedRunNarration = options.runNarration;
  const runNarration =
    injectedRunNarration ??
    (async (input: string, context: GmRunContext) => {
      return requireGmSession().runTurn(input, context);
    });
  const runLifecycleNarration =
    options.runLifecycleNarration ??
    (injectedRunNarration
      ? async (input: string, context: GmLifecycleContext, helpers: TurnHelpers) => {
          const policyVersionId = campaigns.get(campaignId)?.activePolicyVersion ?? 1;

          return injectedRunNarration(
            input,
            {
              ...context,
              turnId: `lifecycle:${context.lifecycleKind}:${context.openingKind ?? 'default'}`,
              policyVersionId
            },
            helpers
          );
        }
      : async (input: string, context: GmLifecycleContext) => {
          return requireGmSession().runLifecycle(input, context);
        });

  return { runNarration, runLifecycleNarration };
}

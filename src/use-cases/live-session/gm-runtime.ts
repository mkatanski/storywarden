import type { AppConfig } from '#infra/config/types.js';
import { createCodexGmRuntime } from '#gm/adapters/codex/codex-gm.js';
import type { GmLifecycleContext, GmRunContext } from '#gm/types.js';
import type { Storage } from '#composition/index.js';
import type {
  LifecycleNarrationRunner,
  LiveSessionOptions,
  NarrationRunner,
  TurnHelpers
} from './types.js';

export type GmRuntimeDeps = {
  config: AppConfig;
  campaignId: string;
  dataDir: string;
  sessionId: string;
  activeCampaign: { systemModuleId: string; systemModuleVersion: string };
  campaigns: Storage['repos']['campaigns'];
};

export type NarrationOptions = Pick<
  LiveSessionOptions,
  'createGmRuntime' | 'runNarration' | 'runLifecycleNarration'
>;

/**
 * Picks the narration runners: the injected callbacks when given, otherwise the GM runtime. When
 * only `runNarration` is injected, lifecycle narration is adapted onto it.
 */
export function createNarrationRunners(
  deps: GmRuntimeDeps,
  options: NarrationOptions
): { runNarration: NarrationRunner; runLifecycleNarration: LifecycleNarrationRunner } {
  const { config, campaignId, dataDir, sessionId, activeCampaign, campaigns } = deps;
  const gmRuntime =
    options.runNarration && options.runLifecycleNarration
      ? null
      : (options.createGmRuntime ?? createCodexGmRuntime)(config.ai, {
          campaignId,
          dataDir,
          sessionId,
          systemModuleId: activeCampaign.systemModuleId,
          systemModuleVersion: activeCampaign.systemModuleVersion
        });
  // gmRuntime is only null when both narration callbacks are injected, so the fallbacks below
  // that need it are never used in that case.
  const requireGmRuntime = () => {
    if (!gmRuntime) {
      throw new Error('GM runtime is not available when narration callbacks are injected');
    }

    return gmRuntime;
  };
  const injectedRunNarration = options.runNarration;
  const runNarration =
    injectedRunNarration ??
    (async (input: string, context: GmRunContext) => {
      return requireGmRuntime().runTurn(input, context);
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
          return requireGmRuntime().runLifecycle(input, context);
        });

  return { runNarration, runLifecycleNarration };
}

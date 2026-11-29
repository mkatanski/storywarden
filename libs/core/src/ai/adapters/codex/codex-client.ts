import { Codex, type CodexOptions, type Thread, type ThreadOptions } from '@openai/codex-sdk';
import type { CodexAiConfig } from './config';

type CodexLike = {
  resumeThread: (id: string, options?: ThreadOptions) => Thread;
  startThread: (options?: ThreadOptions) => Thread;
};

type CodexFactory = (options?: CodexOptions) => CodexLike;

function buildCodexThreadOptions(
  config: CodexAiConfig,
  options: Partial<ThreadOptions> = {}
): ThreadOptions {
  return {
    approvalPolicy: 'never',
    model: config.model,
    modelReasoningEffort: config.reasoningEffort,
    ...options
  };
}

export function createCodexClient(
  config: CodexAiConfig,
  overridesOrFactory: Partial<CodexOptions> | CodexFactory = {},
  maybeFactory: CodexFactory = (options) => new Codex(options)
) {
  const overrides = typeof overridesOrFactory === 'function' ? {} : overridesOrFactory;
  const makeCodex = typeof overridesOrFactory === 'function' ? overridesOrFactory : maybeFactory;
  // Codex runs on the stored Codex or ChatGPT login, so the client takes only the overrides.
  const codex = makeCodex(overrides);

  return {
    resumeThread(id: string, options: Partial<ThreadOptions> = {}) {
      return codex.resumeThread(id, buildCodexThreadOptions(config, options));
    },
    startThread(options: Partial<ThreadOptions> = {}) {
      return codex.startThread(buildCodexThreadOptions(config, options));
    }
  };
}

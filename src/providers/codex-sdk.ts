import {
  Codex,
  type CodexOptions,
  type Thread,
  type ThreadOptions
} from '@openai/codex-sdk';
import type { AppConfig } from '../core/types.js';

type CodexLike = {
  resumeThread: (id: string, options?: ThreadOptions) => Thread;
  startThread: (options?: ThreadOptions) => Thread;
};

type CodexFactory = (options?: CodexOptions) => CodexLike;
type CodexConfigOverrides = NonNullable<CodexOptions['config']>;

function mergeConfig(
  base: CodexConfigOverrides | undefined,
  overrides: CodexConfigOverrides | undefined
): CodexConfigOverrides | undefined {
  if (!base) {
    return overrides;
  }

  if (!overrides) {
    return base;
  }

  return {
    ...base,
    ...overrides
  };
}

export function buildCodexClientOptions(
  config: AppConfig,
  overrides: Partial<CodexOptions> = {}
): CodexOptions {
  const base: CodexOptions =
    config.provider === 'openai_api' && config.openAiApiKey
      ? { apiKey: config.openAiApiKey }
      : {};

  return {
    ...base,
    ...overrides,
    config: mergeConfig(base.config, overrides.config)
  };
}

export function buildCodexThreadOptions(
  config: AppConfig,
  options: Partial<ThreadOptions> = {}
): ThreadOptions {
  return {
    approvalPolicy: 'never',
    model: config.model,
    modelReasoningEffort: config.modelReasoningEffort,
    ...options
  };
}

export function createCodexClient(
  config: AppConfig,
  overridesOrFactory: Partial<CodexOptions> | CodexFactory = {},
  maybeFactory: CodexFactory = (options) => new Codex(options)
) {
  const overrides =
    typeof overridesOrFactory === 'function' ? {} : overridesOrFactory;
  const makeCodex =
    typeof overridesOrFactory === 'function' ? overridesOrFactory : maybeFactory;
  const codex = makeCodex(buildCodexClientOptions(config, overrides));

  return {
    resumeThread(id: string, options: Partial<ThreadOptions> = {}) {
      return codex.resumeThread(id, buildCodexThreadOptions(config, options));
    },
    startThread(options: Partial<ThreadOptions> = {}) {
      return codex.startThread(buildCodexThreadOptions(config, options));
    }
  };
}

import { ClaudeRuntime } from './adapters/claude/claude-runtime';
import { CodexRuntime } from './adapters/codex/codex-runtime';
import { OpenAiRuntime } from './adapters/openai/openai-runtime';
import type { AiConfig } from './ai-config';
import type { AgentRuntime } from './agent-runtime.port';

type AiProvider = AiConfig['provider'];
type AiConfigFor<P extends AiProvider> = Extract<AiConfig, { provider: P }>;

/**
 * One factory per provider. The mapped type is the exhaustiveness check: a provider in `AiConfig`
 * without an entry here does not compile.
 */
const RUNTIME_FACTORIES: { [P in AiProvider]: (config: AiConfigFor<P>) => AgentRuntime } = {
  codex: (config) => new CodexRuntime(config),
  openai: (config) => new OpenAiRuntime(config),
  claude: (config) => new ClaudeRuntime(config)
};

function createRuntimeFor<P extends AiProvider>(provider: P, config: AiConfigFor<P>): AgentRuntime {
  const factory: (config: AiConfigFor<P>) => AgentRuntime = RUNTIME_FACTORIES[provider];

  return factory(config);
}

/** The one place that picks the adapter for the configured provider. */
export function createAgentRuntime(config: AiConfig): AgentRuntime {
  return createRuntimeFor(config.provider, config);
}

import { z } from 'zod';
import { readEnvChoice } from '../config/env-choice';
import type { EnvInput } from '../config/env-input';
import { PROVIDER_ENV } from './provider-env';

// Mirrors the effort levels of `@anthropic-ai/sdk`, which this folder must not import: every app
// reads this config. `ai-providers/adapters/claude/claude-effort.spec.ts` fails type checking when
// they drift. Which levels a model actually supports is the API's decision, not this list's.
export const claudeEffortSchema = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);

export type ClaudeEffort = z.infer<typeof claudeEffortSchema>;

export const claudeAiConfigSchema = z.object({
  provider: z.literal('claude'),
  apiKey: z.string().min(1),
  model: z.string().min(1),
  effort: claudeEffortSchema
});

export type ClaudeAiConfig = z.infer<typeof claudeAiConfigSchema>;

/** The `STORYWARDEN_PROVIDER` values the Claude adapter owns. */
export const CLAUDE_PROVIDER_ENV_VALUES = ['anthropic_api'] as const;

/** The variable that holds the API key the Claude adapter needs. */
export const CLAUDE_API_KEY_ENV = 'ANTHROPIC_API_KEY';

const DEFAULT_MODEL = 'claude-opus-5-5';

// Mechanics run in deterministic tools, so a GM turn needs reliable tool calls and good prose more
// than deep reasoning, and the player waits for every turn. Anthropic's guidance is to start
// claude-opus-5-5 at `medium`. It is also that model's API default, but the request sets it
// explicitly, so another model runs at the same level instead of its own default.
const DEFAULT_EFFORT: ClaudeEffort = 'medium';

/**
 * Reads the Claude config from the environment for `STORYWARDEN_PROVIDER=anthropic_api`:
 * `ANTHROPIC_API_KEY` (required), `ANTHROPIC_MODEL` and `ANTHROPIC_EFFORT`.
 */
export function claudeConfigFromEnv(env: EnvInput): ClaudeAiConfig {
  const apiKey = env[CLAUDE_API_KEY_ENV]?.trim();

  if (!apiKey) {
    throw new Error(`${CLAUDE_API_KEY_ENV} is required when ${PROVIDER_ENV}=anthropic_api`);
  }

  return claudeAiConfigSchema.parse({
    provider: 'claude',
    apiKey,
    model: env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL,
    effort: readEnvChoice(env, 'ANTHROPIC_EFFORT', claudeEffortSchema.options, DEFAULT_EFFORT)
  });
}

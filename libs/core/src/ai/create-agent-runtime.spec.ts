import { describe, expect, it } from 'vitest';
import { loadAiConfig } from '#infra/ai/config.js';
import { createAgentRuntime } from '#infra/ai/create-agent-runtime.js';

describe('createAgentRuntime', () => {
  it('picks the Codex adapter for the default config', () => {
    const runtime = createAgentRuntime(loadAiConfig({}));

    expect(runtime.description.provider).toBe('codex');
  });
});

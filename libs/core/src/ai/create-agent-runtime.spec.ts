import { describe, expect, it } from 'vitest';
import { loadAiConfig } from './ai-config';
import { createAgentRuntime } from './create-agent-runtime';

describe('createAgentRuntime', () => {
  it('picks the Codex adapter for the default config', () => {
    const runtime = createAgentRuntime(loadAiConfig({}));

    expect(runtime.description.provider).toBe('codex');
  });
});

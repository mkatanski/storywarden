import type { ModelReasoningEffort as SdkModelReasoningEffort } from '@openai/codex-sdk';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createCodexClient } from './codex-client';
import type { CodexAiConfig, CodexReasoningEffort } from './config';

const config: CodexAiConfig = {
  provider: 'codex',
  model: 'gpt-6.2-sol',
  reasoningEffort: 'medium'
};

describe('CodexReasoningEffort', () => {
  it('matches the reasoning efforts of the pinned Codex SDK', () => {
    // Fails `npm run check` when an SDK update adds or removes an effort level.
    expectTypeOf<CodexReasoningEffort>().toEqualTypeOf<SdkModelReasoningEffort>();
  });
});

describe('createCodexClient', () => {
  it('starts threads with model and reasoning defaults from app config', () => {
    const startThread = vi.fn();
    const resumeThread = vi.fn();
    const makeCodex = vi.fn(() => ({
      startThread,
      resumeThread
    }));
    const client = createCodexClient(config, makeCodex);

    client.startThread({
      networkAccessEnabled: false,
      skipGitRepoCheck: true,
      workingDirectory: '/tmp/codex-dm'
    });

    expect(makeCodex).toHaveBeenCalledWith({});
    expect(startThread).toHaveBeenCalledWith({
      approvalPolicy: 'never',
      model: 'gpt-6.2-sol',
      modelReasoningEffort: 'medium',
      networkAccessEnabled: false,
      skipGitRepoCheck: true,
      workingDirectory: '/tmp/codex-dm'
    });
  });

  it("passes the session's CLI config overrides to the SDK and never an API key", () => {
    const makeCodex = vi.fn(() => ({ startThread: vi.fn(), resumeThread: vi.fn() }));
    const overrides = {
      config: { mcp_servers: { codex_dm: { command: 'node', args: ['server.js', '--stdio'] } } }
    };

    createCodexClient(config, overrides, makeCodex);

    expect(makeCodex).toHaveBeenCalledWith(overrides);
  });
});

import type { ModelReasoningEffort as SdkModelReasoningEffort } from '@openai/codex-sdk';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createCodexClient, buildCodexClientOptions } from '../../src/providers/codex-sdk.js';
import type { AppConfig, ModelReasoningEffort } from '../../src/core/types.js';

const subscriptionConfig: AppConfig = {
  provider: 'codex_subscription',
  openAiApiKey: undefined,
  model: 'gpt-6.2-sol',
  modelReasoningEffort: 'medium',
  dataDir: '.codex-dm-data'
};

describe('ModelReasoningEffort', () => {
  it('matches the reasoning efforts of the pinned Codex SDK', () => {
    // Fails `npm run check` when an SDK update adds or removes an effort level.
    expectTypeOf<ModelReasoningEffort>().toEqualTypeOf<SdkModelReasoningEffort>();
  });
});

describe('buildCodexClientOptions', () => {
  it('uses stored Codex/ChatGPT credentials in subscription mode', () => {
    expect(buildCodexClientOptions(subscriptionConfig)).toEqual({});
  });

  it('merges additional CLI config overrides for custom runtimes', () => {
    expect(
      buildCodexClientOptions(subscriptionConfig, {
        config: {
          mcp_servers: {
            codex_dm: {
              args: ['server.js', '--stdio'],
              command: 'node'
            }
          }
        }
      })
    ).toEqual({
      config: {
        mcp_servers: {
          codex_dm: {
            args: ['server.js', '--stdio'],
            command: 'node'
          }
        }
      }
    });
  });

  it('passes apiKey through in explicit API mode', () => {
    expect(
      buildCodexClientOptions({
        ...subscriptionConfig,
        provider: 'openai_api',
        openAiApiKey: 'test-key'
      })
    ).toEqual({ apiKey: 'test-key' });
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
    const client = createCodexClient(subscriptionConfig, makeCodex);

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
});

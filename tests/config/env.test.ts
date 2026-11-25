import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';

describe('loadConfig', () => {
  it('defaults to the Codex subscription provider without requiring an API key', () => {
    const config = loadConfig({});

    expect(config.provider).toBe('codex_subscription');
    expect(config.openAiApiKey).toBeUndefined();
  });

  it('uses stable defaults for model and data directory', () => {
    const config = loadConfig({});

    expect(config.model).toBe('gpt-6.2-sol');
    expect(config.modelReasoningEffort).toBe('medium');
    expect(config.dataDir).toBe('.codex-dm-data');
  });

  it('accepts every reasoning effort the Codex SDK supports', () => {
    for (const effort of [
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultra',
      'persistent'
    ]) {
      expect(loadConfig({ OPENAI_REASONING_EFFORT: effort }).modelReasoningEffort).toBe(effort);
    }
  });

  it('rejects a reasoning effort the Codex SDK does not know', () => {
    expect(() => loadConfig({ OPENAI_REASONING_EFFORT: 'extreme' })).toThrowError();
  });

  it('requires OPENAI_API_KEY when the explicit API provider is selected', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: 'openai_api' })).toThrowError(
      'OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api'
    );
  });

  it('accepts OPENAI_API_KEY for the explicit API provider', () => {
    const config = loadConfig({
      CODEX_DM_PROVIDER: 'openai_api',
      OPENAI_API_KEY: 'test-key'
    });

    expect(config.provider).toBe('openai_api');
    expect(config.openAiApiKey).toBe('test-key');
  });
});

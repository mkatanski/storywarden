import { describe, expect, it } from 'vitest';
import { loadConfig } from './env';

describe('loadConfig', () => {
  it('defaults to the Codex subscription provider without requiring an API key', () => {
    const config = loadConfig({});

    expect(config.ai).toEqual({
      provider: 'codex',
      auth: { kind: 'subscription' },
      model: 'gpt-6.2-sol',
      reasoningEffort: 'medium'
    });
  });

  it('uses stable defaults for model and data directory', () => {
    const config = loadConfig({});

    expect(config.ai.model).toBe('gpt-6.2-sol');
    expect(config.ai.reasoningEffort).toBe('medium');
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
      expect(loadConfig({ OPENAI_REASONING_EFFORT: effort }).ai.reasoningEffort).toBe(effort);
    }
  });

  it('rejects a reasoning effort the Codex SDK does not know, naming the variable', () => {
    expect(() => loadConfig({ OPENAI_REASONING_EFFORT: 'extreme' })).toThrow(
      'OPENAI_REASONING_EFFORT must be one of minimal, low, medium, high, xhigh, max, ultra, persistent; got "extreme"'
    );
  });

  it('rejects an unknown provider, naming the variable and its values', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: ' claude ' })).toThrow(
      'CODEX_DM_PROVIDER must be one of codex_subscription, openai_api; got "claude"'
    );
  });

  it('requires OPENAI_API_KEY when the explicit API provider is selected', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: 'openai_api' })).toThrow(
      'OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api'
    );
  });

  it('accepts OPENAI_API_KEY for the explicit API provider', () => {
    const config = loadConfig({
      CODEX_DM_PROVIDER: 'openai_api',
      OPENAI_API_KEY: 'test-key'
    });

    expect(config.ai.provider).toBe('codex');
    expect(config.ai.auth).toEqual({ kind: 'api_key', apiKey: 'test-key' });
  });

  it('ignores OPENAI_API_KEY in subscription mode', () => {
    const config = loadConfig({ OPENAI_API_KEY: 'test-key' });

    expect(config.ai.auth).toEqual({ kind: 'subscription' });
  });

  it('reads the data directory independently of the AI provider', () => {
    expect(loadConfig({ CODEX_DM_DATA_DIR: ' /tmp/data ' }).dataDir).toBe('/tmp/data');
  });
});

import { describe, expect, it } from 'vitest';
import { loadConfig } from './env';

describe('loadConfig', () => {
  it('defaults to the Codex subscription provider without requiring an API key', () => {
    const config = loadConfig({});

    expect(config.ai).toEqual({
      provider: 'codex',
      model: 'gpt-6.2-sol',
      reasoningEffort: 'medium'
    });
  });

  it('uses stable defaults for model and reasoning effort', () => {
    const config = loadConfig({});

    expect(config.ai).toMatchObject({ model: 'gpt-6.2-sol', reasoningEffort: 'medium' });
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
      expect(loadConfig({ OPENAI_REASONING_EFFORT: effort }).ai).toMatchObject({
        reasoningEffort: effort
      });
    }
  });

  it('rejects a reasoning effort the Codex SDK does not know, naming the variable', () => {
    expect(() => loadConfig({ OPENAI_REASONING_EFFORT: 'extreme' })).toThrow(
      'OPENAI_REASONING_EFFORT must be one of minimal, low, medium, high, xhigh, max, ultra, persistent; got "extreme"'
    );
  });

  it('rejects an unknown provider, naming the variable and its values', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: ' claude ' })).toThrow(
      'CODEX_DM_PROVIDER must be one of codex_subscription, openai_api, anthropic_api; got "claude"'
    );
  });

  it('requires OPENAI_API_KEY when the explicit API provider is selected', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: 'openai_api' })).toThrow(
      'OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api'
    );
  });

  it('hands the explicit API provider to the OpenAI adapter with OPENAI_API_KEY', () => {
    const config = loadConfig({
      CODEX_DM_PROVIDER: 'openai_api',
      OPENAI_API_KEY: 'test-key'
    });

    expect(config.ai).toEqual({
      provider: 'openai',
      apiKey: 'test-key',
      model: 'gpt-6.2-sol',
      reasoningEffort: 'medium'
    });
  });

  it("checks the reasoning effort against the OpenAI API's levels for the explicit API provider", () => {
    const env = { CODEX_DM_PROVIDER: 'openai_api', OPENAI_API_KEY: 'test-key' };

    expect(loadConfig({ ...env, OPENAI_REASONING_EFFORT: 'none' }).ai).toMatchObject({
      reasoningEffort: 'none'
    });
    expect(() => loadConfig({ ...env, OPENAI_REASONING_EFFORT: 'persistent' })).toThrow(
      'OPENAI_REASONING_EFFORT must be one of none, minimal, low, medium, high, xhigh, max; got "persistent"'
    );
  });

  it('hands CODEX_DM_PROVIDER=anthropic_api to the Claude adapter, which needs ANTHROPIC_API_KEY', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: 'anthropic_api' })).toThrow(
      'ANTHROPIC_API_KEY is required when CODEX_DM_PROVIDER=anthropic_api'
    );
    expect(
      loadConfig({ CODEX_DM_PROVIDER: 'anthropic_api', ANTHROPIC_API_KEY: 'test-key' }).ai
    ).toEqual({
      provider: 'claude',
      apiKey: 'test-key',
      model: 'claude-opus-5-5',
      effort: 'medium'
    });
  });

  it('ignores OPENAI_API_KEY in subscription mode', () => {
    const config = loadConfig({ OPENAI_API_KEY: 'test-key' });

    expect(config.ai).toEqual({
      provider: 'codex',
      model: 'gpt-6.2-sol',
      reasoningEffort: 'medium'
    });
  });
});

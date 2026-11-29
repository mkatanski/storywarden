import { describe, expect, it } from 'vitest';
import { loadConfig } from './env';

describe('loadConfig', () => {
  it('reads no AI config when CODEX_DM_PROVIDER is unset or blank, whatever keys are set', () => {
    expect(loadConfig({}).ai).toBeUndefined();
    expect(loadConfig({ CODEX_DM_PROVIDER: '  ' }).ai).toBeUndefined();
    expect(
      loadConfig({ OPENAI_API_KEY: 'test-key', ANTHROPIC_API_KEY: 'test-key' }).ai
    ).toBeUndefined();
  });

  it('rejects an unknown provider, naming the variable and its values', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: ' codex_subscription ' })).toThrow(
      'CODEX_DM_PROVIDER must be one of anthropic_api, openai_api; got "codex_subscription"'
    );
  });

  it('requires OPENAI_API_KEY when the OpenAI provider is selected', () => {
    expect(() => loadConfig({ CODEX_DM_PROVIDER: 'openai_api' })).toThrow(
      'OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api'
    );
  });

  it('hands CODEX_DM_PROVIDER=openai_api to the OpenAI adapter with OPENAI_API_KEY', () => {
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

  it("checks the reasoning effort against the OpenAI API's levels", () => {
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
});

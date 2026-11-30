import { describe, expect, it } from 'vitest';
import { claudeConfigFromEnv } from './claude-config';

describe('claudeConfigFromEnv', () => {
  it('defaults to claude-opus-5-5 at medium effort', () => {
    expect(claudeConfigFromEnv({ ANTHROPIC_API_KEY: 'test-key' })).toEqual({
      provider: 'claude',
      apiKey: 'test-key',
      model: 'claude-opus-5-5',
      effort: 'medium'
    });
  });

  it('reads the key, the model and the effort, trimmed', () => {
    expect(
      claudeConfigFromEnv({
        ANTHROPIC_API_KEY: ' test-key ',
        ANTHROPIC_MODEL: ' claude-sonnet-5-5 ',
        ANTHROPIC_EFFORT: ' high '
      })
    ).toEqual({
      provider: 'claude',
      apiKey: 'test-key',
      model: 'claude-sonnet-5-5',
      effort: 'high'
    });
  });

  it('accepts every effort level the Anthropic SDK knows', () => {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      expect(claudeConfigFromEnv({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_EFFORT: effort }).effort).toBe(
        effort
      );
    }
  });

  it('rejects an effort level the SDK does not know, naming the variable', () => {
    expect(() =>
      claudeConfigFromEnv({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_EFFORT: 'ultra' })
    ).toThrow('ANTHROPIC_EFFORT must be one of low, medium, high, xhigh, max; got "ultra"');
  });

  it('requires ANTHROPIC_API_KEY, blank or not', () => {
    for (const env of [{}, { ANTHROPIC_API_KEY: '  ' }]) {
      expect(() => claudeConfigFromEnv(env)).toThrow(
        'ANTHROPIC_API_KEY is required when STORYWARDEN_PROVIDER=anthropic_api'
      );
    }
  });

  it('falls back to the default model when ANTHROPIC_MODEL is blank', () => {
    expect(claudeConfigFromEnv({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_MODEL: '  ' }).model).toBe(
      'claude-opus-5-5'
    );
  });
});

import type { ReasoningEffort as SdkReasoningEffort } from 'openai/resources/shared';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { openAiConfigFromEnv, type OpenAiReasoningEffort } from './config';

describe('OpenAiReasoningEffort', () => {
  it('matches the reasoning efforts of the pinned OpenAI SDK', () => {
    // Fails `npm run check` when an SDK update adds or removes an effort level.
    expectTypeOf<OpenAiReasoningEffort>().toEqualTypeOf<NonNullable<SdkReasoningEffort>>();
  });
});

describe('openAiConfigFromEnv', () => {
  it('reads the API key and defaults to gpt-6.2-sol with medium reasoning effort', () => {
    expect(openAiConfigFromEnv({ OPENAI_API_KEY: ' sk-test ' })).toEqual({
      provider: 'openai',
      apiKey: 'sk-test',
      model: 'gpt-6.2-sol',
      reasoningEffort: 'medium'
    });
  });

  it('requires OPENAI_API_KEY, blank or not', () => {
    for (const env of [{}, { OPENAI_API_KEY: '  ' }]) {
      expect(() => openAiConfigFromEnv(env)).toThrow(
        'OPENAI_API_KEY is required when CODEX_DM_PROVIDER=openai_api'
      );
    }
  });

  it('takes the model from OPENAI_MODEL', () => {
    expect(
      openAiConfigFromEnv({ OPENAI_API_KEY: 'sk-test', OPENAI_MODEL: ' gpt-6.2-astra ' }).model
    ).toBe('gpt-6.2-astra');
  });

  it('accepts every reasoning effort the OpenAI API knows', () => {
    for (const effort of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
      expect(
        openAiConfigFromEnv({ OPENAI_API_KEY: 'sk-test', OPENAI_REASONING_EFFORT: effort })
          .reasoningEffort
      ).toBe(effort);
    }
  });

  it('rejects a reasoning effort the OpenAI API does not know, naming the variable and its values', () => {
    expect(() =>
      openAiConfigFromEnv({ OPENAI_API_KEY: 'sk-test', OPENAI_REASONING_EFFORT: 'ultra' })
    ).toThrow(
      'OPENAI_REASONING_EFFORT must be one of none, minimal, low, medium, high, xhigh, max; got "ultra"'
    );
  });
});

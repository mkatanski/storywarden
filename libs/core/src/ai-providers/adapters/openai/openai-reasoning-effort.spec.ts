import type { ReasoningEffort as SdkReasoningEffort } from 'openai/resources/shared';
import { describe, expectTypeOf, it } from 'vitest';
import type { OpenAiReasoningEffort } from '../../../ai/openai-config';

// The OpenAI config reader lives in `ai/`, which imports no SDK, so its check against the SDK lives
// here, next to the adapter that sends the reasoning effort.
describe('OpenAiReasoningEffort', () => {
  it('matches the reasoning efforts of the pinned OpenAI SDK', () => {
    // Fails `npm run check` when an SDK update adds or removes an effort level.
    expectTypeOf<OpenAiReasoningEffort>().toEqualTypeOf<NonNullable<SdkReasoningEffort>>();
  });
});

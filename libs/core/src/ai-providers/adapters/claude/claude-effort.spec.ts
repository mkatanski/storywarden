import type { BetaOutputConfig } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { describe, expectTypeOf, it } from 'vitest';
import type { ClaudeEffort } from '../../../ai/claude-config';

// The Claude config reader lives in `ai/`, which imports no SDK, so its check against the SDK lives
// here, next to the adapter that sends the effort.
describe('ClaudeEffort', () => {
  it('matches the effort levels of the pinned Anthropic SDK', () => {
    // Fails `npm run check` when an SDK update adds or removes an effort level.
    expectTypeOf<ClaudeEffort>().toEqualTypeOf<NonNullable<BetaOutputConfig['effort']>>();
  });
});

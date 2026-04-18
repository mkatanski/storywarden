import { describe, expect, it } from 'vitest';
import { handleCliLine } from '../src/cli.js';

describe('handleCliLine', () => {
  it('returns a readable error message instead of throwing', async () => {
    const message = await handleCliLine(
      {
        handleInput: async () => {
          throw new Error('campaign failed');
        }
      },
      '/campaign broken'
    );

    expect(message).toBe('Error: campaign failed');
  });
});

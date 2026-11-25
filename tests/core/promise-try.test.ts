import { describe, expect, it } from 'vitest';
import { promiseTry } from '../../src/core/promise-try.js';

describe('promiseTry', () => {
  it('runs the operation synchronously, like an async function body', () => {
    const calls: string[] = [];

    void promiseTry(() => calls.push('operation'));
    calls.push('after call');

    expect(calls).toEqual(['operation', 'after call']);
  });

  it('resolves with the value the operation returns', async () => {
    await expect(promiseTry(() => 42)).resolves.toBe(42);
  });

  it('turns a synchronous throw into a rejection', async () => {
    const boom = new Error('boom');
    let result: Promise<never> | undefined;

    expect(() => {
      result = promiseTry(() => {
        throw boom;
      });
    }).not.toThrow();
    await expect(result).rejects.toBe(boom);
  });
});

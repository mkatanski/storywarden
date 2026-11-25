import React, { useEffect, useRef } from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { useSubmit } from '../../src/tui/hooks/use-submit.js';
import type { Message } from '../../src/tui/hooks/use-messages.js';
import { promiseTry } from '../../src/core/promise-try.js';

type ShellStub = {
  handleInput: (line: string) => Promise<{ output: string }>;
  getState: () => { phase: string };
};

type DispatchAction = { type: 'append'; message: Message };

type HarnessProps = {
  shell: ShellStub;
  dispatch: (action: DispatchAction) => void;
};

function Harness({ shell, dispatch }: HarnessProps) {
  const { submit } = useSubmit(shell, dispatch);
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current) {
      return;
    }
    fired.current = true;
    void submit('hi');
  }, [submit]);
  return null;
}

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

describe('useSubmit', () => {
  it('dispatches a user message then a gm reply in the session phase', async () => {
    const shell: ShellStub = {
      getState: () => ({ phase: 'session' }),
      handleInput: vi.fn(() => Promise.resolve({ output: 'ok' }))
    };
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness shell={shell} dispatch={dispatch} />);
    await flush();

    expect(dispatch).toHaveBeenCalledTimes(2);
    const first = dispatch.mock.calls[0]?.[0];
    const second = dispatch.mock.calls[1]?.[0];
    expect(first).toMatchObject({
      type: 'append',
      message: { role: 'user', text: 'hi' }
    });
    expect(first?.message.id).toEqual(expect.any(String));
    expect(second).toMatchObject({
      type: 'append',
      message: { role: 'gm', text: 'ok' }
    });
    expect(second?.message.id).toEqual(expect.any(String));
  });

  it('emits a system reply when the shell is outside session phase', async () => {
    const shell: ShellStub = {
      getState: () => ({ phase: 'idle' }),
      handleInput: vi.fn(() => Promise.resolve({ output: 'no session' }))
    };
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness shell={shell} dispatch={dispatch} />);
    await flush();

    expect(dispatch).toHaveBeenCalledTimes(2);
    const second = dispatch.mock.calls[1]?.[0];
    expect(second).toMatchObject({
      type: 'append',
      message: { role: 'system', text: 'no session' }
    });
  });

  it('dispatches a system error message when handleInput rejects', async () => {
    const shell: ShellStub = {
      getState: () => ({ phase: 'session' }),
      handleInput: vi.fn(() =>
        promiseTry(() => {
          throw new Error('boom');
        })
      )
    };
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness shell={shell} dispatch={dispatch} />);
    await flush();

    expect(dispatch).toHaveBeenCalledTimes(2);
    const second = dispatch.mock.calls[1]?.[0];
    expect(second).toMatchObject({
      type: 'append',
      message: { role: 'system', text: 'Error: boom' }
    });
  });
});

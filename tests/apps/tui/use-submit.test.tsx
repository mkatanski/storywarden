import { useEffect, useRef } from 'react';
import { render } from 'ink-testing-library';
import { describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { useSubmit } from '#apps/tui/hooks/use-submit.js';
import type { Message } from '#apps/tui/hooks/use-messages.js';
import type { TuiController } from '#apps/tui/controller/create-controller.js';
import type { Reply } from '#apps/tui/controller/state.js';
import type { HeaderView } from '#apps/tui/controller/view.js';
import { promiseTry } from '#shared/promise-try.js';

type ControllerStub = Pick<TuiController, 'submit'>;

type DispatchAction = { type: 'append'; message: Message };

type HarnessProps = {
  controller: ControllerStub;
  dispatch: (action: DispatchAction) => void;
};

const SESSION_VIEW: HeaderView = {
  phase: 'session',
  activeCampaign: { id: 'c1', name: 'Camp' },
  activeSession: { id: 's1', title: 'Session 1' },
  systemModule: { id: 'example-fantasy', version: '0.2.0' },
  playMode: 'solo',
  onboardingStep: undefined
};

function Harness({ controller, dispatch }: HarnessProps) {
  const { submit } = useSubmit(controller, dispatch);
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

function replying(replies: Reply[]) {
  const submit = vi.fn<TuiController['submit']>(() => Promise.resolve(replies));

  return { submit, controller: { submit } satisfies ControllerStub };
}

describe('useSubmit', () => {
  it('dispatches a user message then a gm reply', async () => {
    const { submit, controller } = replying([{ role: 'gm', text: 'ok' }]);
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness controller={controller} dispatch={dispatch} />);
    await flush();

    expect(submit).toHaveBeenCalledWith('hi');
    expect(dispatch).toHaveBeenCalledTimes(2);
    const first = dispatch.mock.calls[0]?.[0];
    const second = dispatch.mock.calls[1]?.[0];
    expect(first).toMatchObject({
      type: 'append',
      message: { role: 'user', text: 'hi' }
    });
    expect(first.message.id).toEqual(expect.any(String));
    expect(second).toMatchObject({
      type: 'append',
      message: { role: 'gm', text: 'ok' }
    });
    expect(second.message.id).toEqual(expect.any(String));
  });

  it('keeps a system reply as system while a session is active', async () => {
    const controller: Pick<TuiController, 'submit' | 'getView'> = {
      ...replying([{ role: 'system', text: 'Rule: Grappling (grapple)' }]).controller,
      getView: () => SESSION_VIEW
    };
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness controller={controller} dispatch={dispatch} />);
    await flush();

    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[1]?.[0]).toMatchObject({
      type: 'append',
      message: { role: 'system', text: 'Rule: Grappling (grapple)' }
    });
  });

  it('dispatches every reply in order, each with its own role', async () => {
    const { controller } = replying([
      { role: 'system', text: 'Character imported: char-1' },
      { role: 'gm', text: 'GM opening.' }
    ]);
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness controller={controller} dispatch={dispatch} />);
    await flush();

    expect(dispatch.mock.calls.map(([action]) => action.message)).toEqual([
      { id: expect.any(String), role: 'user', text: 'hi' },
      { id: expect.any(String), role: 'system', text: 'Character imported: char-1' },
      { id: expect.any(String), role: 'gm', text: 'GM opening.' }
    ]);
  });

  it('dispatches a system error message when submit rejects', async () => {
    const controller: ControllerStub = {
      submit: vi.fn<TuiController['submit']>(() =>
        promiseTry(() => {
          throw new Error('boom');
        })
      )
    };
    const dispatch = vi.fn<(action: DispatchAction) => void>();
    render(<Harness controller={controller} dispatch={dispatch} />);
    await flush();

    expect(dispatch).toHaveBeenCalledTimes(2);
    const second = dispatch.mock.calls[1]?.[0];
    expect(second).toMatchObject({
      type: 'append',
      message: { role: 'system', text: 'Error: boom' }
    });
  });
});

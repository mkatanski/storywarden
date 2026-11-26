import { useCallback, useState } from 'react';
import type { Message } from './use-messages.js';
import { toErrorMessage } from '../../core/error-message.js';

type ShellLike = {
  handleInput(line: string): Promise<{ output: string }>;
  getState(): { phase: string };
};

type Dispatch = (action: { type: 'append'; message: Message }) => void;

export function useSubmit(shell: ShellLike, dispatch: Dispatch) {
  const [pending, setPending] = useState(false);

  const submit = useCallback(
    async (text: string) => {
      if (pending) {
        return;
      }
      const user: Message = { id: crypto.randomUUID(), role: 'user', text };
      dispatch({ type: 'append', message: user });
      setPending(true);
      try {
        const { output } = await shell.handleInput(text);
        const role: Message['role'] = shell.getState().phase === 'session' ? 'gm' : 'system';
        dispatch({
          type: 'append',
          message: { id: crypto.randomUUID(), role, text: output }
        });
      } catch (error) {
        const message = toErrorMessage(error);
        dispatch({
          type: 'append',
          message: {
            id: crypto.randomUUID(),
            role: 'system',
            text: `Error: ${message}`
          }
        });
      } finally {
        setPending(false);
      }
    },
    [shell, dispatch, pending]
  );

  return { submit, pending };
}

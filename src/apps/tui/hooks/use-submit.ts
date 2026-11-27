import { useCallback, useState } from 'react';
import type { Message } from './use-messages.js';
import type { TuiController } from '../controller/create-controller.js';
import { toErrorMessage } from '#shared/error-message.js';

type Dispatch = (action: { type: 'append'; message: Message }) => void;

/**
 * Submits one input line to the controller and appends the user's line, then every reply with the
 * role the controller gave it. A rejected submit still shows as an `Error: <message>` reply.
 */
export function useSubmit(controller: Pick<TuiController, 'submit'>, dispatch: Dispatch) {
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
        const replies = await controller.submit(text);
        for (const reply of replies) {
          dispatch({
            type: 'append',
            message: { id: crypto.randomUUID(), role: reply.role, text: reply.text }
          });
        }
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
    [controller, dispatch, pending]
  );

  return { submit, pending };
}

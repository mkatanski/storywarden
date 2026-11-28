import { useEffect, useReducer, type Dispatch } from 'react';
import type { TuiController } from '../controller/create-controller.js';

export type MessageRole = 'user' | 'gm' | 'system';

export type Message = {
  id: string;
  role: MessageRole;
  text: string;
};

export type MessagesAction =
  { type: 'append'; message: Message } | { type: 'replaceLast'; message: Message };

export function messagesReducer(state: Message[], action: MessagesAction): Message[] {
  switch (action.type) {
    case 'append':
      return [...state, action.message];
    case 'replaceLast':
      if (state.length === 0) {
        return state;
      }
      return [...state.slice(0, -1), action.message];
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function useMessages() {
  return useReducer(messagesReducer, [] as Message[]);
}

/** Appends the controller's welcome reply, with its role, when mounted. */
export function useWelcomeMessage(
  controller: Pick<TuiController, 'welcome'>,
  dispatch: Dispatch<MessagesAction>
): void {
  useEffect(() => {
    const welcome = controller.welcome();

    dispatch({
      type: 'append',
      message: {
        id: crypto.randomUUID(),
        role: welcome.role,
        text: welcome.text
      }
    });
  }, [dispatch, controller]);
}

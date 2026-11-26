import { useEffect, useReducer, type Dispatch } from 'react';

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

/** Appends the shell's welcome message as a system message when mounted. */
export function useWelcomeMessage(
  shell: { getWelcomeMessage(): string },
  dispatch: Dispatch<MessagesAction>
): void {
  useEffect(() => {
    dispatch({
      type: 'append',
      message: {
        id: crypto.randomUUID(),
        role: 'system',
        text: shell.getWelcomeMessage()
      }
    });
  }, [dispatch, shell]);
}

import { describe, expect, it } from 'vitest';
import { messagesReducer, type Message } from '../../src/tui/hooks/use-messages.js';

const base: Message = { id: 'a', role: 'user', text: 'hi' };

describe('messagesReducer', () => {
  it('appends a message', () => {
    const next = messagesReducer([], { type: 'append', message: base });
    expect(next).toEqual([base]);
  });

  it('replaces the last message', () => {
    const replacement: Message = { id: 'a', role: 'gm', text: 'hello' };
    const next = messagesReducer([base], { type: 'replaceLast', message: replacement });
    expect(next).toEqual([replacement]);
  });

  it('replaceLast on empty history is a no-op', () => {
    const next = messagesReducer([], { type: 'replaceLast', message: base });
    expect(next).toEqual([]);
  });
});

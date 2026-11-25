import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { MessageView } from '../../src/tui/components/message.js';
import type { Message } from '../../src/tui/hooks/use-messages.js';

describe('MessageView', () => {
  it('renders a user message with "you ▸" label', () => {
    const message: Message = { id: '1', role: 'user', text: 'hi' };
    const { lastFrame } = render(<MessageView message={message} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('you ▸');
    expect(frame).toContain('hi');
  });

  it('renders a gm message with markdown bold ANSI', () => {
    const message: Message = { id: '2', role: 'gm', text: '**bold**' };
    const { lastFrame } = render(<MessageView message={message} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('\u001b[1m');
  });

  it('renders a system message with "sys ▸" label and no markdown transformation', () => {
    const message: Message = { id: '3', role: 'system', text: 'sys line' };
    const { lastFrame } = render(<MessageView message={message} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('sys ▸');
    expect(frame).toContain('sys line');
  });
});

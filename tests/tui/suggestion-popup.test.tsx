import React from 'react';
import {render} from 'ink-testing-library';
import {describe, expect, it} from 'vitest';
import {COMMAND_CATALOG} from '../../src/app/command-catalog.js';
import {SuggestionPopup} from '../../src/tui/components/suggestion-popup.js';

describe('SuggestionPopup', () => {
  it('filters idle commands by prefix "ca" and marks the selected row', () => {
    const {lastFrame} = render(
      <SuggestionPopup
        commands={COMMAND_CATALOG.idle}
        filter="ca"
        selectedIndex={0}
      />
    );

    const frame = lastFrame() ?? '';
    expect(frame).toContain('campaign list');
    expect(frame).toContain('campaign create');
    expect(frame).toContain('campaign resume');
    expect(frame).not.toContain('systems');

    const lines = frame.split('\n');
    const selectedLine = lines.find((line) => line.includes('▸'));
    expect(selectedLine).toBeDefined();
    expect(selectedLine).toContain('campaign list');
  });

  it('renders every idle command when the filter is empty', () => {
    const {lastFrame} = render(
      <SuggestionPopup
        commands={COMMAND_CATALOG.idle}
        filter=""
        selectedIndex={0}
      />
    );

    const frame = lastFrame() ?? '';
    for (const command of COMMAND_CATALOG.idle) {
      expect(frame).toContain(command.name);
    }
    expect(COMMAND_CATALOG.idle).toHaveLength(6);
  });

  it('moves the selection marker when selectedIndex changes', () => {
    const {lastFrame} = render(
      <SuggestionPopup
        commands={COMMAND_CATALOG.idle}
        filter=""
        selectedIndex={1}
      />
    );

    const frame = lastFrame() ?? '';
    const lines = frame.split('\n');
    const markerLines = lines.filter((line) => line.includes('▸'));
    expect(markerLines).toHaveLength(1);
    expect(markerLines[0]).toContain(COMMAND_CATALOG.idle[1].name);
  });
});

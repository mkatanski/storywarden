import { Box } from 'ink';
import { Scrollback } from './scrollback';
import type { Message } from '../hooks/use-messages';
import type { ScrollbackViewport } from '../hooks/use-scrollback-viewport';
import type { Selection } from '../hooks/use-selection';
import { THINKING_LABEL } from '../text';

type Props = {
  messages: Message[];
  pending: boolean;
  selection: Selection | null;
  viewport: ScrollbackViewport;
};

/** The scrollback, sized to the viewport, reporting its rendered lines back for mouse selection. */
export function ScrollbackPane({ messages, pending, selection, viewport }: Props) {
  const { effectiveOffset, viewportHeight, totalCols, scrollbackLinesRef } = viewport;

  return (
    <Box flexGrow={1} flexDirection="column" overflow="hidden">
      <Scrollback
        messages={messages}
        pending={pending ? THINKING_LABEL : null}
        scrollOffset={effectiveOffset}
        viewportHeight={viewportHeight}
        viewportWidth={totalCols}
        selection={selection}
        onLinesComputed={(lines, firstVisibleBufferLine) => {
          scrollbackLinesRef.current = { lines, firstVisibleBufferLine };
        }}
      />
    </Box>
  );
}

import { useState } from 'react';
import { Box } from 'ink';
import { Header } from './components/header.js';
import { ScrollbackPane } from './components/scrollback-pane.js';
import { SuggestionPopup } from './components/suggestion-popup.js';
import { InputBox } from './components/input-box.js';
import { Footer } from './components/footer.js';
import { useCtrlCExit } from './hooks/use-ctrl-c-exit.js';
import { useLineSubmit } from './hooks/use-line-submit.js';
import { useMessages, useWelcomeMessage } from './hooks/use-messages.js';
import { useMouseReporting } from './hooks/use-mouse.js';
import { useScrollbackMouse } from './hooks/use-scrollback-mouse.js';
import { useScrollbackViewport, useScrollKeys } from './hooks/use-scrollback-viewport.js';
import { useSelectionResets, useSelectionTracking } from './hooks/use-selection-tracking.js';
import { usePopupKeys, useSlashPopup } from './hooks/use-slash-popup.js';
import { useSubmit } from './hooks/use-submit.js';
import type { TuiController } from './controller/create-controller.js';

type Props = {
  controller: Pick<
    TuiController,
    'welcome' | 'getView' | 'getAvailableCommands' | 'submit' | 'dispose'
  >;
  /** Called on the second Ctrl+C while the GM is thinking; must end the process. */
  onForceExit: () => void;
};

function formatCopiedStatus(copiedCharCount: number | null): string | null {
  return copiedCharCount !== null
    ? `Copied ${copiedCharCount} char${copiedCharCount === 1 ? '' : 's'}`
    : null;
}

export function App({ controller, onForceExit }: Props) {
  const [messages, dispatch] = useMessages();
  const { submit, pending } = useSubmit(controller, dispatch);
  const { forceExitArmed } = useCtrlCExit({ pending, onForceExit });
  const [input, setInput] = useState('');
  const selection = useSelectionTracking();
  useMouseReporting();
  useWelcomeMessage(controller, dispatch);

  const view = controller.getView();
  const allCommands = controller.getAvailableCommands();
  const popup = useSlashPopup(input, allCommands);
  const { showPopup } = popup;
  const viewport = useScrollbackViewport({
    input,
    showPopup,
    popupMatchCount: popup.popupMatches.length
  });

  useScrollbackMouse(selection, viewport);
  useSelectionResets(selection, {
    messageCount: messages.length,
    showPopup,
    totalRows: viewport.totalRows,
    totalCols: viewport.totalCols
  });
  useScrollKeys(viewport, showPopup, selection.selectionDispatch);

  const handleSubmit = useLineSubmit({
    submit,
    selection,
    setInput,
    setPopupDismissed: popup.setPopupDismissed,
    setScrollOffset: viewport.setScrollOffset
  });
  usePopupKeys(popup, { setInput, handleSubmit });

  return (
    <Box flexDirection="column" height={viewport.totalRows}>
      <Header view={view} />
      <ScrollbackPane
        messages={messages}
        pending={pending}
        selection={selection.selectionState.selection}
        viewport={viewport}
      />
      {showPopup && (
        <SuggestionPopup
          commands={allCommands}
          filter={popup.filter}
          selectedIndex={popup.popupIndex}
        />
      )}
      <InputBox
        value={input}
        onChange={setInput}
        onSubmit={(text) => {
          void handleSubmit(text);
        }}
        disabled={pending}
        suppressSubmit={showPopup}
      />
      <Footer
        pending={pending}
        forceExitArmed={forceExitArmed}
        status={formatCopiedStatus(selection.selectionState.copiedCharCount)}
      />
    </Box>
  );
}

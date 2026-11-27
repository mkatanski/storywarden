import type { Storywarden } from '#use-cases/index.js';
import { toErrorMessage } from '#shared/error-message.js';
import { COMMAND_CATALOG, type CommandSuggestion } from '../commands/catalog.js';
import { parseCommand, type ParsedCommand } from '../commands/parse-command.js';
import { presentWelcome } from '../presenters/messages.js';
import { routeCampaign } from './routes-campaign.js';
import { routeDialog } from './routes-dialog.js';
import { routeOutsideSession, routeSystems } from './routes-idle.js';
import { routeOnboarding } from './routes-onboarding.js';
import { routeSession } from './routes-session.js';
import { systemReply, type Reply, type RouteResult, type TuiState } from './state.js';
import { buildHeaderView, phaseOf, type HeaderView } from './view.js';

export type TuiController = {
  welcome(): Reply;
  submit(line: string): Promise<Reply[]>;
  getView(): HeaderView;
  getAvailableCommands(): CommandSuggestion[];
  dispose(): void;
};

/** The dialog step or the onboarding takes the input first; null passes it on. */
function routeStep(
  storywarden: Storywarden,
  state: TuiState,
  line: string,
  command: ParsedCommand | null
): RouteResult | Promise<RouteResult | null> | null {
  switch (state.kind) {
    case 'dialog':
      return routeDialog(storywarden, state, line, command);
    case 'onboarding':
      return routeOnboarding(state.onboarding, command);
    case 'idle':
    case 'session':
      return null;
  }
}

async function route(
  storywarden: Storywarden,
  state: TuiState,
  line: string
): Promise<RouteResult> {
  const command = parseCommand(line);

  if (command?.name === 'systems') {
    return routeSystems(storywarden);
  }

  const stepResult = await routeStep(storywarden, state, line, command);

  if (stepResult) {
    return stepResult;
  }

  if (command?.name === 'campaign') {
    return routeCampaign(storywarden, state, command.args);
  }

  if (state.kind === 'session') {
    return routeSession(state.session, line, command);
  }

  return routeOutsideSession();
}

/**
 * The TUI's state machine over the facade: it holds the dialog step or the active onboarding or
 * session handle, routes each input line, and answers with replies marked GM or system. Any
 * exception becomes one `Error: <message>` reply and leaves the state as it was.
 */
export function createTuiController(storywarden: Storywarden): TuiController {
  let state: TuiState = { kind: 'idle' };

  return {
    welcome() {
      return systemReply(presentWelcome());
    },
    async submit(line) {
      try {
        const result = await route(storywarden, state, line);

        if (result.next) {
          state = result.next;
        }

        return result.replies;
      } catch (error) {
        return [systemReply(`Error: ${toErrorMessage(error)}`)];
      }
    },
    getView() {
      return buildHeaderView(state);
    },
    getAvailableCommands() {
      return COMMAND_CATALOG[phaseOf(state)];
    },
    dispose() {
      storywarden.dispose();
    }
  };
}

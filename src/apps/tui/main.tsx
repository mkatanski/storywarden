import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { render, type Instance } from 'ink';
import { openStorywarden, type Storywarden } from '#use-cases/index.js';
import { App } from './app.js';
import { createTuiController } from './controller/create-controller.js';
import { toErrorMessage } from '#shared/error-message.js';

/** The exit code of a process ended by Ctrl+C (128 + SIGINT). */
const FORCED_EXIT_CODE = 130;

/**
 * Leaves the TUI while a GM turn is still running. The Codex SDK call cannot be cancelled and would
 * keep the process alive until the GM answers, so restore the terminal, dispose the facade (which
 * closes the app scope it shares with its sessions) and end the process now.
 */
function forceExit(instance: Instance, storywarden: Storywarden): void {
  instance.unmount();
  storywarden.dispose();
  process.exit(FORCED_EXIT_CODE);
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  process.loadEnvFile();

  if (!process.stdin.isTTY) {
    console.error(
      'codex-dm TUI requires a TTY. Drive the use cases programmatically via openStorywarden.'
    );
    process.exitCode = 1;
    return;
  }

  const storywarden = openStorywarden(env);
  const instance: Instance = render(
    <App
      controller={createTuiController(storywarden)}
      onForceExit={() => {
        forceExit(instance, storywarden);
      }}
    />,
    // The App handles Ctrl+C itself, so that a press while the GM is thinking can ask for a second.
    { alternateScreen: true, exitOnCtrlC: false }
  );
  try {
    await instance.waitUntilExit();
  } finally {
    storywarden.dispose();
  }
}

const entrypoint = process.argv[1];

if (entrypoint && import.meta.url === pathToFileURL(path.resolve(entrypoint)).href) {
  void main().catch((error: unknown) => {
    const message = toErrorMessage(error);
    console.error(message);
    process.exitCode = 1;
  });
}

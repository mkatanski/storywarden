import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { render, type Instance } from 'ink';
import { createCliShell, type CliShell } from '#use-cases/index.js';
import { App } from '#apps/tui/app.js';
import { toErrorMessage } from '#shared/error-message.js';

/** The exit code of a process ended by Ctrl+C (128 + SIGINT). */
const FORCED_EXIT_CODE = 130;

/**
 * Leaves the TUI while a GM turn is still running. The Codex SDK call cannot be cancelled and would
 * keep the process alive until the GM answers, so restore the terminal, close SQLite and end the
 * process now.
 */
function forceExit(instance: Instance, shell: CliShell): void {
  instance.unmount();
  shell.dispose();
  process.exit(FORCED_EXIT_CODE);
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  process.loadEnvFile();

  if (!process.stdin.isTTY) {
    console.error(
      'codex-dm TUI requires a TTY. Drive the shell programmatically via createCliShell.'
    );
    process.exitCode = 1;
    return;
  }

  const shell = createCliShell(env);
  const instance: Instance = render(
    <App
      shell={shell}
      onForceExit={() => {
        forceExit(instance, shell);
      }}
    />,
    // The App handles Ctrl+C itself, so that a press while the GM is thinking can ask for a second.
    { alternateScreen: true, exitOnCtrlC: false }
  );
  try {
    await instance.waitUntilExit();
  } finally {
    shell.dispose();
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

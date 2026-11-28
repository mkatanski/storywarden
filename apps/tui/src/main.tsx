import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { render, type Instance } from 'ink';
import { openStorywarden, type AppPaths, type Storywarden } from '@storywarden/play';
import { App } from './app';
import { createTuiController } from './controller/create-controller';
import { toErrorMessage } from '@storywarden/shared/util';

/** The exit code of a process ended by Ctrl+C (128 + SIGINT). */
const FORCED_EXIT_CODE = 130;

// The bundle, `apps/tui/dist/main.js`, sits three folders below the workspace root, as this file
// does in the source tree.
const workspaceRoot = new URL('../../../', import.meta.url);

/** The workspace's system modules, and the MCP server bundle that the TUI's build builds first. */
const appPaths: AppPaths = {
  systemsRoot: fileURLToPath(new URL('systems/', workspaceRoot)),
  mcpServerEntry: fileURLToPath(new URL('apps/mcp-server/dist/main.js', workspaceRoot))
};

/**
 * Leaves the TUI while a GM turn is still running. The Codex SDK call cannot be cancelled and would
 * keep the process alive until the GM answers, so restore the terminal, dispose the facade (which
 * closes the application context its sessions share) and end the process now.
 */
async function forceExit(instance: Instance, storywarden: Storywarden): Promise<void> {
  instance.unmount();

  try {
    await storywarden.dispose();
  } finally {
    process.exit(FORCED_EXIT_CODE);
  }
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

  const storywarden = await openStorywarden(env, appPaths);
  const instance: Instance = render(
    <App
      controller={createTuiController(storywarden)}
      onForceExit={() => {
        void forceExit(instance, storywarden);
      }}
    />,
    // The App handles Ctrl+C itself, so that a press while the GM is thinking can ask for a second.
    { alternateScreen: true, exitOnCtrlC: false }
  );
  try {
    await instance.waitUntilExit();
  } finally {
    await storywarden.dispose();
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

import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { INestApplicationContext } from '@nestjs/common';
// `@nestjs/common` marks this class as public API but exports it from its index only as a type, so
// it comes from its own module, which the package's `exports` map serves.
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface';
import { NestFactory } from '@nestjs/core';
import { render, type Instance } from 'ink';
import {
  bundledSystemsRoot,
  StorywardenService,
  type AppPaths,
  type UserMachine
} from '@storywarden/play';
import { toErrorMessage } from '@storywarden/shared/util';
import { App } from './app';
import { createTuiController } from './controller/create-controller';
import { loadOptionalEnvFile } from './env-file';
import { TuiModule } from './tui.module';

/** The exit code of a process ended by Ctrl+C (128 + SIGINT). */
const FORCED_EXIT_CODE = 130;

/**
 * The signals that close the application context before they end the process. Ink reads the
 * terminal in raw mode, so Ctrl+C reaches the App as a key press; a SIGINT comes from outside, or
 * before ink takes the terminal.
 */
const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGHUP', 'SIGINT'];

// The bundle, `apps/tui/dist/main.js`, sits three folders below the workspace root, as this file
// does in the source tree.
const workspaceRoot = new URL('../../../', import.meta.url);

/**
 * The system modules installed with the TUI, and the MCP server bundle that the TUI's build builds
 * first.
 */
const appPaths: AppPaths = {
  systemsRoot: bundledSystemsRoot(import.meta.url),
  mcpServerEntry: fileURLToPath(new URL('apps/mcp-server/dist/main.js', workspaceRoot))
};

/**
 * Nest logs nothing, because ink draws on stdout, and a failed bootstrap rejects instead of ending
 * the process, so `main` reports it.
 */
function contextOptions(): NestApplicationContextOptions {
  const options = new NestApplicationContextOptions();
  options.logger = false;
  options.abortOnError = false;
  return options;
}

/**
 * Leaves the TUI while a GM turn is still running. The Codex SDK call cannot be cancelled and would
 * keep the process alive until the GM answers, so restore the terminal, close the application
 * context (its database connection, which every handle of the facade shares) and end the process
 * now.
 */
async function forceExit(instance: Instance, app: INestApplicationContext): Promise<void> {
  instance.unmount();

  try {
    await app.close();
  } finally {
    process.exit(FORCED_EXIT_CODE);
  }
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  // The settings come from the environment, and from a `.env` in the folder the TUI starts in when
  // there is one.
  loadOptionalEnvFile(env, path.resolve('.env'), (file) => readFileSync(file, 'utf8'));

  if (!process.stdin.isTTY) {
    console.error(
      "codex-dm TUI requires a TTY. Drive the use cases programmatically through PlayModule's StorywardenService."
    );
    process.exitCode = 1;
    return;
  }

  // The default data directory depends on the machine, which the MCP server reads the same way, so
  // both open the same database.
  const machine: UserMachine = { platform: process.platform, homeDir: os.homedir() };
  const app = await NestFactory.createApplicationContext(
    TuiModule.forRoot(env, appPaths, machine),
    contextOptions()
  );
  // Nest closes the context on these signals, then raises the signal again to end the process;
  // ink restores the terminal on the way out.
  app.enableShutdownHooks(SHUTDOWN_SIGNALS);

  try {
    const storywarden = app.get(StorywardenService).open();
    const instance: Instance = render(
      <App
        controller={createTuiController(storywarden)}
        onForceExit={() => {
          void forceExit(instance, app);
        }}
      />,
      // The App handles Ctrl+C itself, so that a press while the GM is thinking can ask for a second.
      { alternateScreen: true, exitOnCtrlC: false }
    );
    await instance.waitUntilExit();
  } finally {
    await app.close();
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

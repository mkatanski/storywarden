import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { render } from 'ink';
import { createCliShell } from './app/shell.js';
import { App } from './tui/app.js';
import { toErrorMessage } from './core/error-message.js';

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
  const instance = render(<App shell={shell} />, { alternateScreen: true });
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

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLiveSession } from './app/bootstrap.js';
import { loadConfig } from './config/env.js';
import { startRepl } from './terminal/repl.js';

type CliSession = {
  handleInput: (line: string) => Promise<{ output: string }>;
};

export async function handleCliLine(session: CliSession, line: string) {
  try {
    return (await session.handleInput(line)).output;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return `Error: ${message}`;
  }
}

export async function main(env = process.env) {
  process.loadEnvFile?.();
  loadConfig(env);

  const session = createLiveSession(env);

  await startRepl(async (line) => handleCliLine(session, line));
}

const entrypoint = process.argv[1];

if (entrypoint && import.meta.url === pathToFileURL(path.resolve(entrypoint)).href) {
  void main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);

    console.error(message);
    process.exitCode = 1;
  });
}

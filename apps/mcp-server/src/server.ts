import type { INestApplicationContext } from '@nestjs/common';
// `@nestjs/common` marks this class as public API but exports it from its index only as a type, so
// it comes from its own module, which the package's `exports` map serves.
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface';
import { NestFactory } from '@nestjs/core';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { assertContainedSegments } from '@storywarden/game-systems';
import type { McpServerProcessOptions } from '@storywarden/play';
import { McpServerModule, type McpServerModuleOptions } from './mcp-server.module';
import { StderrLogger } from './stderr-logger';
import { StdioServer } from './stdio-server';

/**
 * Nest logs to stderr, because stdout carries the protocol, and only what needs attention, without
 * colours: Codex starts a server per GM thread and keeps its stderr in a log. A failed bootstrap
 * rejects instead of ending the process, so the entry point reports it.
 */
function contextOptions(): NestApplicationContextOptions {
  const options = new NestApplicationContextOptions();
  options.logger = new StderrLogger({ logLevels: ['fatal', 'error', 'warn'], colors: false });
  options.abortOnError = false;
  return options;
}

/**
 * Creates the application context of the MCP server for one session. The ids that name folders
 * are checked first, so nothing opens for an id that could not name one; a failed check rejects.
 */
export async function createMcpServer(
  args: McpServerProcessOptions,
  options: McpServerModuleOptions = {}
): Promise<INestApplicationContext> {
  assertContainedSegments(args.systemsRoot, args.systemId, args.systemVersion);
  // The campaign's files live in a folder named after its id.
  assertSafePathSegment(args.campaignId, 'campaignId');

  return NestFactory.createApplicationContext(
    McpServerModule.forSession(args, options),
    contextOptions()
  );
}

/**
 * Serves the tools of one session on stdio, from an application context of its own, and returns
 * the context, which the process closes when it stops serving. When the session cannot be served,
 * the context is closed before the error is rethrown.
 */
export async function startMcpServer(
  args: McpServerProcessOptions
): Promise<INestApplicationContext> {
  const app = await createMcpServer(args);

  try {
    await app.get(StdioServer).serve();
  } catch (error) {
    await app.close();
    throw error;
  }

  return app;
}

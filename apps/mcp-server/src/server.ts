import type { INestApplicationContext } from '@nestjs/common';
// `@nestjs/common` marks this class as public API but exports it from its index only as a type, so
// it comes from its own module, which the package's `exports` map serves.
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface';
import { NestFactory } from '@nestjs/core';
import type { McpServerPaths } from './mcp-server-args';
import { McpServerModule, type McpServerModuleOptions } from './mcp-server.module';
import { StderrLogger } from './stderr-logger';
import { StdioServer } from './stdio-server';

/**
 * Nest logs to stderr, because stdout carries the protocol, and only what needs attention, without
 * colours: an MCP client keeps the server's stderr in a log. A failed bootstrap rejects instead of
 * ending the process, so the entry point reports it.
 */
function contextOptions(): NestApplicationContextOptions {
  const options = new NestApplicationContextOptions();
  options.logger = new StderrLogger({ logLevels: ['fatal', 'error', 'warn'], colors: false });
  options.abortOnError = false;
  return options;
}

/** Creates the application context of the MCP server on the database and modules of `paths`. */
export function createMcpServer(
  paths: McpServerPaths,
  options: McpServerModuleOptions = {}
): Promise<INestApplicationContext> {
  return NestFactory.createApplicationContext(
    McpServerModule.forRoot(paths, options),
    contextOptions()
  );
}

/**
 * Serves play's host tools and the session tools on stdio, from an application context of its own,
 * and returns the context, which the process closes when it stops serving. When the server cannot
 * serve, the context is closed before the error is rethrown.
 */
export async function startMcpServer(paths: McpServerPaths): Promise<INestApplicationContext> {
  const app = await createMcpServer(paths);

  try {
    await app.get(StdioServer).serve();
  } catch (error) {
    await app.close();
    throw error;
  }

  return app;
}

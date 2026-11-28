import type { INestApplicationContext } from '@nestjs/common';
// `@nestjs/common` marks this class as public API but exports it from its index only as a type, so
// it comes from its own module, which the package's `exports` map serves.
import { NestApplicationContextOptions } from '@nestjs/common/interfaces/nest-application-context-options.interface';
import { NestFactory } from '@nestjs/core';
import { PlayModule, type PlayModuleOptions } from './play.module';

/**
 * Nest logs nothing, because the TUI draws on stdout and the MCP server speaks its protocol there,
 * and a failed bootstrap rejects instead of ending the process, so the entry point reports it.
 */
function contextOptions(): NestApplicationContextOptions {
  const options = new NestApplicationContextOptions();
  options.logger = false;
  options.abortOnError = false;
  return options;
}

/**
 * Creates the application context of `PlayModule` for one runtime entry point, which closes it
 * when it closes. A failed bootstrap rejects with the error of the provider that failed.
 */
export function createPlayApplication(
  options: PlayModuleOptions
): Promise<INestApplicationContext> {
  return NestFactory.createApplicationContext(PlayModule.forRoot(options), contextOptions());
}

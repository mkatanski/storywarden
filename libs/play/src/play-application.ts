import type { INestApplicationContext, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PlayModule, type PlayModuleOptions } from './play.module';

/**
 * Nest logs nothing, because the TUI draws on stdout and the MCP server speaks its protocol there,
 * and a failed bootstrap rejects instead of ending the process, so the entry point reports it.
 */
const CONTEXT_OPTIONS: Pick<NestApplicationOptions, 'logger' | 'abortOnError'> = {
  logger: false,
  abortOnError: false
};

/**
 * Creates the application context of `PlayModule` for one runtime entry point, which closes it
 * when it closes. A failed bootstrap rejects with the error of the provider that failed.
 */
export function createPlayApplication(
  options: PlayModuleOptions
): Promise<INestApplicationContext> {
  return NestFactory.createApplicationContext(PlayModule.forRoot(options), CONTEXT_OPTIONS);
}

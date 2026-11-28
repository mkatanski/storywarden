import { ConsoleLogger, type LogLevel } from '@nestjs/common';

/**
 * Nest's console logger with every line on stderr: stdout carries the MCP protocol, and one stray
 * line there breaks it. Nest's own `ConsoleLogger` writes everything below `error` to stdout.
 */
export class StderrLogger extends ConsoleLogger {
  protected override printMessages(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    _writeStreamType?: 'stdout' | 'stderr',
    errorStack?: unknown,
    params?: Record<string, unknown>
  ): void {
    super.printMessages(messages, context, logLevel, 'stderr', errorStack, params);
  }
}

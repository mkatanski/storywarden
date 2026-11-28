import type { TurnMetadata } from '@storywarden/shared/domain';

/**
 * The file per session that names the turn the MCP server process attributes its tool events to:
 * the live session's GM writes it before each run, and the MCP server process reads it at each
 * call that needs the turn.
 */
export abstract class TurnContextFiles {
  /** Writes the turn the next tool calls belong to; `null` means no turn. */
  abstract write(file: string, metadata: TurnMetadata | null): Promise<void>;

  /**
   * The turn the file names; `undefined` without a file, for a missing file, or for a file that
   * names no turn. A file that names a malformed turn fails.
   */
  abstract read(file: string | undefined): TurnMetadata | undefined;
}

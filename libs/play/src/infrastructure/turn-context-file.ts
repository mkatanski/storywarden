import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import type { TurnMetadata } from '@storywarden/shared/domain';

/**
 * Writes the turn the next tool calls belong to; `null` writes `{}`, which means no turn. The
 * session's GM runtime writes it before each run, and the MCP server process reads it back.
 */
export async function writeTurnContext(file: string, metadata: TurnMetadata | null): Promise<void> {
  await fsPromises.mkdir(path.dirname(file), { recursive: true });
  await fsPromises.writeFile(file, JSON.stringify(metadata ?? {}), 'utf8');
}

/**
 * Reads the turn back; `undefined` without a file, for a missing file, or for a file that names no
 * turn. A file that names a malformed turn fails with `Invalid turn context file: <file>`.
 */
export function readTurnContextMetadata(turnContextFile?: string): TurnMetadata | undefined {
  if (!turnContextFile) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(turnContextFile, 'utf8')) as {
      policyVersionId?: unknown;
      turnId?: unknown;
    };
    const policyVersionId = parsed.policyVersionId;

    if (parsed.turnId === undefined && policyVersionId === undefined) {
      return undefined;
    }

    if (
      typeof parsed.turnId !== 'string' ||
      parsed.turnId.trim().length === 0 ||
      typeof policyVersionId !== 'number' ||
      !Number.isInteger(policyVersionId)
    ) {
      throw new Error(`Invalid turn context file: ${turnContextFile}`);
    }

    return {
      turnId: parsed.turnId,
      policyVersionId
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }

    throw error;
  }
}

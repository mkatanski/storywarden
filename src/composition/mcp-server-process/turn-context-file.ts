import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

/** The turn the MCP server process attributes its events to, read from a file per session. */
export type TurnContextMetadata = { turnId: string; policyVersionId: number };

/**
 * Writes the turn the next tool calls belong to; `null` writes `{}`, which means no turn. The
 * session's GM runtime writes it before each run, and the MCP server process reads it back.
 */
export async function writeTurnContext(
  file: string,
  metadata: TurnContextMetadata | null
): Promise<void> {
  await fsPromises.mkdir(path.dirname(file), { recursive: true });
  await fsPromises.writeFile(file, JSON.stringify(metadata ?? {}), 'utf8');
}

export function readTurnContextMetadata(turnContextFile?: string) {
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

import path from 'node:path';
import { assertSafePathSegment } from '@storywarden/core/filesystem';

/**
 * Where a live session's GM keeps its files: the session's work directory
 * (`<dataDir>/runtime/<campaignId>/<sessionId>`), which the agent runtime gets as `workDir`, and
 * the turn context file at its root, which the MCP server process reads. The runtime keeps its own
 * files in a subdirectory and gives the model no write access outside it, so the model cannot edit
 * the turn context file and move tool events to another turn. Both ids must be single safe path
 * segments.
 */
export function gmSessionPaths(dataDir: string, campaignId: string, sessionId: string) {
  const workDir = path.join(
    dataDir,
    'runtime',
    assertSafePathSegment(campaignId, 'campaignId'),
    assertSafePathSegment(sessionId, 'sessionId')
  );

  return { workDir, turnContextFile: path.join(workDir, 'turn-context.json') };
}

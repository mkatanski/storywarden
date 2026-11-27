import path from 'node:path';
import { assertSafePathSegment } from '#infra/filesystem/path-segment.js';

/**
 * Where a live session's GM keeps its files: the runtime's private work directory
 * (`<dataDir>/runtime/<campaignId>/<sessionId>`) and the turn context file the MCP server process
 * reads. Both ids must be single safe path segments.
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

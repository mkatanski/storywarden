import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { gmSessionPaths } from '#use-cases/live-session/gm/paths.js';

describe('gmSessionPaths', () => {
  it('puts the work directory and the turn context file under the data directory', () => {
    const workDir = path.join('/data', 'runtime', 'campaign-1', 'session-1');

    expect(gmSessionPaths('/data', 'campaign-1', 'session-1')).toEqual({
      workDir,
      turnContextFile: path.join(workDir, 'turn-context.json')
    });
  });

  it('rejects session ids that are not a single safe path segment', () => {
    expect(() => gmSessionPaths('/data', 'campaign-1', '../escape')).toThrowError(
      /sessionId must be a single safe path segment/
    );
  });

  it('rejects campaign ids that are not a single safe path segment', () => {
    expect(() => gmSessionPaths('/data', '../escape', 'session-1')).toThrowError(
      /campaignId must be a single safe path segment/
    );
  });
});

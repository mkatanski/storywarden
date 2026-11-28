import path from 'node:path';
import { loadConfig, type EnvInput } from '@storywarden/core/config';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { DEFAULT_CAMPAIGN_ID } from './defaults';
import { gmSessionPaths } from './gm/paths';
import type { LiveSessionOptions } from './live-session.types';

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

/** The database file in a data directory; one process opens one connection to it. */
export function databaseFileIn(dataDir: string) {
  return path.join(dataDir, 'codex-dm.sqlite');
}

/**
 * What a live session in `dataDir` plays: the campaign and session ids, and the GM's paths. Checks
 * both ids as path segments; opens and writes nothing.
 */
export function liveSessionTargetIn(
  dataDir: string,
  options: Pick<LiveSessionOptions, 'campaignId' | 'sessionId'>
) {
  const campaignId = assertSafePathSegment(options.campaignId ?? DEFAULT_CAMPAIGN_ID, 'campaignId');
  const sessionId = options.sessionId ?? defaultSessionIdForCampaign(campaignId);
  const gmPaths = gmSessionPaths(dataDir, campaignId, sessionId);

  return { dataDir, campaignId, sessionId, gmPaths };
}

/**
 * What a live session plays and where: the data directory (the option's, or the configured one),
 * the campaign and session ids, and the GM's paths. Checks both ids as path segments; opens and
 * writes nothing, so a caller that creates an application context for the session runs it first.
 */
export function resolveLiveSessionTarget(env: EnvInput, options: LiveSessionOptions) {
  return liveSessionTargetIn(path.resolve(options.dataDir ?? loadConfig(env).dataDir), options);
}

export type LiveSessionTarget = ReturnType<typeof liveSessionTargetIn>;

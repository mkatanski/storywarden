import path from 'node:path';
import { resolveDataDir, type EnvInput } from '@storywarden/core/config';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { DEFAULT_CAMPAIGN_ID } from './defaults';
import type { LiveSessionOptions } from './live-session.types';

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

/**
 * The campaign and session a live session plays. Checks both ids as single safe path segments, as
 * every id that may name a folder is checked; opens and writes nothing.
 */
export function liveSessionIds(options: Pick<LiveSessionOptions, 'campaignId' | 'sessionId'>) {
  const campaignId = assertSafePathSegment(options.campaignId ?? DEFAULT_CAMPAIGN_ID, 'campaignId');
  const sessionId = assertSafePathSegment(
    options.sessionId ?? defaultSessionIdForCampaign(campaignId),
    'sessionId'
  );

  return { campaignId, sessionId };
}

/**
 * What a live session plays and where: the data directory (the option's, or the one
 * `STORYWARDEN_DATA_DIR` names), and the campaign and session ids. Checks both ids as path
 * segments; opens and writes nothing, so a caller that creates an application context for the
 * session runs it first.
 */
export function resolveLiveSessionTarget(env: EnvInput, options: LiveSessionOptions) {
  return {
    dataDir: path.resolve(options.dataDir ?? resolveDataDir(env)),
    ...liveSessionIds(options)
  };
}

import { Injectable } from '@nestjs/common';
import { EventLogRepository } from '@storywarden/audit';
import type { EnvInput } from '@storywarden/core/config';
import { LiveNarrations } from './narration';
import { SessionHandles } from './session-handle';
import {
  LiveSessionSetups,
  resolveLiveSessionTarget,
  type LiveSessionSetupOptions
} from './session-setup';
import type { LiveSession } from './live-session.types';

/**
 * Opens live sessions in the application context: each one plays in the context's data directory,
 * on its one connection, with its agent runtime and rules lookups.
 */
@Injectable()
export class LiveSessions {
  constructor(
    private readonly setups: LiveSessionSetups,
    private readonly narrations: LiveNarrations,
    private readonly handles: SessionHandles,
    private readonly eventLog: EventLogRepository
  ) {}

  /** Opens (or resumes) a campaign session and returns its typed handle. */
  open(env: EnvInput, options: LiveSessionSetupOptions): LiveSession {
    const target = resolveLiveSessionTarget(env, { ...options, dataDir: this.setups.dataDir });
    const setup = this.setups.setUp(target, options);
    const narration = this.narrations.create(setup);
    const { eventLog } = this;

    return {
      ...this.handles.create(setup, narration),
      dataFile: setup.dataFile,
      model: setup.agentRuntime.description.model,
      runOpening: narration.runOpening,
      listEvents(limit = 50) {
        return eventLog.listRecent(setup.sessionId, limit).reverse();
      }
    };
  }
}

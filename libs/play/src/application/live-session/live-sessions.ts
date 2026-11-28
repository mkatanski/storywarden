import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  OpenLiveSessionCommand,
  type OpenLiveSessionRequest
} from '../commands/open-live-session.command';
import { SessionHandles } from './session-handle';
import type { LiveSession, LiveSessionOptions } from './live-session.types';

/**
 * What `LiveSessions.open` takes: the campaign and session to play, and what the handle asks for a
 * new character draft's opening. The data directory, the app's paths, the agent runtime and the
 * rules lookups are the application context's.
 */
export type OpenLiveSessionOptions = OpenLiveSessionRequest &
  Pick<LiveSessionOptions, 'generateCharacterSuggestion'>;

/**
 * Opens live sessions in the application context: each one plays in the context's data directory,
 * on its one connection, with its agent runtime and rules lookups.
 */
@Injectable()
export class LiveSessions {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly handles: SessionHandles
  ) {}

  /** Opens (or resumes) a campaign session and returns its typed handle. */
  async open(options: OpenLiveSessionOptions): Promise<LiveSession> {
    const { campaignId, campaignName, playMode, sessionId, sessionTitle } = options;
    const opened = await this.commandBus.execute(
      new OpenLiveSessionCommand({ campaignId, campaignName, playMode, sessionId, sessionTitle })
    );

    return this.handles.create(opened, options.generateCharacterSuggestion);
  }
}

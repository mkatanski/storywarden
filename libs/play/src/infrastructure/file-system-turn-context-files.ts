import { Injectable } from '@nestjs/common';
import type { TurnMetadata } from '@storywarden/shared/domain';
import { TurnContextFiles } from '../application/ports/turn-context-files.port';
import { readTurnContextMetadata, writeTurnContext } from './turn-context-file';

/** The turn context files on disk, as JSON. */
@Injectable()
export class FileSystemTurnContextFiles extends TurnContextFiles {
  override write(file: string, metadata: TurnMetadata | null): Promise<void> {
    return writeTurnContext(file, metadata);
  }

  override read(file: string | undefined): TurnMetadata | undefined {
    return readTurnContextMetadata(file);
  }
}

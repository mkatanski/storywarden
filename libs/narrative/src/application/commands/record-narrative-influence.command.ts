import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type {
  RecordedNarrativeInfluence,
  RecordNarrativeInfluenceInput
} from '../../domain/narrative-influence.types';

/**
 * Record how narrative state of the session's campaign influenced the turn in progress: as an
 * owner-audit explanation of its outcome event, or as a pending influence the turn finalizes.
 */
export class RecordNarrativeInfluenceCommand extends Command<RecordedNarrativeInfluence> {
  constructor(
    readonly session: SessionContext,
    readonly request: RecordNarrativeInfluenceInput
  ) {
    super();
  }
}

import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type {
  BuildNarrativeContextInput,
  NarrativeContextPacket
} from '../../domain/read-models/narrative-context.read-model';

/**
 * The narrative section of the GM context packet for the campaign: the state that touches the
 * scene and the party, and the campaign-wide promoted state, bounded per category.
 */
export class GetNarrativeContextQuery extends Query<NarrativeContextPacket> {
  constructor(
    readonly campaign: CampaignContext,
    readonly input: BuildNarrativeContextInput
  ) {
    super();
  }
}

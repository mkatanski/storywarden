import { Query } from '@nestjs/cqrs';
import type { SystemModulePin } from '@storywarden/shared/domain';
import type { LoadedSystemModule } from '../system-module.types';

/** The installed module a campaign is pinned to, loaded and validated. */
export class GetSystemModuleQuery extends Query<LoadedSystemModule> {
  constructor(readonly pin: SystemModulePin) {
    super();
  }
}

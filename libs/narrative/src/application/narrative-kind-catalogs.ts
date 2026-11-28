import { Injectable } from '@nestjs/common';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { NarrativeKindCatalog } from '../domain/narrative-kind-catalog';
import { NarrativeSystemSource } from './ports/narrative-system-source.port';

/**
 * The kind catalog of each pinned module, built on its first use and kept, as game-systems keeps
 * the module itself: compiling the detail schemas once per pin, not once per call. A build that
 * throws keeps nothing.
 */
@Injectable()
export class NarrativeKindCatalogs {
  private readonly catalogs = new Map<string, NarrativeKindCatalog>();

  constructor(private readonly systems: NarrativeSystemSource) {}

  get(pin: SystemModulePin): NarrativeKindCatalog {
    const key = `${pin.systemModuleId}@${pin.systemModuleVersion}`;
    const cached = this.catalogs.get(key);

    if (cached) {
      return cached;
    }

    const catalog = new NarrativeKindCatalog(this.systems.get(pin).narrative?.definitions);

    this.catalogs.set(key, catalog);
    return catalog;
  }
}

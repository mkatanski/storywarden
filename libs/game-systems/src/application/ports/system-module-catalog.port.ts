import type { SystemModulePin } from '@storywarden/shared/domain';
import type { LoadedSystemModule } from '../system-module.types';

/**
 * The system modules installed under the systems root, each validated and loaded once per process.
 * game-systems' queries read them through this port; `GameSystemRegistry` implements it.
 */
export abstract class SystemModuleCatalog {
  /** The pins of the installed module folders, sorted by id and then version. */
  abstract installed(): SystemModulePin[];
  /** Every installed module a campaign can be pinned to, in the order of `installed`. */
  abstract list(): LoadedSystemModule[];
  /** The module of `pin`, loaded and validated on its first lookup. */
  abstract get(pin: SystemModulePin): LoadedSystemModule;
}

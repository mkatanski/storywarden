import type { SystemModulePin } from '@storywarden/shared/domain';
import type { CreationConfig } from '../../domain/character-creation.types';

/** The prompt-assisted creation steps of each pinned system module. */
export abstract class CharacterCreationConfigs {
  /** The creation config the module of `pin` declares in `creation/character.yaml`. */
  abstract configFor(pin: SystemModulePin): CreationConfig;
}

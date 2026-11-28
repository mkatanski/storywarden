import { Injectable } from '@nestjs/common';
import type { SystemModulePin } from '@storywarden/shared/domain';
import {
  CharacterSchemas,
  type CharacterSheetValidator
} from '../application/ports/character-schemas.port';
import { CharactersSystemSource } from '../application/ports/characters-system-source.port';
import { createCharacterSchemaValidator } from './character-schema-validator';
import { PinnedModuleCache } from './pinned-module-cache';

/** The character schema file of each pinned module, read and compiled on its first use. */
@Injectable()
export class FileSystemCharacterSchemas extends CharacterSchemas {
  private readonly validators = new PinnedModuleCache<CharacterSheetValidator>();

  constructor(private readonly systems: CharactersSystemSource) {
    super();
  }

  override validatorFor(pin: SystemModulePin): CharacterSheetValidator {
    return this.validators.get(pin, () =>
      createCharacterSchemaValidator(this.systems.get(pin).character.schemaPath)
    );
  }
}

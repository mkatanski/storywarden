import fs from 'node:fs';
import type { ErrorObject } from 'ajv';
import YAML from 'yaml';
import {
  compileJsonSchema,
  formatJsonSchemaErrors,
  type JsonSchemaValidator
} from '@storywarden/shared/util';
import type { CharacterSheetValidator } from '../application/ports/character-schemas.port';

function pointerRelation(left: string, right: string) {
  if (!left || !right) {
    return left === right;
  }

  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

function isPendingError(error: ErrorObject, pendingTargets: string[]) {
  const errorPaths =
    error.keyword === 'required'
      ? [
          `${error.instancePath || ''}/${
            (error.params as { missingProperty: string }).missingProperty
          }`.replace(/\/+/g, '/')
        ]
      : [error.instancePath || ''];

  return errorPaths.some((errorPath) =>
    pendingTargets.some((pendingTarget) => pointerRelation(errorPath, pendingTarget))
  );
}

/** Checks module sheets against a system module's character schema. */
export class CharacterSchemaValidator implements CharacterSheetValidator {
  private readonly validateSheet: JsonSchemaValidator;

  /** `schema` is the parsed schema document; it is compiled here. */
  constructor(schema: unknown) {
    this.validateSheet = compileJsonSchema(schema);
  }

  validate(sheet: unknown): Record<string, unknown> {
    if (this.validateSheet(sheet)) {
      return sheet as Record<string, unknown>;
    }

    throw new Error(
      `Character sheet validation failed: ${formatJsonSchemaErrors(this.validateSheet.errors)}`
    );
  }

  /**
   * Checks a creation draft's sheet. Errors at, inside or above a pending step's target are
   * ignored, because a later step fills that part of the sheet.
   */
  validateDraft(sheet: unknown, pendingTargets: string[]): Record<string, unknown> {
    if (!this.validateSheet(sheet)) {
      const errors = (this.validateSheet.errors ?? []).filter(
        (error) => !isPendingError(error, pendingTargets)
      );

      if (errors.length > 0) {
        throw new Error(`Character sheet validation failed: ${formatJsonSchemaErrors(errors)}`);
      }
    }

    return sheet as Record<string, unknown>;
  }
}

/** Reads the character schema at `schemaPath` and builds its validator. */
export function createCharacterSchemaValidator(schemaPath: string): CharacterSchemaValidator {
  return new CharacterSchemaValidator(YAML.parse(fs.readFileSync(schemaPath, 'utf8')));
}

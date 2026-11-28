import type { SystemModulePin } from '@storywarden/shared/domain';

/** Checks module sheets against a system module's character schema. */
export interface CharacterSheetValidator {
  /** The sheet, when it matches the schema; throws with the schema errors otherwise. */
  validate(sheet: unknown): Record<string, unknown>;
  /**
   * The sheet of a creation draft. Errors at, inside or above a pending step's target are
   * ignored, because a later step fills that part of the sheet.
   */
  validateDraft(sheet: unknown, pendingTargets: string[]): Record<string, unknown>;
}

/** The character schema of each pinned system module, as a validator. */
export abstract class CharacterSchemas {
  /** The validator of the character schema the module of `pin` declares. */
  abstract validatorFor(pin: SystemModulePin): CharacterSheetValidator;
}

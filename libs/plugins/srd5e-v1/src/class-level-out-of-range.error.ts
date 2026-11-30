/**
 * A sheet's level is outside its class's table, so nothing the class gives at that level is known:
 * the sheet's level is wrong, or its tracks add up past the levels the module supports.
 */
export class ClassLevelOutOfRangeError extends Error {
  override readonly name = 'ClassLevelOutOfRangeError';

  constructor(
    readonly classId: string,
    readonly level: number,
    tableLevels: readonly number[]
  ) {
    super(
      `The sheet's level ${String(level)} is beyond the table of class "${classId}" (levels ${tableLevels.join(', ')})`
    );
  }
}

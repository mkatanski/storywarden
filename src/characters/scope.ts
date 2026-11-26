/** The campaign and pinned system module a character must belong to. */
export type ScopeCoordinates = {
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

/**
 * The one character scope rule: a character is in scope when it exists and its campaign and
 * pinned module coordinates all match.
 */
export function isCharacterInScope<T extends ScopeCoordinates>(
  character: T | null | undefined,
  scope: ScopeCoordinates
): character is T {
  return (
    !!character &&
    character.campaignId === scope.campaignId &&
    character.systemModuleId === scope.systemModuleId &&
    character.systemModuleVersion === scope.systemModuleVersion
  );
}

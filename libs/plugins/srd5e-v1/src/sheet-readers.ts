import type { DerivedRuntimeCollectionsView } from '@storywarden/characters';

function readRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function readString(input: unknown) {
  return typeof input === 'string' ? input : '';
}

export function classNameFromSheet(moduleSheet: Record<string, unknown>) {
  return readString(readRecord(moduleSheet.identity).className);
}

export function speciesFromSheet(moduleSheet: Record<string, unknown>) {
  return readString(readRecord(moduleSheet.identity).species);
}

export function backgroundFromSheet(moduleSheet: Record<string, unknown>) {
  return readString(readRecord(moduleSheet.identity).background);
}

function mechanicsFromSheet(moduleSheet: Record<string, unknown>) {
  return readRecord(moduleSheet.mechanics);
}

export function abilitiesFromSheet(moduleSheet: Record<string, unknown>) {
  return readRecord(mechanicsFromSheet(moduleSheet).abilities);
}

/**
 * The skills the sheet records proficiency in, from every source it lists them under
 * (`/mechanics/skillProficiencies/class`, `/background`, ...).
 */
export function skillProficienciesFromSheet(moduleSheet: Record<string, unknown>) {
  const bySource = readRecord(mechanicsFromSheet(moduleSheet).skillProficiencies);

  return new Set(
    Object.values(bySource).flatMap((skills) =>
      Array.isArray(skills)
        ? skills.filter((skill): skill is string => typeof skill === 'string')
        : []
    )
  );
}

function equippedFromSheet(moduleSheet: Record<string, unknown>) {
  return readRecord(mechanicsFromSheet(moduleSheet).equipped);
}

function equippedFromRuntimeCollections(runtimeCollections?: DerivedRuntimeCollectionsView) {
  const equippedItems =
    runtimeCollections?.ownedItems.filter((item) => item.location === 'equipped') ?? [];

  if (equippedItems.length === 0) {
    return null;
  }

  const armor = equippedItems.find((item) => item.assignmentKey === 'armor')?.itemRef.id;
  const shield = equippedItems.find((item) => item.assignmentKey === 'shield')?.itemRef.id;
  const weapons = equippedItems
    .filter((item) => item.assignmentKey === 'weapon')
    .map((item) => item.itemRef.id);

  return {
    armor: armor ?? '',
    shield: shield ?? '',
    weapons
  };
}

/**
 * The ids of the equipped armor and shield (`''` for none) and of each equipped weapon, once
 * each: from the character's owned items when any is equipped, else from the sheet.
 */
export function equippedState(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const equipped =
    equippedFromRuntimeCollections(input.runtimeCollections) ??
    equippedFromSheet(input.moduleSheet);
  const weapons = Array.isArray(equipped.weapons)
    ? equipped.weapons.filter((weapon): weapon is string => typeof weapon === 'string')
    : [];

  return {
    armorId: readString(equipped.armor),
    shieldId: readString(equipped.shield),
    weaponIds: [...new Set(weapons)]
  };
}

export function preparedSpellIds(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const preparedFromRuntime =
    input.runtimeCollections?.preparedPowerRefs
      .filter((ref) => ref.kind === 'spell')
      .map((ref) => ref.id) ?? [];

  if (preparedFromRuntime.length > 0) {
    return preparedFromRuntime;
  }

  const preparedFromSheet = mechanicsFromSheet(input.moduleSheet).preparedSpells;

  return Array.isArray(preparedFromSheet)
    ? preparedFromSheet.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

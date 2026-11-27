import type { DerivedRuntimeCollectionsView } from '#domains/actors/advancement/types.js';
import { abilitiesFromSheet, equippedState, readString } from './sheet-readers.js';

export function sumTrackRanks(tracks: Array<{ rank?: number }>) {
  return tracks.reduce((sum, track) => sum + (track.rank ?? 0), 0);
}

export function abilityModifier(score: unknown) {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return 0;
  }

  return Math.floor((score - 10) / 2);
}

export function hitPointsMax(input: {
  className: string;
  level: number;
  constitutionModifier: number;
  speciesId: string;
}) {
  const level = Math.max(0, Math.min(3, input.level));

  if (level === 0) {
    return 0;
  }

  if (input.className === 'Fighter') {
    return (
      10 +
      input.constitutionModifier +
      (level - 1) * (6 + input.constitutionModifier) +
      (input.speciesId === 'dwarf' ? level : 0)
    );
  }

  if (input.className === 'Cleric') {
    return (
      8 +
      input.constitutionModifier +
      (level - 1) * (5 + input.constitutionModifier) +
      (input.speciesId === 'dwarf' ? level : 0)
    );
  }

  return 0;
}

export function armorClass(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const abilities = abilitiesFromSheet(input.moduleSheet);
  const equipped = equippedState(input);
  const armorId = readString(equipped.armor);
  const shieldBonus = readString(equipped.shield) === 'shield' ? 2 : 0;
  const dexterityModifier = abilityModifier(abilities.dexterity);

  if (armorId === 'chain_mail') {
    return 16 + shieldBonus;
  }

  if (armorId === 'chain_shirt') {
    return 13 + Math.min(2, dexterityModifier) + shieldBonus;
  }

  return 10 + dexterityModifier + shieldBonus;
}

function firstWeaponId(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const weapons = equippedState(input).weapons;

  if (Array.isArray(weapons) && typeof weapons[0] === 'string') {
    return weapons[0];
  }

  return '';
}

export function weaponHitBonus(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  proficiencyBonus: number;
}) {
  const abilities = abilitiesFromSheet(input.moduleSheet);
  const weaponId = firstWeaponId(input);

  if (weaponId === 'greatsword' || weaponId === 'mace') {
    return abilityModifier(abilities.strength) + input.proficiencyBonus;
  }

  return 0;
}

export function spellcasting(input: {
  className: string;
  moduleSheet: Record<string, unknown>;
  proficiencyBonus: number;
}) {
  if (input.className !== 'Cleric') {
    return {
      spellAttackModifier: 0,
      spellSaveDc: 0
    };
  }

  const wisdomModifier = abilityModifier(abilitiesFromSheet(input.moduleSheet).wisdom);

  return {
    spellAttackModifier: wisdomModifier + input.proficiencyBonus,
    spellSaveDc: 8 + wisdomModifier + input.proficiencyBonus
  };
}

export function featureResources(input: { className: string; level: number }) {
  return {
    secondWindMax: input.className === 'Fighter' && input.level >= 1 && input.level <= 3 ? 2 : 0,
    actionSurgeMax: input.className === 'Fighter' && input.level >= 2 && input.level <= 3 ? 1 : 0,
    channelDivinityMax: input.className === 'Cleric' && input.level >= 2 && input.level <= 3 ? 2 : 0
  };
}

export function spellSlots(input: { className: string; level: number }) {
  if (input.className !== 'Cleric') {
    return {
      1: 0,
      2: 0
    };
  }

  if (input.level === 1) {
    return {
      1: 2,
      2: 0
    };
  }

  if (input.level === 2) {
    return {
      1: 3,
      2: 0
    };
  }

  if (input.level === 3) {
    return {
      1: 4,
      2: 2
    };
  }

  return {
    1: 0,
    2: 0
  };
}

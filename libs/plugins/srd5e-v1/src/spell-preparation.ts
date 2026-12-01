import { getPointer } from '@storywarden/shared/util';
import type { PackScopedRef } from '@storywarden/shared/domain';
import {
  advancementStateSchema,
  type AdvancementDerivedStateCompileInput,
  type OwnedCollectionRulesInput
} from '@storywarden/characters';
import { classLevelOf, sumTrackRanks } from './derived-values';
import type { Srd5eLookup } from './lookup';
import { classNameFromSheet, preparedSpellIds } from './sheet-readers';

/**
 * What a character's class lets it prepare at its level, read once from its sheet and the
 * module's compendium: the spells of the class's list and the level of each, the highest spell
 * level it has slots for, how many spells of level 1 and higher it prepares (none when its table
 * has no such column), and the spells its class and subclass features always have prepared.
 */
type SpellPreparation = {
  className: string;
  level: number;
  spellLevels: ReadonlyMap<string, number>;
  classSpellIds: ReadonlySet<string>;
  highestSlotLevel: number;
  limit: number | undefined;
  alwaysPrepared: readonly string[];
};

function highestSlotLevel(spellSlots: readonly number[]): number {
  return spellSlots.reduce((highest, slots, index) => (slots > 0 ? index + 1 : highest), 0);
}

/**
 * The spells the features of the character's class and subclasses always have prepared, among the
 * features they give at `level` or below (the Life Domain's spells, from Cleric level 3).
 */
function alwaysPreparedSpellIds(
  lookup: Srd5eLookup,
  features: readonly PackScopedRef[],
  level: number
): string[] {
  return features
    .filter((ref) => ref.kind === 'feature')
    .map((ref) => lookup.feature(ref.id))
    .filter((feature) => feature.level <= level)
    .flatMap((feature) => feature.alwaysPreparedSpellIds);
}

/**
 * The character's preparation, from the class its sheet names; `null` for a sheet that names no
 * class, which no class rule applies to.
 */
export function spellPreparationOf(
  input: OwnedCollectionRulesInput<Srd5eLookup>
): SpellPreparation | null {
  const { lookup, moduleSheet } = input;
  const className = classNameFromSheet(moduleSheet);

  if (!className) {
    return null;
  }

  const characterClass = lookup.characterClass(className);
  const { tracks } = advancementStateSchema.parse(
    getPointer(moduleSheet, input.config.canonicalAdvancementPath)
  );
  const level = sumTrackRanks(tracks);
  const classLevel = classLevelOf(characterClass, level);
  const subclassFeatures = tracks
    .flatMap((track) => track.selections)
    .filter((selection) => selection.kind === 'subclass')
    .flatMap((selection) => lookup.subclass(selection.id).grantedFeatures);
  const alwaysPrepared = [
    ...new Set(
      alwaysPreparedSpellIds(
        lookup,
        [...characterClass.grantedFeatures, ...subclassFeatures],
        level
      )
    )
  ];
  const classSpellIds = characterClass.offeredSpells
    .filter((ref) => ref.kind === 'spell')
    .map((ref) => ref.id);

  return {
    className,
    level,
    spellLevels: new Map(
      [...new Set([...classSpellIds, ...alwaysPrepared])].map((id) => [id, lookup.spell(id).level])
    ),
    classSpellIds: new Set(classSpellIds),
    highestSlotLevel: highestSlotLevel(classLevel?.spellSlots ?? []),
    limit: classLevel?.preparedSpells,
    alwaysPrepared
  };
}

/**
 * The spells the derived cache lists as prepared: the ones the character prepared
 * (`preparedSpellIds`), then the ones its class and subclass features always have prepared at its
 * level that those lack, each once. A spell a feature always has prepared stays prepared when it
 * was unprepared, or never prepared, as when the character reached the feature's level.
 */
export function preparedSpellsOf(
  input: AdvancementDerivedStateCompileInput<Srd5eLookup>
): string[] {
  const alwaysPrepared = spellPreparationOf(input)?.alwaysPrepared ?? [];

  return [...new Set([...preparedSpellIds(input), ...alwaysPrepared])];
}

/** Whether `ref` counts against the limit: a spell of the class's list of level 1 or higher. */
function counts(preparation: SpellPreparation, ref: PackScopedRef): boolean {
  return (
    ref.kind === 'spell' &&
    preparation.classSpellIds.has(ref.id) &&
    (preparation.spellLevels.get(ref.id) ?? 0) > 0 &&
    !preparation.alwaysPrepared.includes(ref.id)
  );
}

function described(preparation: SpellPreparation) {
  return `a level ${String(preparation.level)} ${preparation.className}`;
}

function preparedCount(count: number) {
  return `${String(count)} ${count === 1 ? 'is' : 'are'} prepared`;
}

function slotLevels(preparation: SpellPreparation) {
  return preparation.highestSlotLevel === 0
    ? 'no spell slots'
    : `spell slots up to level ${String(preparation.highestSlotLevel)}`;
}

/**
 * Why the class's rules refuse to prepare `powerRef` next to `others`, or `null`: a character
 * prepares only spells of its class's list, or the spells a feature always has prepared; a spell
 * of level 1 or higher only of a level it has spell slots for; and, where its class table counts
 * them, no more spells of level 1 or higher than the count. Cantrips and the always-prepared
 * spells do not count (SRD 5.2.1, the Cleric's Spellcasting feature).
 */
export function refusePreparation(
  preparation: SpellPreparation,
  powerRef: PackScopedRef,
  others: readonly PackScopedRef[]
): string | null {
  const { id } = powerRef;
  const spellLevel = preparation.spellLevels.get(id);
  const alwaysPrepared = preparation.alwaysPrepared.includes(id);

  if (preparation.classSpellIds.size === 0) {
    return `a ${preparation.className} prepares no spells`;
  }

  if (powerRef.kind !== 'spell' || spellLevel === undefined) {
    return `${described(preparation)} prepares only spells of the ${preparation.className} spell list, and ${powerRef.kind}:${id} is not one`;
  }

  if (!alwaysPrepared && spellLevel > preparation.highestSlotLevel) {
    return `${id} is a level ${String(spellLevel)} spell, and ${described(preparation)} has ${slotLevels(preparation)}`;
  }

  if (!counts(preparation, powerRef) || preparation.limit === undefined) {
    return null;
  }

  const counted = others.filter((other) => counts(preparation, other));

  return counted.length < preparation.limit
    ? null
    : `${described(preparation)} prepares ${String(preparation.limit)} spells of level 1 or higher, and ${preparedCount(counted.length)} (${counted.map((ref) => ref.id).join(', ')}); unprepare one first`;
}

/**
 * The class's preparation rules for the character, in words, with what `prepared` counts now, and
 * the spells its features always have prepared, which stay prepared whatever `prepared` holds.
 */
export function describePreparation(
  preparation: SpellPreparation,
  prepared: readonly PackScopedRef[]
): string[] {
  const { className, limit, alwaysPrepared } = preparation;

  if (preparation.classSpellIds.size === 0) {
    return [`A ${className} prepares no spells.`];
  }

  const counted = prepared.filter((ref) => counts(preparation, ref)).map((ref) => ref.id);
  const exempt = alwaysPrepared.length > 0 ? ', and the spells it always has prepared,' : '';

  return [
    `A level ${String(preparation.level)} ${className} prepares spells of the ${className} spell list: cantrips, and spells of a level it has spell slots for (it has ${slotLevels(preparation)}).`,
    ...(limit === undefined
      ? []
      : [
          `It prepares ${String(limit)} spells of level 1 or higher, and ${preparedCount(counted.length)}${counted.length > 0 ? ` (${counted.join(', ')})` : ''}. Cantrips${exempt} do not count.`
        ]),
    ...(alwaysPrepared.length === 0
      ? []
      : [
          `The spells it always has prepared (${alwaysPrepared.join(', ')}) stay prepared whether or not they are listed as prepared: they need no preparing, and unpreparing one leaves it prepared.`
        ])
  ];
}

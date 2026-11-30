import type { OwnedCollectionRules, OwnedCollectionRulesInput } from '@storywarden/characters';
import { refuseSecondArmorOrShield } from './equipment-rules';
import type { Srd5eLookup } from './lookup';
import { describePreparation, refusePreparation, spellPreparationOf } from './spell-preparation';

/**
 * The SRD 5.2.1 rules for one character's owned items and prepared powers, read from its sheet
 * and the module's compendium: one suit of armor and one shield equipped at a time, and the
 * spells its class lets it prepare at its level (`spell-preparation.ts`). A sheet that names no
 * class gets the item rule alone. A sheet or compendium the rules cannot read fails here, as the
 * provider's compile would.
 */
export function srd5eOwnedCollectionRules(
  input: OwnedCollectionRulesInput<Srd5eLookup>
): OwnedCollectionRules {
  const preparation = spellPreparationOf(input);

  return {
    refuseItemPlacement: (item, others) => refuseSecondArmorOrShield(input.lookup, item, others),
    refusePreparation: (powerRef, others) =>
      preparation ? refusePreparation(preparation, powerRef, others) : null,
    describePreparation: (prepared) =>
      preparation ? describePreparation(preparation, prepared) : []
  };
}

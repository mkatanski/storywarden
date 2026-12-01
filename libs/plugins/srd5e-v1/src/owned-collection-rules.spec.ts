import { describe, it } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import type { PackScopedRef } from '@storywarden/shared/domain';
import {
  withLookupCheck,
  type OwnedCollectionRules,
  type OwnedItemPlacement
} from '@storywarden/characters';
import { createSrd5eV1Lookup } from './lookup';
import { srd5eOwnedCollectionRules } from './owned-collection-rules';
import { srd5eV1Provider } from './provider';
import { testCompendium } from './testing/compendium';

const lookup = createSrd5eV1Lookup(testCompendium);

/**
 * The rules for a sheet of `className` at `level`; a Cleric takes the Life Domain at level 3,
 * unless `subclass` is `null`.
 */
function rulesFor(
  className: string | undefined,
  level = 3,
  subclass: string | null = className === 'Cleric' && level >= 3 ? 'life_domain' : null
): OwnedCollectionRules {
  return srd5eOwnedCollectionRules({
    moduleSheet: {
      identity: className ? { className } : {},
      mechanics: {
        advancement: {
          tracks: [
            {
              trackId: 'class_progression',
              rank: level,
              selections: subclass ? [{ kind: 'subclass', id: subclass }] : [],
              breakpointIds: []
            }
          ]
        }
      }
    },
    config: { canonicalAdvancementPath: '/mechanics/advancement' },
    lookup
  });
}

const spells = (...ids: string[]): PackScopedRef[] => ids.map((id) => ({ kind: 'spell', id }));
const spell = (id: string): PackScopedRef => ({ kind: 'spell', id });

function equipped(id: string, assignmentKey?: string): OwnedItemPlacement {
  return {
    itemRef: { kind: 'item', id },
    location: 'equipped',
    ...(assignmentKey ? { assignmentKey } : {})
  };
}

describe('srd5e_v1 owned-collection rules', () => {
  it('lets a character wear one suit of armor and wield one shield at a time, under any key', () => {
    const rules = rulesFor('Fighter');

    expect(
      rules.refuseItemPlacement(equipped('chain_shirt', 'armor'), [equipped('chain_mail', 'armor')])
    ).toBe(
      'a character wears one suit of armor at a time, and chain_mail is equipped; move it to carried first'
    );
    // The second suit is refused whatever key either is equipped under.
    expect(
      rules.refuseItemPlacement(equipped('leather_armor'), [equipped('chain_mail', 'weapon')])
    ).toBe(
      'a character wears one suit of armor at a time, and chain_mail is equipped; move it to carried first'
    );
    expect(rules.refuseItemPlacement(equipped('shield', 'shield'), [equipped('shield')])).toBe(
      'a character wields one shield at a time, and shield is equipped; move it to carried first'
    );
    // One of each, with weapons, is allowed.
    expect(
      rules.refuseItemPlacement(equipped('shield', 'shield'), [
        equipped('chain_mail', 'armor'),
        equipped('mace', 'weapon'),
        equipped('rapier', 'weapon')
      ])
    ).toBeNull();
    expect(
      rules.refuseItemPlacement(equipped('longbow', 'weapon'), [equipped('greatsword', 'weapon')])
    ).toBeNull();
  });

  it('does not count armor or a shield that is assigned, an item the compendium lacks, or another kind', () => {
    const rules = rulesFor(undefined);
    const assignedMail: OwnedItemPlacement = {
      itemRef: { kind: 'item', id: 'chain_mail' },
      location: 'assigned',
      assignmentKey: 'pack'
    };

    expect(rules.refuseItemPlacement(equipped('chain_shirt', 'armor'), [assignedMail])).toBeNull();
    expect(rules.refuseItemPlacement(assignedMail, [equipped('chain_shirt', 'armor')])).toBeNull();
    expect(
      rules.refuseItemPlacement(equipped('mithral_coat', 'armor'), [
        equipped('chain_mail', 'armor')
      ])
    ).toBeNull();
    expect(
      rules.refuseItemPlacement(
        { itemRef: { kind: 'relic', id: 'chain_mail' }, location: 'equipped' },
        [equipped('chain_mail', 'armor')]
      )
    ).toBeNull();
  });

  it("lets a Cleric prepare only its class's spells, and a Fighter none", () => {
    const cleric = rulesFor('Cleric', 1);

    expect(cleric.refusePreparation(spell('bless'), [])).toBeNull();
    expect(cleric.refusePreparation(spell('guidance'), [])).toBeNull();
    expect(cleric.refusePreparation(spell('magic_missile'), [])).toBe(
      'a level 1 Cleric prepares only spells of the Cleric spell list, and spell:magic_missile is not one'
    );
    expect(cleric.refusePreparation({ kind: 'feature', id: 'bless' }, [])).toBe(
      'a level 1 Cleric prepares only spells of the Cleric spell list, and feature:bless is not one'
    );
    expect(rulesFor('Fighter').refusePreparation(spell('bless'), [])).toBe(
      'a Fighter prepares no spells'
    );
  });

  it('lets a Cleric prepare a spell only of a level it has spell slots for', () => {
    // Level 1 and 2 Clerics have level 1 slots only; a level 3 Cleric has level 2 slots too.
    expect(rulesFor('Cleric', 2).refusePreparation(spell('aid'), [])).toBe(
      'aid is a level 2 spell, and a level 2 Cleric has spell slots up to level 1'
    );
    expect(rulesFor('Cleric', 3).refusePreparation(spell('aid'), [])).toBeNull();
    expect(rulesFor('Cleric', 1).refusePreparation(spell('light'), [])).toBeNull();
  });

  it('limits the spells of level 1 or higher a Cleric prepares to 4, 5 and 6 at levels 1, 2 and 3', () => {
    const four = spells('bane', 'bless', 'command', 'cure_wounds');
    const five = [...four, spell('guiding_bolt')];
    const six = [...five, spell('healing_word')];

    expect(rulesFor('Cleric', 1).refusePreparation(spell('guiding_bolt'), four)).toBe(
      'a level 1 Cleric prepares 4 spells of level 1 or higher, and 4 are prepared (bane, bless, command, cure_wounds); unprepare one first'
    );
    // A spell prepared already is judged next to the others.
    expect(rulesFor('Cleric', 1).refusePreparation(spell('bane'), four.slice(1))).toBeNull();
    expect(rulesFor('Cleric', 2).refusePreparation(spell('guiding_bolt'), four)).toBeNull();
    expect(rulesFor('Cleric', 2).refusePreparation(spell('healing_word'), five)).toBe(
      'a level 2 Cleric prepares 5 spells of level 1 or higher, and 5 are prepared (bane, bless, command, cure_wounds, guiding_bolt); unprepare one first'
    );
    expect(rulesFor('Cleric', 3, null).refusePreparation(spell('healing_word'), five)).toBeNull();
    expect(rulesFor('Cleric', 3, null).refusePreparation(spell('shield_of_faith'), six)).toMatch(
      /^a level 3 Cleric prepares 6 spells of level 1 or higher, and 6 are prepared/
    );
  });

  it('counts neither cantrips nor the Life Domain spells a level 3 Cleric always has prepared', () => {
    const rules = rulesFor('Cleric', 3);
    // Bless and Cure Wounds are Life Domain spells, so four of these six count.
    const six = spells('bane', 'bless', 'command', 'cure_wounds', 'guiding_bolt', 'healing_word');
    const withCantripsAndDomain = [...six, ...spells('guidance', 'light', 'aid')];

    expect(rules.refusePreparation(spell('shield_of_faith'), withCantripsAndDomain)).toBeNull();
    expect(
      rules.refusePreparation(spell('lesser_restoration'), [
        ...withCantripsAndDomain,
        spell('shield_of_faith')
      ])
    ).toBeNull();
    // Below level 3 the Life Domain spells count like any other.
    expect(
      rulesFor('Cleric', 2).refusePreparation(
        spell('shield_of_faith'),
        spells('bane', 'bless', 'command', 'cure_wounds', 'guiding_bolt')
      )
    ).toMatch(/^a level 2 Cleric prepares 5 spells/);
  });

  it('states the rules for the GM, with what counts now', () => {
    expect(
      rulesFor('Cleric', 3).describePreparation(spells('aid', 'bless', 'guidance', 'command'))
    ).toEqual([
      'A level 3 Cleric prepares spells of the Cleric spell list: cantrips, and spells of a level it has spell slots for (it has spell slots up to level 2).',
      'It prepares 6 spells of level 1 or higher, and 1 is prepared (command). Cantrips, and the spells it always has prepared, do not count.',
      'The spells it always has prepared (aid, bless, cure_wounds, lesser_restoration) stay prepared whether or not they are listed as prepared: they need no preparing, and unpreparing one leaves it prepared.'
    ]);
    // Below level 3 the Life Domain spells are not always prepared.
    expect(rulesFor('Cleric', 2, 'life_domain').describePreparation([])).toEqual([
      'A level 2 Cleric prepares spells of the Cleric spell list: cantrips, and spells of a level it has spell slots for (it has spell slots up to level 1).',
      'It prepares 5 spells of level 1 or higher, and 0 are prepared. Cantrips do not count.'
    ]);
    expect(rulesFor('Cleric', 1).describePreparation([])).toEqual([
      'A level 1 Cleric prepares spells of the Cleric spell list: cantrips, and spells of a level it has spell slots for (it has spell slots up to level 1).',
      'It prepares 4 spells of level 1 or higher, and 0 are prepared. Cantrips do not count.'
    ]);
    expect(rulesFor('Fighter').describePreparation([])).toEqual(['A Fighter prepares no spells.']);
    expect(rulesFor(undefined).describePreparation(spells('bless'))).toEqual([]);
  });

  it('applies no class rule to a sheet that names no class', () => {
    expect(rulesFor(undefined).refusePreparation(spell('anything'), spells('bless'))).toBeNull();
  });

  it('refuses a sheet whose class the compendium lacks, and checks the lookup once registered', () => {
    expect(() => rulesFor('Wizard')).toThrow(`The module's compendium has no class "Wizard"`);

    const registered = withLookupCheck(srd5eV1Provider);
    const rulesOf = defined(registered.ownedCollectionRules, 'registered rules');
    const input = {
      moduleSheet: { identity: { className: 'Cleric' } },
      config: { canonicalAdvancementPath: '/mechanics/advancement' }
    };
    const withoutSpells = Object.fromEntries(
      Object.entries(lookup).filter(([name]) => name !== 'spell')
    );

    expect(() => rulesOf({ ...input, lookup: withoutSpells })).toThrow(
      /Invalid lookup for advancement-derived-state provider srd5e_v1:[\s\S]*spell must be a function/
    );
    expect(
      rulesOf({
        moduleSheet: {
          identity: { className: 'Cleric' },
          mechanics: {
            advancement: {
              tracks: [{ trackId: 'class_progression', rank: 1, selections: [], breakpointIds: [] }]
            }
          }
        },
        config: input.config,
        lookup
      }).refusePreparation(spell('aid'), [])
    ).toBe('aid is a level 2 spell, and a level 1 Cleric has spell slots up to level 1');
  });
});

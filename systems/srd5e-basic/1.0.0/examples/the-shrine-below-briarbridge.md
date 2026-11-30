# The Shrine Below Briarbridge

This file is authoring/proof material for the focused `srd5e-basic` slice. It is not runtime campaign data, not a campaign seed, not an adventure schema, and not a scene artifact shape. The runnable harness examples in this directory are the YAML files only.

## Scene 1: Road Trail Approach

The party follows the old Briarbridge road after travelers report goblin movement near a washed-out shrine trail. Use this scene to prove the module can frame wilderness approach play, reference shipped goblin records, and move naturally into a deterministic encounter without storing any runtime scene object.

Proof focus:

- Rowan Ironvale can make a weapon attack with his greatsword against a Goblin Warrior using the `weapon_attack` profile.
- The first combat start can include Rowan, Elian, a Goblin Minion, and a Goblin Warrior.
- The active encounter starts at round 1 with the expected action slots opened for the active combatant.

## Scene 2: Abandoned Shrine Threshold

The upper shrine is quiet except for broken votive stones and signs of recent scavenging. This beat exists to validate the live-play path around resource and recovery operations, not to define a reusable room schema.

Proof focus:

- Elian Voss makes a Guiding Bolt spell attack through the `spell_attack` profile, proving the spell attack modifier and armor class target behavior.
- The current one-operation authoring harness cannot combine that spell attack with a `spell_slot_1` spend in the same YAML example.
- Rowan can receive the current short-rest recovery operation through `short_rest`.
- The recovery example is limited to the current one-operation authoring harness.
- Elian Voss reads the votive inscriptions with a Religion check through the `skill_check` profile, proving that the Acolyte's skill proficiency adds the proficiency bonus.
- Rowan holds up a sagging beam with a Strength saving throw through the `saving_throw` profile, proving that a Fighter's class saving throw adds the proficiency bonus.

## Scene 3: Lower Shrine Chamber

Below the cracked altar, cold air and old bones mark the final chamber. A Skeleton and Zombie rise when the holy symbol is disturbed.

Proof focus:

- Elian Voss can start an undead encounter against Skeleton and Zombie proxies.
- Turn Undead applies the supported `frightened` tracking-only effect to a Skeleton with reason code `turn_undead_tracking_only`.
- Conditions in this slice are tracking-only runtime effects; this proof does not claim full Turn Undead automation or a combined Channel Divinity spend plus effect transaction.

## Encounter Sequence

1. Road ambush: run `goblin_encounter.yaml` to prove combat cadence for Rowan, Elian, Goblin Minion, and Goblin Warrior.
2. Fighter attack: run `fighter_attack.yaml` to prove the `weapon_attack` profile against Goblin Warrior armor class.
3. Threshold spell use: run `cleric_guiding_bolt.yaml` to prove a Guiding Bolt spell attack. Spell slot spending is deferred by the one-operation harness unless represented by a separate resource example.
4. Short pause: run `short_rest_recovery.yaml` to prove the short-rest recovery operation supported by the current harness.
5. Inscriptions: run `cleric_religion_check.yaml` to prove a `skill_check` with the `religion` argument and Elian's proficiency.
6. Sagging beam: run `fighter_strength_save.yaml` to prove a `saving_throw` with the `strength` argument and Rowan's class proficiency.
7. Lower chamber: run `undead_encounter.yaml` to prove combat cadence for Elian, Skeleton, and Zombie.
8. Turn Undead proof: run `channel_divinity_turn_undead.yaml` to prove tracking-only `frightened` effect application to a Skeleton. Channel Divinity spend plus effect in one transaction is not represented by the current authoring harness.

## Validation Checklist

- `loadModuleExampleEntries()` finds only the eight runnable YAML examples.
- Every YAML example parses as valid authoring-only example data.
- `runModuleExamples()` returns `ok: true` for each runnable example.
- `cleric_guiding_bolt.yaml` proves spell attack behavior, not spell-slot spending.
- `channel_divinity_turn_undead.yaml` proves tracking-only effect application to undead, not combined Channel Divinity spend plus effect.
- `npm run module:check -- srd5e-basic@1.0.0` validates the examples as module authoring material.
- This Markdown remains proof/checklist material and is not loaded by the runnable example harness.
- No runtime campaign, adventure, or scene artifact shape is introduced by this outline.

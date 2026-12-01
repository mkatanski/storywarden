/**
 * The event kind of a resolved check, save, attack or contest: its total, its outcome and each of
 * its rolls, with the seed the roll drew and its `rollAlgorithm`, which together reproduce its
 * dice; a roll without `rollAlgorithm` was rolled by version 1. Checks appends it; the name is
 * stored data and never changes.
 */
export const RESOLUTION_RESOLVED = 'resolution_resolved';

/**
 * The event kind of a free roll (`roll_dice`): its notation, dice and total, with its seed and
 * `rollAlgorithm`, which together reproduce the dice; a roll without `rollAlgorithm` was rolled by
 * version 1.
 */
export const DICE_ROLLED = 'dice_rolled';

/**
 * The event kinds that record a roll. The owner audit lists every one of them, whatever its
 * visibility, so the owner sees each roll with its seed, its result and its turn, and a check the
 * GM rolled again until it passed shows. Their visibility still says what the players may see.
 */
export const ROLL_EVENT_KINDS: readonly string[] = [RESOLUTION_RESOLVED, DICE_ROLLED];

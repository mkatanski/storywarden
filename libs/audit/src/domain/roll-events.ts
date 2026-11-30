/**
 * The event kind of a resolved check, save, attack or contest: each of its rolls with the seed it
 * drew, its total and its outcome. Checks appends it; the name is stored data and never changes.
 */
export const RESOLUTION_RESOLVED = 'resolution_resolved';

/** The event kind of a free roll (`roll_dice`): its notation, seed, dice and total. */
export const DICE_ROLLED = 'dice_rolled';

/**
 * The event kinds that record a roll. The owner audit lists every one of them, whatever its
 * visibility, so the owner sees each roll with its seed, its result and its turn, and a check the
 * GM rolled again until it passed shows. Their visibility still says what the players may see.
 */
export const ROLL_EVENT_KINDS: readonly string[] = [RESOLUTION_RESOLVED, DICE_ROLLED];

/**
 * Who asks for a change of a character's sheet file: the player, whose request the session's event
 * log announces, or the GM through a tool, whose request it does not.
 */
export type SheetRequester = 'player' | 'gm';

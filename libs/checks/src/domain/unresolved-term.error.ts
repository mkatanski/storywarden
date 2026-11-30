/** Where a term of a profile read its number: the side, the sheet, the filled path and the arguments. */
export type UnresolvedTermReading = {
  scope: 'actor' | 'opponent';
  source: 'module_sheet' | 'derived_cache';
  /** The term's path with the request's arguments filled in. */
  path: string;
  /** The request's profile arguments, which filled the path; none for a profile without parameters. */
  profileArguments?: Readonly<Record<string, string>>;
};

function describeReading({ scope, source, path, profileArguments }: UnresolvedTermReading) {
  const filledBy = Object.entries(profileArguments ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .join(', ');

  return `the ${scope}'s ${source} holds no number at ${path}${filledBy ? ` (profileArguments: ${filledBy})` : ''}`;
}

/**
 * A term of a profile's summed value reads a sheet path that holds no number, and the term has no
 * numeric default. The message names the path the term read, with the arguments that filled it,
 * so the GM can tell an argument that matches nothing on the sheet.
 */
export class UnresolvedTermError extends Error {
  override readonly name = 'UnresolvedTermError';

  constructor(
    readonly label: string,
    readonly reading?: UnresolvedTermReading
  ) {
    super(
      `Resolution term "${label}" did not resolve to a number${reading ? `: ${describeReading(reading)}` : ''}`
    );
  }
}

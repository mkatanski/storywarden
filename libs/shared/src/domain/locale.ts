import { z } from 'zod';
import { SAFE_PATH_SEGMENT_PATTERN } from '../util/path-segment';

/** What a locale may hold, in the words of a schema's description and of an error. */
const LOCALE_RULE =
  'a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores and hyphens, ' +
  'starting with a letter or a digit';

/**
 * A locale, as a campaign policy (`engine.locale`) and a module manifest (`defaultLocale`,
 * `supportedLocales`) name it. Prompt loading reads a locale's prompts from a folder of that name,
 * so a locale is one safe path segment, by the pattern core's `assertSafePathSegment` guards a path
 * with (`SAFE_PATH_SEGMENT_PATTERN`), and at least two characters long. A value that breaks the
 * rule is refused with one issue that says what a locale may hold (a value too short skips the
 * pattern), and the description says the same, so a tool's schema shows it.
 */
export const localeSchema = z
  .string()
  .min(2, { error: `must be ${LOCALE_RULE}`, abort: true })
  .regex(SAFE_PATH_SEGMENT_PATTERN, `must be ${LOCALE_RULE}`)
  .describe(LOCALE_RULE);

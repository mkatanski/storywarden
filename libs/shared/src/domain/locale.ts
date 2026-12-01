import { z } from 'zod';

/**
 * The shape of a locale: one safe path segment, because prompt loading reads a locale's prompts
 * from a folder of that name. It matches `SAFE_PATH_SEGMENT_PATTERN` in core's `/filesystem`,
 * which `path-segment.spec.ts` pins.
 */
const LOCALE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** What a locale may hold, in the words of a schema's description and of an error. */
const LOCALE_RULE =
  'a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores and hyphens, ' +
  'starting with a letter or a digit';

/**
 * A locale, as a campaign policy (`engine.locale`) and a module manifest (`defaultLocale`,
 * `supportedLocales`) name it. A value that breaks the rule is refused with one issue that says
 * what a locale may hold (a value too short skips the pattern), and the description says the
 * same, so a tool's schema shows it.
 */
export const localeSchema = z
  .string()
  .min(2, { error: `must be ${LOCALE_RULE}`, abort: true })
  .regex(LOCALE_PATTERN, `must be ${LOCALE_RULE}`)
  .describe(LOCALE_RULE);

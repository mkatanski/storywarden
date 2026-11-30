import { z } from 'zod';
import { safeJsonPointerPathSchema } from '@storywarden/shared/util';
import type { CheckProfile, SummedValue } from './check.types';

const PARAMETER_NAME = /^[a-z][a-z0-9_]*$/;
const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;
const PLACEHOLDER_SEGMENT = /^\{[a-z][a-z0-9_]*\}$/;
const ARGUMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** What an argument must look like, as the errors the GM reads describe it. */
const ARGUMENT_FORMAT = 'letters, digits, _ and -';

/**
 * Whether `value` can fill a placeholder: one JSON Pointer segment of letters, digits, _ and -
 * that the pointer rules allow. A placeholder is a whole segment of its path, so a filled path
 * stays one safe pointer: no two arguments, and no argument and text, join into one segment.
 */
export function isProfileArgument(value: string): boolean {
  return ARGUMENT.test(value) && safeJsonPointerPathSchema.safeParse(`/${value}`).success;
}

const parameterNameSchema = z
  .string()
  .regex(PARAMETER_NAME, 'A parameter name is lowercase letters, digits and _, from a letter');

const argumentValueSchema = z
  .string()
  .refine(isProfileArgument, `A parameter value is one path segment of ${ARGUMENT_FORMAT}`);

/**
 * A parameter of a resolution profile: a request gives it an argument, and each `{name}`
 * placeholder in the profile's term paths reads it. An `enum` parameter takes one of its `values`;
 * an `id` parameter takes any id, such as an item's, that the paths then look up.
 */
export const profileParameterSchema = z.discriminatedUnion('kind', [
  z
    .object({
      name: parameterNameSchema,
      kind: z.literal('enum'),
      values: z.array(argumentValueSchema).min(1),
      description: z.string().min(1).optional()
    })
    .strict(),
  z
    .object({
      name: parameterNameSchema,
      kind: z.literal('id'),
      description: z.string().min(1).optional()
    })
    .strict()
]);

export type ProfileParameter = z.infer<typeof profileParameterSchema>;

/**
 * What `parameter` takes, as the GM reads it: `one of strength, dexterity` for an `enum`, or an id
 * of the allowed characters; then its description, when it has one.
 */
export function allowedArguments(parameter: ProfileParameter): string {
  const allowed =
    parameter.kind === 'enum'
      ? `one of ${parameter.values.join(', ')}`
      : `an id of ${ARGUMENT_FORMAT}`;

  return parameter.description ? `${allowed} (${parameter.description})` : allowed;
}

/** The parameter names that `path`'s `{name}` placeholders name, in order. */
function placeholdersOf(path: string): string[] {
  return Array.from(path.matchAll(PLACEHOLDER), (match) => match[1]);
}

/** `path` with each `{name}` placeholder replaced by `args[name]`. */
export function fillPlaceholders(path: string, args: Readonly<Record<string, string>>): string {
  return path.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.hasOwn(args, name) ? args[name] : placeholder
  );
}

function pointerPaths(value: SummedValue | undefined): string[] {
  return (value?.terms ?? []).flatMap((term) => (term.source === 'constant' ? [] : [term.path]));
}

/** Every path a profile reads a sheet at: its terms', and an attack's target. */
export function termPathsOf(profile: CheckProfile): string[] {
  switch (profile.kind) {
    case 'check':
    case 'save':
      return [...pointerPaths(profile.modifier), ...pointerPaths(profile.passive)];
    case 'attack':
      return [...pointerPaths(profile.modifier), profile.target.path];
    case 'contest':
      return [
        ...pointerPaths(profile.actorModifier),
        ...pointerPaths(profile.actorPassive),
        ...pointerPaths(profile.opponentModifier),
        ...pointerPaths(profile.opponentPassive)
      ];
  }
}

function duplicatesOf(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

function parameterListIssues(parameters: readonly ProfileParameter[]): string[] {
  return [
    ...duplicatesOf(parameters.map(({ name }) => name)).map(
      (name) => `parameter ${name} is declared twice`
    ),
    ...parameters.flatMap((parameter) =>
      parameter.kind === 'enum'
        ? duplicatesOf(parameter.values).map(
            (value) => `parameter ${parameter.name} lists the value ${value} twice`
          )
        : []
    )
  ];
}

function pathIssues(path: string, declared: ReadonlySet<string>): string[] {
  const malformed = path
    .split('/')
    .some((segment) => /[{}]/.test(segment) && !PLACEHOLDER_SEGMENT.test(segment));

  return [
    ...(malformed
      ? [
          `path ${path} has a malformed placeholder; a placeholder is a whole path segment, /{name}/, with a parameter's name`
        ]
      : []),
    ...placeholdersOf(path)
      .filter((name) => !declared.has(name))
      .map((name) => `path ${path} names {${name}}, which is not a declared parameter`)
  ];
}

/**
 * What is wrong with `profile`'s parameters and the placeholders of its paths: a parameter
 * declared twice, a value listed twice, a malformed placeholder, a placeholder that names no
 * declared parameter, and a parameter that no path uses. Module loading reports each one.
 */
export function profileParameterIssues(profile: CheckProfile): string[] {
  const parameters = profile.parameters ?? [];
  const declared = new Set(parameters.map(({ name }) => name));
  const paths = termPathsOf(profile);
  const used = new Set(paths.flatMap(placeholdersOf));

  return [
    ...parameterListIssues(parameters),
    ...paths.flatMap((path) => pathIssues(path, declared)),
    ...[...declared]
      .filter((name) => !used.has(name))
      .map((name) => `parameter ${name} is declared, but no path uses it`)
  ];
}

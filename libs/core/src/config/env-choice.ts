import type { EnvInput } from './env-input';

/**
 * The trimmed value of the variable `name` in `env`, or `undefined` when it is unset or blank. A
 * value outside `choices` fails with an error that names the variable and the values it takes.
 */
export function readOptionalEnvChoice<const Choice extends string>(
  env: EnvInput,
  name: string,
  choices: readonly Choice[]
): Choice | undefined {
  const value = env[name]?.trim();

  if (!value) {
    return undefined;
  }

  const choice = choices.find((candidate) => candidate === value);

  if (choice === undefined) {
    throw new Error(`${name} must be one of ${choices.join(', ')}; got "${value}"`);
  }

  return choice;
}

/**
 * The trimmed value of the variable `name` in `env`, or `fallback` when it is unset or blank. A
 * value outside `choices` fails with an error that names the variable and the values it takes.
 */
export function readEnvChoice<const Choice extends string>(
  env: EnvInput,
  name: string,
  choices: readonly Choice[],
  fallback: NoInfer<Choice>
): Choice {
  return readOptionalEnvChoice(env, name, choices) ?? fallback;
}

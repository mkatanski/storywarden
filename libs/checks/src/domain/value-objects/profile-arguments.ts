import { ValueObject } from '@storywarden/shared/domain';
import type { CheckProfile } from '../check.types';
import { InvalidCheckRequestError } from '../invalid-check-request.error';
import {
  allowedArguments,
  fillPlaceholders,
  isProfileArgument,
  type ProfileParameter
} from '../profile-parameters';

function isAllowed(parameter: ProfileParameter, value: string): boolean {
  return parameter.kind === 'enum' ? parameter.values.includes(value) : isProfileArgument(value);
}

/**
 * The arguments of one resolution request, checked against its profile: one for each parameter
 * the profile declares, none for a parameter it does not, and each a value its parameter takes.
 * They fill the `{name}` placeholders of the profile's term paths.
 */
export class ProfileArguments extends ValueObject<Readonly<Record<string, string>>> {
  private constructor(value: Readonly<Record<string, string>>) {
    super(value);
  }

  /**
   * The request's arguments for `profile`, or `InvalidCheckRequestError` naming what the profile
   * takes: an argument it has no parameter for, a parameter without an argument, or a value its
   * parameter does not take.
   */
  static of(
    profile: CheckProfile,
    requested: Readonly<Record<string, string>> | undefined
  ): ProfileArguments {
    const parameters = profile.parameters ?? [];
    const given = requested ?? {};
    const names = parameters.map(({ name }) => name);
    const unknown = Object.keys(given).find((name) => !names.includes(name));

    if (unknown !== undefined) {
      throw InvalidCheckRequestError.unknownProfileArgument(profile.id, unknown, names);
    }

    for (const parameter of parameters) {
      if (!Object.hasOwn(given, parameter.name)) {
        throw InvalidCheckRequestError.missingProfileArgument(
          profile.id,
          parameter.name,
          allowedArguments(parameter)
        );
      }

      const value = given[parameter.name];

      if (!isAllowed(parameter, value)) {
        throw InvalidCheckRequestError.invalidProfileArgument(
          profile.id,
          parameter.name,
          value,
          allowedArguments(parameter)
        );
      }
    }

    return new ProfileArguments(
      Object.fromEntries(parameters.map(({ name }) => [name, given[name]]))
    );
  }

  /** `path` with each `{name}` placeholder replaced by the argument of the parameter `name`. */
  fill(path: string): string {
    return fillPlaceholders(path, this.value);
  }

  /** The arguments as a result records them; none for a profile without parameters. */
  toData(): Record<string, string> | undefined {
    return Object.keys(this.value).length > 0 ? { ...this.value } : undefined;
  }
}

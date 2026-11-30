/**
 * A resolution request asks for something the resolution rules do not allow, whatever the dice
 * show. Each rule has its own factory, and the messages are the texts the GM reads.
 */
export class InvalidCheckRequestError extends Error {
  override readonly name = 'InvalidCheckRequestError';

  private constructor(message: string) {
    super(message);
  }

  /** An attack needs an opponent to read its target from, unless the request sets the target. */
  static missingAttackTarget(): InvalidCheckRequestError {
    return new InvalidCheckRequestError(
      'Attack resolution requires opponentSubject when targetOverride is not provided'
    );
  }

  /** Neither side of a contest may succeed automatically. */
  static automaticContest(): InvalidCheckRequestError {
    return new InvalidCheckRequestError('Auto resolution is not supported for contests');
  }

  /** A passive participant needs a profile that defines a passive value. */
  static passiveUnavailable(): InvalidCheckRequestError {
    return new InvalidCheckRequestError('Passive resolution is not available for this profile');
  }

  /** A request names an argument that its profile has no parameter for. */
  static unknownProfileArgument(
    profileId: string,
    name: string,
    parameterNames: readonly string[]
  ): InvalidCheckRequestError {
    const takes =
      parameterNames.length === 0
        ? 'takes no profileArguments'
        : `takes profileArguments ${parameterNames.join(', ')}`;

    return new InvalidCheckRequestError(
      `Resolution profile ${profileId} has no parameter "${name}"; it ${takes}`
    );
  }

  /** A request gives no argument for one of its profile's parameters. */
  static missingProfileArgument(
    profileId: string,
    name: string,
    allowed: string
  ): InvalidCheckRequestError {
    return new InvalidCheckRequestError(
      `Resolution profile ${profileId} needs profileArguments.${name}: ${allowed}`
    );
  }

  /** A request gives one of its profile's parameters a value the parameter does not take. */
  static invalidProfileArgument(
    profileId: string,
    name: string,
    value: string,
    allowed: string
  ): InvalidCheckRequestError {
    return new InvalidCheckRequestError(
      `Resolution profile ${profileId} cannot take "${value}" for profileArguments.${name}: ${allowed}`
    );
  }

  /** The GM may ask for success at a cost only when the resolution succeeds. */
  static successWithCostOnFailure(): InvalidCheckRequestError {
    return new InvalidCheckRequestError(
      'success_with_cost is only valid on a successful resolution'
    );
  }
}

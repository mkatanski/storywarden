/**
 * A travel or rest id names the state of one session: a session cannot take over the travel or
 * rest of another session by naming its id. Each kind of state has its own factory.
 */
export class StateOfAnotherSessionError extends Error {
  override readonly name = 'StateOfAnotherSessionError';

  private constructor(
    message: string,
    readonly stateId: string
  ) {
    super(message);
  }

  static travel(travelStateId: string): StateOfAnotherSessionError {
    return new StateOfAnotherSessionError(
      `Travel state belongs to another session: ${travelStateId}`,
      travelStateId
    );
  }

  static rest(restStateId: string): StateOfAnotherSessionError {
    return new StateOfAnotherSessionError(
      `Rest state belongs to another session: ${restStateId}`,
      restStateId
    );
  }
}

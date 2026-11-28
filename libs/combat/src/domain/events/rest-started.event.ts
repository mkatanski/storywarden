import type { CharacterSubject } from '../progression-record.types';

/**
 * The characters `subjects` started the rest `restStateId` of the kind `restKindId`, which
 * interrupts the rest in progress before it. Recorded as `rest_started`.
 */
export class RestStartedEvent {
  constructor(
    readonly sessionId: string,
    readonly restStateId: string,
    readonly restKindId: string,
    readonly subjects: readonly CharacterSubject[]
  ) {}
}

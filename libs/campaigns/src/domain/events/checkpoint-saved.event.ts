/** A checkpoint of a session was saved under a label. */
export class CheckpointSavedEvent {
  constructor(
    readonly sessionId: string,
    readonly checkpointId: string,
    readonly label: string
  ) {}
}

import type { ExampleOfKind, ModuleExample } from '@storywarden/game-systems';

type ResolutionPayload = ExampleOfKind<'resolution'>['request']['payload'];
type ExampleParticipant = ResolutionPayload['actor'];

/** The participants of a resolution example, in the order the engine resolves them. */
function participantsOf(payload: ResolutionPayload): ExampleParticipant[] {
  return 'opponent' in payload ? [payload.actor, payload.opponent] : [payload.actor];
}

/**
 * The seeds an example's rolls draw, in the order the engine rolls them: the actor's, then the
 * opponent's. An example names them so that it has one fixed outcome; the harness hands them to
 * the engine's seed source, as no request carries a seed.
 */
export function exampleDiceSeeds(example: ModuleExample): number[] {
  if (example.kind !== 'resolution') {
    return [];
  }

  return participantsOf(example.request.payload).flatMap((participant) =>
    'seed' in participant ? [participant.seed] : []
  );
}

/** A participant as a request carries it: a roll without the seed the example names. */
function requestParticipantOf(participant: ExampleParticipant) {
  if (!('seed' in participant)) {
    return participant;
  }

  return {
    source: participant.source,
    ...(participant.edge ? { edge: participant.edge } : {})
  };
}

/** A resolution example's request as a tool would send it: its participants without seeds. */
export function resolutionRequestOf(payload: ResolutionPayload) {
  return 'opponent' in payload
    ? {
        ...payload,
        actor: requestParticipantOf(payload.actor),
        opponent: requestParticipantOf(payload.opponent)
      }
    : { ...payload, actor: requestParticipantOf(payload.actor) };
}

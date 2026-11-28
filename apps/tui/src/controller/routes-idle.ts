import type { Storywarden } from '@storywarden/play';
import { presentSystems } from '../presenters/campaigns';
import { NO_ACTIVE_SESSION_MESSAGE } from '../presenters/messages';
import { answer, type RouteResult } from './state';

/** `/systems`, answered in every state. */
export async function routeSystems(storywarden: Storywarden): Promise<RouteResult> {
  return answer(presentSystems(await storywarden.listSystems()));
}

/** Input that no dialog step, onboarding, `/campaign` command or session took. */
export function routeOutsideSession(): RouteResult {
  return answer(NO_ACTIVE_SESSION_MESSAGE);
}

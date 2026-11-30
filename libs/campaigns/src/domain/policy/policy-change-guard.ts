import { KidSafetyLevelLoweredError } from '../kid-safety-level-lowered.error';
import { kidSafetyLevelSchema, type CampaignPolicy } from './policy.types';

/**
 * The guard a policy change runs under, which the caller of the policy commands chooses.
 *
 * - `none`: the change may set any valid policy, as the campaign's owner does in the terminal app
 *   or in the policy file.
 * - `kidSafetyFloor`: the active version's kid safety level is a floor. A change may keep
 *   `tone.kidSafetyLevel` or raise it, never lower it. An MCP client's model changes the policy
 *   under it: a request in the chat, where the player may be a child, can steer that model.
 */
export type PolicyChangeGuard = 'none' | 'kidSafetyFloor';

/** The kid safety levels from the least to the most cautious, in the schema's order. */
const KID_SAFETY_LEVELS = kidSafetyLevelSchema.options;

/**
 * Refuses `next`, the policy a change drafts or activates, when the guard the change runs under
 * forbids it: under `kidSafetyFloor`, a kid safety level less cautious than that of the active
 * policy. `readActive` reads the active policy only for a guard that compares with it, so a change
 * under `none` reads no more than it did before guards existed.
 */
export function enforcePolicyChangeGuard(
  guard: PolicyChangeGuard,
  next: CampaignPolicy,
  readActive: () => CampaignPolicy
): void {
  if (guard === 'none') {
    return;
  }

  const floor = readActive().tone.kidSafetyLevel;
  const level = next.tone.kidSafetyLevel;

  if (KID_SAFETY_LEVELS.indexOf(level) < KID_SAFETY_LEVELS.indexOf(floor)) {
    throw new KidSafetyLevelLoweredError(floor, level);
  }
}

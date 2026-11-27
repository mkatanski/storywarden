import { z } from 'zod';

export const visibilitySchema = z.enum(['public', 'gm_hidden', 'owner_audit', 'reveal_later']);

export type Visibility = z.infer<typeof visibilitySchema>;

const visibilityPrecedence: Record<Visibility, number> = {
  public: 0,
  reveal_later: 1,
  owner_audit: 2,
  gm_hidden: 3
};

/**
 * The most restrictive of `visibilities`, by a fixed precedence rather than input order:
 * `gm_hidden`, then `owner_audit`, then `reveal_later`, then `public`. An event that combines
 * several states takes this visibility; none at all is `public`.
 */
export function mostRestrictiveVisibility(visibilities: readonly Visibility[]): Visibility {
  let mostRestrictive: Visibility = 'public';

  for (const visibility of visibilities) {
    if (visibilityPrecedence[visibility] > visibilityPrecedence[mostRestrictive]) {
      mostRestrictive = visibility;
    }
  }

  return mostRestrictive;
}

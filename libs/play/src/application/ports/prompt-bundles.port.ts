/** Where a prompt bundle's fragments come from, and which ones it holds. */
export type PromptBundleRequest = {
  /** The campaign's folder, whose `prompts/<locale>/` overrides the module's prompts. */
  campaignDir: URL;
  locale: string;
  /** The pinned module's `prompts/` folder, with one folder per locale. */
  modulePromptsRoot: URL;
  /** The module's default locale, the last place a fragment is looked for. */
  defaultLocale: string;
  /** Fragments the bundle must hold; a missing one fails. */
  fragments: string[];
  /** Fragments the bundle holds only when one of the three places has them. */
  optionalFragments?: string[];
};

/** A prompt bundle: each fragment's Markdown, by fragment name. */
export type PromptBundle = Record<string, string>;

/**
 * The prompt fragments of a campaign, resolved in this order: the campaign's override, the
 * module's prompts in the campaign's locale, and the module's prompts in its default locale.
 */
export abstract class PromptBundles {
  abstract resolve(request: PromptBundleRequest): PromptBundle;
}

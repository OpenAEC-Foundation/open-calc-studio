/**
 * Shared contracts of the in-app help (issue #44). The help page, the search,
 * the button finder and the context help all meet on these types; change them
 * only together with every consumer.
 */

/** Fixed groups of the contents list, in display order (see `sections.ts`). */
export type HelpSectionId =
  | 'start'
  | 'estimate'
  | 'execution'
  | 'files'
  | 'reports'
  | 'models'
  | 'review'
  | 'workspace'
  | 'reference';

/** One help page, parsed from `topics/<language>/<id>.md`. */
export interface HelpTopic {
  /** File name without `.md`; the same in every language. */
  id: string;
  /** Language the text is written in; differs from the UI language when it fell back to English. */
  lang: string;
  title: string;
  section: HelpSectionId;
  /** Position inside the section, low first. */
  order: number;
  /** Extra search words that are not in the title, lower case. */
  keywords: string[];
  /** Markdown without the front matter. */
  body: string;
}

/** One button of the app that the search can find and point at. */
export interface HelpCommand {
  /** Stable id, also the `data-help-id` of the button element. */
  id: string;
  /** Translated label as shown on the button. */
  label: string;
  /** Translated place of the button, e.g. "Home › Clipboard". */
  location: string;
  /** Extra search words, lower case. */
  keywords?: string[];
  /** Keyboard shortcut as shown to the user, e.g. "Ctrl+Enter". */
  shortcut?: string;
}

export type HelpSearchResult =
  | { kind: 'topic'; topic: HelpTopic; /** Short piece of the text around the match. */ snippet?: string }
  | { kind: 'command'; command: HelpCommand };

/**
 * Open the help page from anywhere in the app (F1, a "?" link in a dialog)
 * without threading props: the app shell listens and opens File → Help.
 */
const HELP_EVENT = 'ocs:open-help';

/** The page of the help that lists the tutorials (not a topic text). */
export const TUTORIALS_TOPIC = '@exercises';

export interface HelpRequest {
  /** Topic to show; without it the help page opens on its first topic. */
  topicId?: string;
  /** Jump to this `##` heading of the topic (0-based), e.g. the one that explains a column. */
  section?: number;
  /** Highlight the table row whose first cell is this text (a column name), within that heading. */
  term?: string;
}

export function requestHelp(topicId?: string, place?: { section?: number; term?: string }): void {
  window.dispatchEvent(new CustomEvent<HelpRequest>(HELP_EVENT, { detail: { topicId, ...place } }));
}

/** Subscribe to help requests; returns the unsubscribe function. */
export function onHelpRequest(handler: (request: HelpRequest) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<HelpRequest>).detail ?? {});
  window.addEventListener(HELP_EVENT, listener);
  return () => window.removeEventListener(HELP_EVENT, listener);
}

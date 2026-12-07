/**
 * Open the help page from anywhere in the app (F1, a "?" link in a dialog)
 * without threading props: the app shell listens and opens File → Help.
 */
const HELP_EVENT = 'ocs:open-help';

export interface HelpRequest {
  /** Topic to show; without it the help page opens on its first topic. */
  topicId?: string;
}

export function requestHelp(topicId?: string): void {
  window.dispatchEvent(new CustomEvent<HelpRequest>(HELP_EVENT, { detail: { topicId } }));
}

/** Subscribe to help requests; returns the unsubscribe function. */
export function onHelpRequest(handler: (request: HelpRequest) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<HelpRequest>).detail ?? {});
  window.addEventListener(HELP_EVENT, listener);
  return () => window.removeEventListener(HELP_EVENT, listener);
}

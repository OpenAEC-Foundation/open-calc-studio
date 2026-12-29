/** Open Preferences on one of its tabs from anywhere in the app; the app shell listens (as with `requestHelp`). */
const PREFERENCES_EVENT = 'ocs:open-preferences';

export function requestPreferences(tab: string): void {
  window.dispatchEvent(new CustomEvent<string>(PREFERENCES_EVENT, { detail: tab }));
}

/** Subscribe to requests; returns the unsubscribe function. */
export function onPreferencesRequest(handler: (tab: string) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<string>).detail);
  window.addEventListener(PREFERENCES_EVENT, listener);
  return () => window.removeEventListener(PREFERENCES_EVENT, listener);
}

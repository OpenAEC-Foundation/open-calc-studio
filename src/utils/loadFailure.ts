import { uiText } from '@/i18n/uiText';

/**
 * Is this the browser failing to fetch a part of the app that is loaded on
 * demand? On the website that happens when a new version was put online while
 * the page was open: the new version removes the files of the old one.
 * Chrome, Firefox and Safari each word it differently.
 */
export function isLoadFailure(error: unknown): boolean {
  return /Failed to fetch/i.test(messageOf(error)) || isNewVersion(error);
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error ?? '');
const isNewVersion = (error: unknown) => /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(messageOf(error));

/** What to tell the user when a part of the app could not be fetched. */
export function loadFailureText(error: unknown): string {
  return isNewVersion(error)
    ? uiText('loadFailure.newVersion', 'A new version of Open Calc Studio was just put online. Save your work and reload the page to open this.')
    : uiText('loadFailure.other', 'Check your connection and try again. If it keeps happening, save your work and reload the page.');
}

import { loadFailureText } from '@/utils/loadFailure';
import { whenIdle } from '@/utils/whenIdle';

type WorkbookReader = typeof import('./workbookReader');

let reader: Promise<WorkbookReader> | null = null;

/**
 * The part that reads Excel files. It brings the xlsx library, a fifth of the
 * start-up script when it was in there, so it is fetched on demand. A failed
 * request throws a message for the user and is tried again next time.
 */
export function loadWorkbookReader(): Promise<WorkbookReader> {
  reader ??= import('./workbookReader').catch((error) => {
    reader = null;
    console.warn('[Excel] could not load the part that reads Excel files:', error);
    throw new Error(loadFailureText(error));
  });
  return reader;
}

/**
 * Fetch it in a quiet moment after the start. Then Excel import and export still work in a page
 * that stays open while the website gets a new version, which removes the files
 * of the old one.
 */
export function preloadWorkbookReaderWhenIdle(): () => void {
  return whenIdle(() => { void loadWorkbookReader().catch(() => { /* fetched again when Excel is used */ }); });
}

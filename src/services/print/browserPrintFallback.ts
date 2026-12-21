/**
 * Printing from the browser itself, in the web version (#207).
 *
 * Ctrl+P and the Print buttons go through the application. The browser's own
 * print does not: its menu, or Ctrl+P when the page does not get the key. That
 * used to put the screen on paper. Here the browser gets the chosen report
 * instead.
 *
 * The browser does not wait when it starts printing, so everything the report
 * needs is fetched in a quiet moment after the start: the report code (a chunk
 * of its own) and the report language when that differs from the interface.
 */
import { printReportOnBrowserPrint } from './browserPrint';
import { isTauriEnvironment } from '@/services/file/nativeFileService';
import { isEmbedded } from '@/lib/hostRoot';
import { loadLocale } from '@/i18n/config';
import { resolveReportLanguage } from '@/i18n/reportI18n';
import { useAppStore } from '@/state/appStore';

type ReportOutput = typeof import('@/services/report/reportOutput');

/** How long after the start the report code is fetched when the browser cannot tell that it is idle (ms). */
const QUIET_AFTER_MS = 3000;

function whenIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(task, { timeout: 2 * QUIET_AFTER_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(task, QUIET_AFTER_MS);
  return () => clearTimeout(timer);
}

/** Returns a function that takes it away again. */
export function installBrowserPrintFallback(): () => void {
  // The desktop application makes its own PDF. Inside another page, that page
  // decides what its print shows.
  if (isTauriEnvironment() || isEmbedded() || window.self !== window.top) return () => {};

  let reportOutput: ReportOutput | null = null;
  const loadReportLanguage = () => { void loadLocale(resolveReportLanguage()); };
  const cancelIdle = whenIdle(() => {
    loadReportLanguage();
    void import('@/services/report/reportOutput').then(
      (module) => { reportOutput = module; },
      () => { /* without it the browser prints the screen, as before */ },
    );
  });
  const stopWatching = useAppStore.subscribe((state, previous) => {
    if (state.settings?.reportLocale !== previous.settings?.reportLocale) loadReportLanguage();
  });
  const stopPrinting = printReportOnBrowserPrint(() => reportOutput?.currentReportHtml() ?? null);
  return () => { cancelIdle(); stopWatching(); stopPrinting(); };
}

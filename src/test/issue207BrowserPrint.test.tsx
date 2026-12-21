import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { MobileWorkspace } from '@/components/mobile/MobileWorkspace';
import { printHtmlInPage, printReportOnBrowserPrint } from '@/services/print/browserPrint';
import { installBrowserPrintFallback } from '@/services/print/browserPrintFallback';
import { currentReportHtml, outputCurrentReport } from '@/services/report/reportOutput';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';

// The real report builder, but no real print job from the shortcut and the button.
vi.mock('@/services/report/reportOutput', async (original) => ({
  ...(await original<typeof import('@/services/report/reportOutput')>()),
  outputCurrentReport: vi.fn(async () => {}),
}));

const REPORT = '<html><head><style>p { color: black; }</style></head><body><p>Rapport</p></body></html>';
const printRoot = () => document.querySelector('.ocs-print-root');
const printCss = () => [...document.head.querySelectorAll('style[media="print"]')].map(el => el.textContent).join('\n');

function openEstimate(description: string): void {
  useAppStore.setState({ documents: [], activeDocumentId: '', items: [], subSheets: [], reportView: 'bouw1' });
  const s = useAppStore.getState();
  s.addDocument({ fileName: 'Afdruktest' });
  s.updateItem(s.addItem(s.addChapter(null)), 'description', description);
}

let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  vi.mocked(outputCurrentReport).mockClear();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  window.dispatchEvent(new Event('afterprint'));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('#207: Ctrl+P prints the report, not the screen', () => {
  it('also when the cursor is in a dialog', async () => {
    function Harness() {
      useKeyboardShortcuts();
      return <section role="dialog"><input aria-label="Description" /></section>;
    }
    await act(async () => root.render(<Harness />));
    const event = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true });
    node.querySelector('input')!.dispatchEvent(event);
    // Not handled here means the browser prints the screen.
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(outputCurrentReport).toHaveBeenCalledWith('print'));
  });

  it('leaves Ctrl+Shift+P and Ctrl+Alt+P to the browser', async () => {
    function Harness() { useKeyboardShortcuts(); return null; }
    await act(async () => root.render(<Harness />));
    for (const extra of [{ shiftKey: true }, { altKey: true }]) {
      const event = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true, ...extra });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(outputCurrentReport).not.toHaveBeenCalled();
  });

  it('the mobile screen has a Print button that prints the chosen report', async () => {
    openEstimate('Metselwerk');
    await act(async () => root.render(<MobileWorkspace />));
    const print = [...node.querySelectorAll<HTMLButtonElement>('.mobile-file-actions button')].find(b => b.textContent === 'Print');
    expect(print?.disabled).toBe(false);
    await act(async () => print!.click());
    await vi.waitFor(() => expect(outputCurrentReport).toHaveBeenCalledWith('print'));
  });

  it('the mobile Print button is off while no estimate is open', async () => {
    useAppStore.setState({ documents: [], activeDocumentId: '', items: [] });
    await act(async () => root.render(<MobileWorkspace />));
    const print = [...node.querySelectorAll<HTMLButtonElement>('.mobile-file-actions button')].find(b => b.textContent === 'Print');
    expect(print?.disabled).toBe(true);
  });
});

describe("#207: the browser's own print gets the report", () => {
  it('puts the report in the page before printing and takes it away afterwards', () => {
    const stop = printReportOnBrowserPrint(() => REPORT);
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()?.textContent).toBe('Rapport');
    // On paper only the report; on screen it stays out of sight.
    expect(printCss()).toContain('body > :not(.ocs-print-root) { display:none !important; }');
    expect((printRoot() as HTMLElement).hidden).toBe(true);
    window.dispatchEvent(new Event('afterprint'));
    expect(printRoot()).toBeNull();
    expect(printCss()).toBe('');
    // The browser draws its preview again after a change of settings.
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()?.textContent).toBe('Rapport');
    window.dispatchEvent(new Event('afterprint'));
    stop();
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()).toBeNull();
  });

  it('leaves the page alone when there is no report, or when building it fails', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stopEmpty = printReportOnBrowserPrint(() => null);
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()).toBeNull();
    stopEmpty();
    const stopFailing = printReportOnBrowserPrint(() => { throw new Error('kapot'); });
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()).toBeNull();
    expect(warn).toHaveBeenCalled();
    stopFailing();
  });

  it("does not add a second report to the application's own print job", async () => {
    const stop = printReportOnBrowserPrint(() => '<html><body><p>Tweede</p></body></html>');
    let during = 0;
    vi.spyOn(window, 'print').mockImplementation(() => {
      window.dispatchEvent(new Event('beforeprint'));
      during = document.querySelectorAll('.ocs-print-root').length;
      window.dispatchEvent(new Event('afterprint'));
    });
    await printHtmlInPage(REPORT);
    expect(during).toBe(1);
    expect(printRoot()).toBeNull();
    stop();
  });

  it('the report is the open estimate; nothing without an estimate or for the desktop-only quotation', () => {
    useAppStore.setState({ documents: [], activeDocumentId: '', items: [], reportView: 'bouw1' });
    expect(currentReportHtml()).toBeNull();
    openEstimate('Metselwerk gevel');
    expect(currentReportHtml()).toContain('Metselwerk gevel');
    useAppStore.setState({ reportView: 'offerte' });
    expect(currentReportHtml()).toBeNull();
  });

  it('is ready a moment after the start of the web version', async () => {
    openEstimate('Kozijnen plaatsen');
    vi.useFakeTimers();
    const stop = installBrowserPrintFallback();
    // Straight after the start the report code is not in yet: the browser prints what it always printed.
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()).toBeNull();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    await vi.dynamicImportSettled();
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()?.textContent).toContain('Kozijnen plaatsen');
    window.dispatchEvent(new Event('afterprint'));
    stop();
    window.dispatchEvent(new Event('beforeprint'));
    expect(printRoot()).toBeNull();
  });

  it('stays out of it when the application runs inside another page', () => {
    openEstimate('Dakbedekking');
    const top = Object.getOwnPropertyDescriptor(window, 'top');
    Object.defineProperty(window, 'top', { configurable: true, value: {} });
    try {
      vi.useFakeTimers();
      const stop = installBrowserPrintFallback();
      expect(vi.getTimerCount()).toBe(0);
      stop();
    } finally {
      if (top) Object.defineProperty(window, 'top', top); else delete (window as { top?: unknown }).top;
    }
  });
});

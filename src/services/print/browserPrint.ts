import interRegular from '@/styles/blueprint/fonts/Inter-Regular.ttf?url';
import interMedium from '@/styles/blueprint/fonts/Inter-Medium.ttf?url';
import interSemibold from '@/styles/blueprint/fonts/Inter-SemiBold.ttf?url';
import spaceMedium from '@/styles/blueprint/fonts/SpaceGrotesk-Medium.ttf?url';
import spaceBold from '@/styles/blueprint/fonts/SpaceGrotesk-Bold.ttf?url';
import monoRegular from '@/styles/blueprint/fonts/JetBrainsMono-Regular.ttf?url';

export function printFontCss(): string {
  return [['Inter', interRegular, 400], ['Inter', interMedium, 500],
    ['Inter', interSemibold, 600], ['Inter', interSemibold, 700],
    ['Space Grotesk', spaceMedium, 500], ['Space Grotesk', spaceBold, 700],
    ['JetBrains Mono', monoRegular, 400]].map(([family, url, weight]) =>
    `@font-face{font-family:'${family}';font-weight:${weight};src:url('${new URL(String(url), document.baseURI).href}') format('truetype');}`
  ).join('\n');
}

/** A report on paper is text, tables and pictures: nothing in it has to run. */
function keepPrintableHtml(parsed: Document): void {
  parsed.querySelectorAll('script, iframe, object, embed, link, meta, base, .print-actions').forEach(el => el.remove());
  parsed.body.querySelectorAll('*').forEach(el => {
    for (const { name } of [...el.attributes]) if (/^on/i.test(name)) el.removeAttribute(name);
  });
}

/**
 * Put a report in the page so that only the report reaches the paper. It stays
 * hidden on screen and goes away again after printing.
 */
function mountPrintHtml(html: string): { root: HTMLElement; cleanup: () => void } {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const root = document.createElement('div');
  root.className = 'ocs-print-root';
  root.hidden = true;
  keepPrintableHtml(parsed);
  root.innerHTML = parsed.body.innerHTML;
  const style = document.createElement('style');
  style.media = 'print';
  style.textContent = [...parsed.querySelectorAll('style')].map(el => el.textContent).join('\n') + `
    :root { background:#fff !important; color-scheme:light !important; }
    html, body { height:auto !important; overflow:visible !important; }
    body > :not(.ocs-print-root) { display:none !important; }
    .ocs-print-root { display:block !important; }`;
  const cleanup = () => { root.remove(); style.remove(); window.removeEventListener('afterprint', cleanup); };
  document.head.append(style); document.body.append(root);
  window.addEventListener('afterprint', cleanup, { once: true });
  return { root, cleanup };
}

/** Print in the current document: works without popups in sandbox allow-modals. */
export async function printHtmlInPage(html: string): Promise<void> {
  if (document.querySelector('.ocs-print-root')) throw new Error('A print job is already open.');
  const { root, cleanup } = mountPrintHtml(html);
  try {
    await document.fonts?.ready;
    await Promise.all([...root.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
    window.print();
  } catch (error) { cleanup(); throw error; }
}

/**
 * The browser's own print (its menu, or Ctrl+P that never reaches the page)
 * would put the screen on paper. Hand it the report instead (#207). The browser
 * does not wait here, so `currentHtml` has to answer at once; without a report
 * (null) the browser prints what it always printed.
 */
export function printReportOnBrowserPrint(currentHtml: () => string | null): () => void {
  const onBeforePrint = () => {
    // Our own print job is already in the page.
    if (document.querySelector('.ocs-print-root')) return;
    let html: string | null = null;
    try { html = currentHtml(); } catch (error) { console.warn('[print] No report for the browser print:', error); }
    if (html) mountPrintHtml(html);
  };
  window.addEventListener('beforeprint', onBeforePrint);
  return () => window.removeEventListener('beforeprint', onBeforePrint);
}

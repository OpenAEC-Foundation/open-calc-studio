import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudPanel } from '@/components/backstage/CloudPanel';
import { printHtmlInPage } from '@/services/print/browserPrint';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await i18next.changeLanguage('en');
});

describe('afdrukken op het web in donkere modus (knownbug 138)', () => {
  it('de printstijl zet de pagina-achtergrond van :root op wit', async () => {
    let printCss = '';
    vi.spyOn(window, 'print').mockImplementation(() => {
      printCss = [...document.head.querySelectorAll('style[media="print"]')].map(el => el.textContent).join('\n');
      window.dispatchEvent(new Event('afterprint'));
    });
    await printHtmlInPage('<html><head><style>body { background: white; }</style></head><body><p>Rapport</p></body></html>');
    const root = /:root \{([^}]*)\}/.exec(printCss)?.[1] ?? '';
    expect(root).toMatch(/background:\s*#fff\s*!important/);
    expect(root).toMatch(/color-scheme:\s*light\s*!important/);
    expect(document.querySelector('.ocs-print-root')).toBeNull();
  });
});

describe('datum en tijd in de lijst cloudbestanden (knownbug 299)', () => {
  const createdAt = '2026-03-04T15:06:00';
  const expected = (locale: string) => {
    const d = new Date(createdAt);
    return `${d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: '2-digit' })} ${d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`;
  };

  it.each(['en', 'de', 'nl'])('volgt de taal van de app (%s)', async (lang) => {
    await i18next.changeLanguage(lang);
    useAppStore.setState({
      accountsUser: { id: 'u', email: '', name: 'Tester' } as never,
      cloudFiles: [{ id: 'f1', name: 'begroting.ifcCalc', size: 2048, createdAt }],
      cloudRefresh: async () => {},
    });
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    await act(async () => root.render(<CloudPanel onClose={() => {}} />));
    // De laatste: de eerste is de kolomkop.
    expect([...node.querySelectorAll('.cloud-meta.date')].pop()?.textContent).toBe(expected(lang));
    await act(async () => root.unmount());
    node.remove();
  });

  it('Engels en Nederlands verschillen echt (anders bewijst de test niets)', () => {
    expect(expected('en')).not.toBe(expected('nl'));
  });
});

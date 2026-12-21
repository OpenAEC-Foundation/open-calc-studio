import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ReportLogoSettings } from '@/components/report/ReportLogoSettings';
import { useAppStore } from '@/state/appStore';
import { createLogoImage } from '@/services/offerte/imageService';
import { defaultSettings } from '@/utils/settings';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/utils/store', () => ({ storeGet: async () => null, storeSet: async () => {}, storeDelete: async () => {} }));
vi.mock('@/services/offerte/imageService', () => ({ createLogoImage: vi.fn(), createLogoImageFromPath: vi.fn() }));

it('replaces and removes the left logo independently and marks the document modified', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const initial = useAppStore.getState();
  const node = document.createElement('div');
  const root = createRoot(node);
  try {
    initial.addDocument({ id: 'logos', items: [] });
    initial.setCompanyInfo({ ...initial.companyInfo, logoLeft: 'AAAA', logoRight: 'BBBB' });
    initial.updateDocument('logos', { isModified: false });
    await act(async () => root.render(<ReportLogoSettings />));
    const left = node.querySelector('[aria-label="reportLogo.left"]')!;
    expect(left.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    const input = left.querySelector('input')!;
    const file = new File(['test'], 'logo.png');
    Object.defineProperty(input, 'files', { value: [file] });
    vi.mocked(createLogoImage).mockResolvedValue('data:image/png;base64,CCCC');
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(left.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,CCCC');
    expect(useAppStore.getState().documents.find(d => d.id === 'logos')?.isModified).toBe(true);
    await act(async () => left.querySelector<HTMLButtonElement>('button[aria-label^="reportLogo.remove"]')!.click());
    expect(left.querySelector('img')).toBeNull();
    expect(useAppStore.getState().companyInfo).toMatchObject({ logoLeft: '', logoRight: 'BBBB' });
    await act(async () => left.querySelector<HTMLButtonElement>('button[aria-label^="undo"]')!.click());
    expect(useAppStore.getState().companyInfo).toMatchObject({
      logoLeft: 'data:image/png;base64,CCCC', logoRight: 'BBBB',
    });
  } finally {
    await act(async () => root.unmount());
    useAppStore.setState(initial, true);
    vi.unstubAllGlobals();
  }
});

it('remembers the logos for new estimates via the gear, and forgets them when switched off (#192)', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const initial = useAppStore.getState();
  const node = document.createElement('div');
  const root = createRoot(node);
  try {
    useAppStore.setState({ settings: { ...defaultSettings } });
    initial.addDocument({ id: 'first', items: [] });
    useAppStore.getState().setCompanyInfo({ ...useAppStore.getState().companyInfo, logoLeft: 'LEFT', logoRight: 'RIGHT' });
    await act(async () => root.render(<ReportLogoSettings />));

    // Off by default: the option is behind the gear and a new estimate has no logos.
    expect(node.querySelector('.report-logo-options')).toBeNull();
    const gear = node.querySelector<HTMLButtonElement>('.report-logo-gear')!;
    await act(async () => gear.click());
    const box = node.querySelector<HTMLInputElement>('.report-logo-options input[type="checkbox"]')!;
    expect(box.checked).toBe(false);

    await act(async () => box.click());
    expect(useAppStore.getState().settings).toMatchObject({
      reportLogoRemember: true, reportLogoDefaults: { logoLeft: 'LEFT', logoRight: 'RIGHT' },
    });
    await act(async () => useAppStore.getState().addDocument({ id: 'second', items: [] }));
    expect(useAppStore.getState().companyInfo).toMatchObject({ logoLeft: 'LEFT', logoRight: 'RIGHT' });

    // A logo chosen while it is on becomes the new default.
    const right = node.querySelector('[aria-label="reportLogo.right"]')!;
    const input = right.querySelector('input')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'new.png')] });
    vi.mocked(createLogoImage).mockResolvedValue('data:image/png;base64,NEW');
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(useAppStore.getState().settings.reportLogoDefaults).toEqual({ logoLeft: 'LEFT', logoRight: 'data:image/png;base64,NEW' });

    // Off: forgotten, and the next new estimate starts without logos.
    await act(async () => node.querySelector<HTMLInputElement>('.report-logo-options input')!.click());
    expect(useAppStore.getState().settings.reportLogoRemember).toBe(false);
    expect(useAppStore.getState().settings.reportLogoDefaults).toBeUndefined();
    await act(async () => useAppStore.getState().addDocument({ id: 'third', items: [] }));
    expect(useAppStore.getState().companyInfo).toMatchObject({ logoLeft: '', logoRight: '' });
  } finally {
    await act(async () => root.unmount());
    useAppStore.setState(initial, true);
    vi.unstubAllGlobals();
  }
});

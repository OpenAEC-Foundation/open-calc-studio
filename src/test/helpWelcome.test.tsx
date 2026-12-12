import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WelcomeDialog from '@/components/help/WelcomeDialog';
import { welcomeDue, type WelcomeMoment } from '@/help/welcome';
import i18next from '@/i18n/config';

const mocks = vi.hoisted(() => ({ stored: null as Record<string, unknown> | null }));
vi.mock('@/utils/store', () => ({ storeGet: async () => mocks.stored, storeSet: async () => {}, storeDelete: async () => {} }));

/** A plain first start of the desktop or browser app. */
const firstStart: WelcomeMoment = { settingsReady: true, seen: false, sampleOpened: true, mobile: false, hosted: false, detached: false, automated: false };

describe('when the welcome is shown', () => {
  it('greets a plain first start', () => {
    expect(welcomeDue(firstStart)).toBe(true);
    expect(welcomeDue({ ...firstStart, seen: undefined })).toBe(true);
  });

  it('never before the settings are read, and never a second time', () => {
    expect(welcomeDue({ ...firstStart, settingsReady: false })).toBe(false);
    expect(welcomeDue({ ...firstStart, seen: true })).toBe(false);
  });

  it('not when the start opens a file, on a phone, inside another app, in a second window or for a test robot', () => {
    for (const other of ['mobile', 'hosted', 'detached', 'automated'] as const) expect(welcomeDue({ ...firstStart, [other]: true }), other).toBe(false);
    expect(welcomeDue({ ...firstStart, sampleOpened: false })).toBe(false);
  });

  it('a new installation has not seen it; one from before the welcome has', async () => {
    const { loadSettings } = await import('@/utils/settings');
    mocks.stored = null;
    expect((await loadSettings()).welcomeSeen).toBeFalsy();
    mocks.stored = { theme: 'dark' };
    expect((await loadSettings()).welcomeSeen).toBe(true);
    mocks.stored = { theme: 'dark', welcomeSeen: false };
    expect((await loadSettings()).welcomeSeen).toBe(false);
  });
});

describe('the welcome dialog', () => {
  let node: HTMLDivElement, root: Root;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    await i18next.changeLanguage('en');
  });
  const show = async (onTour: () => void, onClose: () => void) => {
    await act(async () => root.render(<WelcomeDialog onTour={onTour} onClose={onClose} />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
  };
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.welcome-dialog button')].find((el) => el.textContent === label)!;

  it('asks one question with two answers, and says where the tour is later', async () => {
    const onTour = vi.fn(), onClose = vi.fn();
    await show(onTour, onClose);
    const dialog = document.querySelector('.welcome-dialog')!;
    expect(dialog.textContent).toContain('Welkom bij Open Calc Studio');
    expect(dialog.textContent).toContain('Je kunt de rondleiding ook later doen, via Hulp.');
    await act(async () => button('Rondleiding starten').click());
    expect(onTour).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => button('Nee, bedankt').click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

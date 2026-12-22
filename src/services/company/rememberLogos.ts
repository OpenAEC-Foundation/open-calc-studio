import { useAppStore } from '@/state/appStore';

/**
 * Report logos for new estimates (#192). Off by default: switched on with the
 * gear in Reports > Logos. While on, the logos chosen there are kept in the
 * preferences of this computer; a file you open keeps its own logos.
 *
 * After a logo change: the logos of this estimate become the default, if switched on.
 */
export function rememberLogos(): void {
  const state = useAppStore.getState();
  if (!state.settings.reportLogoRemember) return;
  const { logoLeft = '', logoRight = '' } = state.companyInfo;
  const saved = state.settings.reportLogoDefaults;
  if (saved && saved.logoLeft === logoLeft && saved.logoRight === logoRight) return;
  state.updateSettings({ reportLogoDefaults: { logoLeft, logoRight } });
}

/** The gear switch: on keeps the current logos, off forgets them. */
export function setRememberLogos(on: boolean): void {
  const state = useAppStore.getState();
  const { logoLeft = '', logoRight = '' } = state.companyInfo;
  state.updateSettings({ reportLogoRemember: on, reportLogoDefaults: on ? { logoLeft, logoRight } : undefined });
}

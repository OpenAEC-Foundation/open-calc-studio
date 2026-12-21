import { useAppStore } from '@/state/appStore';
import { companyDefaultsOf, hasCompanyDetails, sameCompanyDetails } from './companyDetails';

/**
 * Remember the company of the open estimate as the default for new ones
 * (Preferences > Company, "Remember": on unless switched off).
 */
export function rememberCompany(): void {
  const state = useAppStore.getState();
  if (state.settings.companyRemember === false || !hasCompanyDetails(state.companyInfo)) return;
  if (sameCompanyDetails(state.companyInfo, state.settings.companyDefaults)) return;
  state.updateSettings({ companyDefaults: companyDefaultsOf(state.companyInfo) });
}

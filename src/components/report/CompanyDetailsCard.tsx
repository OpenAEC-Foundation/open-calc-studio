import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { rememberCompany } from '@/services/company/rememberCompany';
import { useAppStore } from '@/state/appStore';
import { CompanyFields } from '@/components/common/CompanyFields';
import {
  COMPANY_DEFAULT_FIELDS, companyDefaultsOf, companyPostal, hasCompanyDetails, withCompanyDefaults,
  type CompanyDefaults,
} from '@/services/company/companyDetails';
import { ProjectDataCard, companyIcon } from './ProjectDataCard';

/**
 * Your own company for this estimate (#197 follow-up), collapsed by default.
 * New estimates start with the company from the preferences. Changes here
 * also become that default when you leave the fields, unless "remember" is
 * switched off in Preferences > Company.
 */
export function CompanyDetailsCard() {
  const { t } = useTranslation('common');
  const companyInfo = useAppStore((s) => s.companyInfo);
  const defaults = useAppStore((s) => s.settings.companyDefaults);
  // Only what you typed here becomes the default: opening a colleague's file changes nothing.
  const edited = useRef(false);
  const remember = () => { if (edited.current) { edited.current = false; rememberCompany(); } };
  // Closing the window does not always blur the field first.
  useEffect(() => () => remember(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next: CompanyDefaults) => {
    const state = useAppStore.getState();
    const info = { ...state.companyInfo };
    for (const key of COMPANY_DEFAULT_FIELDS) info[key] = next[key] ?? '';
    state.setCompanyInfo(info);
    state.updateDocument(state.activeDocumentId, { isModified: true });
    edited.current = true;
  };
  const fillFromDefaults = () => {
    const state = useAppStore.getState();
    state.setCompanyInfo(withCompanyDefaults(state.companyInfo, defaults));
    state.updateDocument(state.activeDocumentId, { isModified: true });
  };

  const summary = [companyInfo.name?.trim(), companyPostal(companyInfo).city].filter(Boolean).join(' · ');
  return (
    <ProjectDataCard id="company" icon={companyIcon} title={t('projectInfo.yourCompany')} summary={summary} defaultOpen={false}>
      {/* Saved to the preferences on leaving the fields, not on every key. */}
      <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) remember(); }}>
        <CompanyFields value={companyDefaultsOf(companyInfo)} onChange={save} />
      </div>
      {!hasCompanyDetails(companyInfo) && defaults?.name && (
        <div className="company-card__default">
          <button type="button" className="metrics-add-btn" onClick={fillFromDefaults}>{t('projectInfo.companyFillFromDefaults')}</button>
        </div>
      )}
    </ProjectDataCard>
  );
}

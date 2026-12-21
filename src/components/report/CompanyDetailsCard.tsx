import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { CompanyFields } from '@/components/common/CompanyFields';
import {
  COMPANY_DEFAULT_FIELDS, companyDefaultsOf, companyPostal, hasCompanyDetails, sameCompanyDetails, withCompanyDefaults,
  type CompanyDefaults,
} from '@/services/company/companyDetails';
import { ProjectDataCard, companyIcon } from './ProjectDataCard';

/**
 * Your own company for this estimate (#197 follow-up), collapsed by default.
 * New estimates start with the company from the preferences; here it can be
 * changed for one estimate, or made the default for the next ones.
 */
export function CompanyDetailsCard() {
  const { t } = useTranslation('common');
  const companyInfo = useAppStore((s) => s.companyInfo);
  const defaults = useAppStore((s) => s.settings.companyDefaults);

  const save = (next: CompanyDefaults) => {
    const state = useAppStore.getState();
    const info = { ...state.companyInfo };
    for (const key of COMPANY_DEFAULT_FIELDS) info[key] = next[key] ?? '';
    state.setCompanyInfo(info);
    state.updateDocument(state.activeDocumentId, { isModified: true });
  };
  const fillFromDefaults = () => {
    const state = useAppStore.getState();
    state.setCompanyInfo(withCompanyDefaults(state.companyInfo, defaults));
    state.updateDocument(state.activeDocumentId, { isModified: true });
  };
  const makeDefault = () => useAppStore.getState().updateSettings({ companyDefaults: companyDefaultsOf(companyInfo) });

  const filled = hasCompanyDetails(companyInfo);
  const summary = [companyInfo.name?.trim(), companyPostal(companyInfo).city].filter(Boolean).join(' · ');
  return (
    <ProjectDataCard id="company" icon={companyIcon} title={t('projectInfo.yourCompany')} summary={summary} defaultOpen={false}>
      <CompanyFields value={companyDefaultsOf(companyInfo)} onChange={save} />
      <div className="company-card__default">
        {!filled && defaults?.name ? (
          <button type="button" className="metrics-add-btn" onClick={fillFromDefaults}>{t('projectInfo.companyFillFromDefaults')}</button>
        ) : filled && sameCompanyDetails(companyInfo, defaults) ? (
          <span>{t('projectInfo.companyIsDefault')}</span>
        ) : filled ? (
          <button type="button" className="metrics-add-btn" onClick={makeDefault}>{t('projectInfo.companySaveDefault')}</button>
        ) : null}
      </div>
    </ProjectDataCard>
  );
}

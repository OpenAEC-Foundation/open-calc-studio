import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { companyDefaultsOf, type CompanyDefaults } from '@/services/company/companyDetails';
import './CompanyFields.css';

/**
 * Your own company: name, address, postcode, city, phone and email. One block
 * for the preferences (default for new estimates), Project details (this
 * estimate) and the GAEB bid. Lengths follow the GAEB address (40 per line).
 */
export function CompanyFields({ value, onChange, autoFocus }: {
  value: CompanyDefaults;
  onChange: (next: CompanyDefaults) => void;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation('common');
  const id = useId();
  const field = (key: keyof CompanyDefaults, label: string, max: number, type = 'text') => (
    <div className="company-field">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <input
        id={`${id}-${key}`} type={type} value={value[key] ?? ''} maxLength={max}
        // No address autofill: the browser would also fill the project Country next to it (and ask about VAT).
        autoComplete="off"
        autoFocus={autoFocus && key === 'name'}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      />
    </div>
  );
  return (
    <div className="company-fields">
      {field('name', t('company'), 160, 'text')}
      {field('postalAddress', t('projectInfo.companyStreet'), 40, 'text')}
      <div className="company-fields__pair">
        {field('postalCode', t('projectInfo.companyPostalCode'), 20, 'text')}
        {field('postalCity', t('projectInfo.companyCity'), 40, 'text')}
      </div>
      <div className="company-fields__pair company-fields__pair--even">
        {field('phone', t('phone'), 30, 'tel')}
        {field('email', t('email'), 256, 'email')}
      </div>
    </div>
  );
}

/** The fields of a company as the form edits them (postcode apart, also for an old file). */
export const companyFormValue = companyDefaultsOf;

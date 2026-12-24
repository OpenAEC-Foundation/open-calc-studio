import React from 'react';
import { useTranslation } from 'react-i18next';

/** The arrow in front of a line of the panel: it folds out the details of that line. */
export const MoreButton: React.FC<{ open: boolean; name: string; onClick: () => void }> = ({ open, name, onClick }) => {
  const { t } = useTranslation();
  return (
    <button type="button" className={`exec-item-more${open ? ' is-open' : ''}`} aria-expanded={open} aria-label={`${t('details')}: ${name}`} title={t('details')} onClick={onClick}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
    </button>
  );
};

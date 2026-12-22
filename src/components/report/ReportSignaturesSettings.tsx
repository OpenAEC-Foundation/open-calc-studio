import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import type { ReportSignatures } from '@/types/costModel';
import { reportSignaturesOf } from '@/services/report/projectDocumentViews';

/**
 * Plaats, datum en handtekeningen onder het Resumen (#161; idee en eerste
 * versie van Juan). Staat in het eigenschappenvenster van de rapporten,
 * alleen als de Spaanse projectdocumenten in beeld zijn.
 */
export function ReportSignaturesSettings() {
  const { t } = useTranslation('ribbon');
  const schedule = useAppStore((s) => s.schedule);
  const sig = reportSignaturesOf(schedule);
  const update = (patch: Partial<ReportSignatures>) => {
    const state = useAppStore.getState();
    state.setSchedule({ reportSignatures: { ...reportSignaturesOf(state.schedule), ...patch } });
    state.updateDocument(state.activeDocumentId, { isModified: true });
  };
  const inputStyle = { flex: 1, minWidth: 0, padding: '2px 6px', fontSize: 11 };
  const row = (key: 'placeDate' | 'prepared' | 'approved' | 'client', label: string, field: ReactNode) => (
    <div className="rapport-props-row" style={{ alignItems: 'center', paddingLeft: 12 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 130, fontSize: 12 }}>
        <input type="checkbox" checked={sig[key]} onChange={() => update({ [key]: !sig[key] })} />
        {label}
      </label>
      {field}
    </div>
  );

  return (
    <div role="group" aria-labelledby="rapport-props-signatures" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="rapport-props-row" title={t('rapportage.propSignaturesHelp')}>
        <span><strong id="rapport-props-signatures">{t('rapportage.propSignatures')}</strong></span>
      </div>
      {row('placeDate', t('rapportage.propPlaceDate'),
        <input className="prop-input" style={inputStyle} value={sig.place} disabled={!sig.placeDate}
          aria-label={t('rapportage.propPlace')} placeholder={t('rapportage.propPlace')}
          onChange={(e) => update({ place: e.target.value })} />)}
      {row('prepared', t('rapportage.propPrepared'),
        <input className="prop-input" style={inputStyle} value={sig.preparedBy} disabled={!sig.prepared}
          aria-label={t('rapportage.propPrepared')} placeholder={schedule.author || t('rapportage.propName')}
          onChange={(e) => update({ preparedBy: e.target.value })} />)}
      {row('approved', t('rapportage.propApproved'),
        <input className="prop-input" style={inputStyle} value={sig.approvedBy} disabled={!sig.approved}
          aria-label={t('rapportage.propApproved')} placeholder={t('rapportage.propName')}
          onChange={(e) => update({ approvedBy: e.target.value })} />)}
      {row('client', t('rapportage.propClient'),
        <span style={{ flex: 1, fontSize: 11, color: 'var(--theme-text-secondary)' }}>{schedule.client}</span>)}
    </div>
  );
}

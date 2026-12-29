import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { useFileOperations } from '@/hooks/useFileOperations';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { contractSummary } from '@/services/execution/contractChanges';
import { uiText } from '@/i18n/uiText';
import { workspaceTitle, WorkspaceIcon } from './WorkspaceNavigation';
import { useMoney } from '@/hooks/useMoney';
import { useVariantItems } from '@/hooks/useVariantItems';

export function WorkspaceHeader() {
  const { t } = useTranslation();
  const schedule = useAppStore(s => s.schedule);
  const items = useVariantItems();
  const active = useAppStore(s => s.activeContentTab);
  const doc = useAppStore(s => s.documents.find(d => d.id === s.activeDocumentId));
  const { saveFile } = useFileOperations();
  const money = useMoney({ keepZero: true });
  const total = useMemo(() => {
    const breakdown = getStaartBreakdown(items);
    return breakdown.aanneemsom + breakdown.afronding;
  }, [items]);
  // With extra or omitted work the sum of the contract, as in the status bar: the estimate also holds work the client did not agree to (#46).
  const agreed = useMemo(() => contractSummary(items, schedule), [items, schedule]);
  const formatted = money(agreed ? agreed.after : total);
  return <header className="workspace-header">
    <div className="workspace-heading">
      <div className="workspace-breadcrumb"><span>{schedule.projectNumber || t('appName')}</span><span aria-hidden="true">/</span><span>{workspaceTitle(active)}</span></div>
      <h1 className="oa-heading oa-heading--page" title={schedule.projectName || doc?.fileName}>{schedule.projectName || doc?.fileName}</h1>
      <span className="workspace-document-status"><span className={`workspace-status-dot${doc?.isModified ? ' is-modified' : ''}`} /><span>{doc?.isModified ? uiText('shell.unsaved', 'Unsaved changes') : doc?.filePath || doc?.hostFile ? uiText('shell.saved', 'Saved') : uiText('shell.local', 'Local document')}</span></span>
    </div>
    <div className="workspace-total"><span className="oa-mono-label">{agreed ? t('execution.contractSumAfterExclVat') : uiText('shell.total', 'Estimate · excl. VAT')}</span><strong className="oa-number">{formatted}</strong></div>
    <button className="oa-button oa-button--primary workspace-save" onClick={() => void saveFile()}><WorkspaceIcon path="M5 3h12l4 4v14H3V3zM7 3v6h10V3M7 21v-8h10v8" />{t('save')}</button>
  </header>;
}

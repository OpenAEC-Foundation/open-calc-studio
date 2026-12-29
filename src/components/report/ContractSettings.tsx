import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { currencySymbol, formatCurrency, formatNumberForEdit, getNumberLocale, parseLocaleNumber, safeCurrency } from '@/utils/formatting';
import { readExecution } from '@/services/execution/executionStatement';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { parseLocalIsoDate } from '@/utils/localDate';
import { hasContractInfo, readContractInfo } from '@/services/contract/contractInfo';
import type { ContractInfo } from '@/types/costModel';
import { ProjectDataCard, contractIcon } from './ProjectDataCard';

/**
 * Contract block in the project data dialog (issue #46, step 1): contractor,
 * contract sum, retention and advance payment. Later payment certificates
 * build on these values.
 */

/** Number field that only commits on blur/Enter; unreadable input keeps the old value. */
const NumberField: React.FC<{
  id: string;
  value: number | null;
  onCommit: (v: number | null) => void;
  placeholder?: string;
  describedBy?: string;
  min?: number;
  max?: number;
  /** Value stored when the field is cleared. */
  emptyAs?: number | null;
}> = ({ id, value, onCommit, placeholder, describedBy, min, max, emptyAs = null }) => {
  const [text, setText] = useState(() => formatNumberForEdit(value));
  // Follow changes from elsewhere (MCP, opening another file).
  useEffect(() => { setText(formatNumberForEdit(value)); }, [value]);
  const commit = () => {
    // Tabbing through the dialog must not mark the document as modified.
    const apply = (next: number | null) => { if (next !== value) onCommit(next); };
    if (!text.trim()) { setText(formatNumberForEdit(emptyAs)); apply(emptyAs); return; }
    const n = parseLocaleNumber(text);
    if (n === null) { setText(formatNumberForEdit(value)); return; }
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    // Show what is stored, also when clamping leaves the value unchanged.
    setText(formatNumberForEdit(clamped));
    // Zero shows as an empty field, so it is stored as one too.
    apply(clamped === 0 ? emptyAs : clamped);
  };
  return (
    <input
      id={id}
      className="prop-input"
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      aria-describedby={describedBy}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
    />
  );
};

export const ContractSettings: React.FC<{
  /** A dialog of its own, opened from the payment certificate: then there is nothing to fold. */
  atSigning?: boolean;
}> = ({ atSigning = false }) => {
  const { t } = useTranslation();
  const schedule = useAppStore(s => s.schedule);
  const items = useAppStore(s => s.items);
  const contract = readContractInfo(schedule.contract);
  const currency = safeCurrency(schedule.currency);
  const symbol = currencySymbol(currency);
  // The chosen variant only, like the grid and the reports.
  const estimateExcl = estimateTotals(variantCalculatedItems(items, schedule)).excl;
  // Once the contract is laid down the sum of that day counts, whatever the estimate comes to since (#46).
  const laid = readExecution(schedule.execution).baseline;
  const sumWhenEmpty = formatCurrency(laid ? laid.contractSum : estimateExcl, currency);

  const update = (patch: Partial<ContractInfo>) => {
    const state = useAppStore.getState();
    const next = readContractInfo({ ...readContractInfo(state.schedule.contract), ...patch });
    state.setSchedule({ contract: next });
    state.updateDocument(state.activeDocumentId, { isModified: true });
  };

  const filledIn = [contract.contractor, contract.contractNumber].filter(v => v.trim()).join(' · ');
  const field = (id: string, label: string, control: React.ReactNode) => (
    <div>
      <label className="prop-label" htmlFor={id}>{label}</label>
      {control}
    </div>
  );

  const fields = (
    <>
      <p className="contract-settings__intro">{t('contract.intro')}</p>
      <div className="contract-settings__grid">
        {field('contract-contractor', t('contract.contractor'),
          <input id="contract-contractor" className="prop-input" value={contract.contractor} onChange={(e) => update({ contractor: e.target.value })} />)}
        {field('contract-number', t('contract.contractNumber'),
          <input id="contract-number" className="prop-input" value={contract.contractNumber} onChange={(e) => update({ contractNumber: e.target.value })} />)}
        {field('contract-date', t('contract.contractDate'),
          <input id="contract-date" className="prop-input" type="date" value={contract.contractDate ?? ''} onChange={(e) => update({ contractDate: e.target.value || undefined })} />)}
        {field('contract-retention', t('contract.retention'),
          <NumberField id="contract-retention" value={contract.retentionPercent} placeholder="0" min={0} max={100} emptyAs={0} onCommit={(v) => update({ retentionPercent: v ?? 0 })} />)}
        {field('contract-sum', t('contract.contractSum', { symbol }),
          <NumberField id="contract-sum" value={contract.contractSum} placeholder={sumWhenEmpty} describedBy="contract-sum-help" min={0} onCommit={(v) => update({ contractSum: v })} />)}
        {field('contract-advance', t('contract.advance', { symbol }),
          <NumberField id="contract-advance" value={contract.advancePayment} placeholder="0" min={0} emptyAs={0} onCommit={(v) => update({ advancePayment: v ?? 0 })} />)}
        <div id="contract-sum-help" className="contract-settings__note">
          {laid
            ? t('execution.baselineSet', { date: new Intl.DateTimeFormat(getNumberLocale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(parseLocalIsoDate(laid.date)!), amount: `${symbol} ${sumWhenEmpty}` })
            : t('contract.contractSumHelp', { amount: `${symbol} ${sumWhenEmpty}` })}
        </div>
      </div>
      {/* Who signs the payment certificate, and whether it gets boxes to sign. */}
      <h4 className="contract-settings__sub" ref={(heading) => { if (atSigning) heading?.scrollIntoView?.({ block: 'nearest' }); }}>{t('contract.signing')}</h4>
      <div className="contract-settings__grid">
        {field('contract-sign-contractor', t('contract.signContractor'),
          <input id="contract-sign-contractor" className="prop-input" value={contract.signContractor ?? ''} onChange={(e) => update({ signContractor: e.target.value })} />)}
        {field('contract-sign-client', t('contract.signClient'),
          <input id="contract-sign-client" className="prop-input" value={contract.signClient ?? ''} onChange={(e) => update({ signClient: e.target.value })} />)}
        {field('contract-sign-place', t('contract.signPlace'),
          <input id="contract-sign-place" className="prop-input" value={contract.signPlace ?? ''} onChange={(e) => update({ signPlace: e.target.value })} />)}
        <label className="contract-settings__check">
          <input type="checkbox" checked={!!contract.signBoxes} onChange={(e) => update({ signBoxes: e.target.checked })} />
          {t('contract.signBoxes')}
        </label>
      </div>
    </>
  );
  if (atSigning) return <div className="contract-settings contract-settings--dialog">{fields}</div>;
  return (
    // Collapsed until something is entered: most estimates have no contract (yet).
    <ProjectDataCard id="contract" className="contract-settings" icon={contractIcon} title={t('contract.title')} summary={filledIn} defaultOpen={hasContractInfo(schedule.contract)}>
      {fields}
    </ProjectDataCard>
  );
};

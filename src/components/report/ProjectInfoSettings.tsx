import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { currencySymbol, formatCurrency, formatCurrencyKeepZero, formatNumber, formatNumberForEdit, parseLocaleNumber, safeCurrency } from '@/utils/formatting';
import { currencyOptions } from '@/utils/currencies';
import { CurrencyPicker } from './CurrencyPicker';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { ContractSettings } from './ContractSettings';
import { CompanyDetailsCard } from './CompanyDetailsCard';
import { MeasurementSettings } from './MeasurementSettings';
import { ProjectDataCard, figuresIcon, projectIcon } from './ProjectDataCard';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { createDefaultProjectProperties } from '@/types/costModel';
import { countryName, countryPickerOptions, filterCountryOptions } from '@/utils/countries';
import { taxDefaultsOf } from '@/data/country-defaults';
import { chooseProjectCountry, projectCountryOf } from '@/services/project/projectCountry';

/**
 * Projectgegevens (naam/nummer/opdrachtgever/rapportdatum) + projectkengetallen.
 * Zelfstandig (leest/schrijft de store) zodat het in een dialoog vanaf het lint
 * getoond kan worden. Voorheen stond dit bovenaan het eigenschappen-paneel.
 */

const EditableNumberCell: React.FC<{ value: number | null; onChange: (v: number | null) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } }, [editing]);
  // Onleesbare invoer ("120 m2") laat de oude waarde staan: sinds de strikte
  // getallezer (knownbug 18) zou die anders leeg worden. Leeg blijft leeg.
  const commit = () => { setEditing(false); const n = parseLocaleNumber(text); if (n !== null || !text.trim()) onChange(n); };
  if (editing) {
    return (
      <input ref={inputRef} className="prop-input" style={{ padding: '2px 4px', fontSize: 11, width: '100%' }}
        value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }}
        placeholder={placeholder} />
    );
  }
  return (
    <div onClick={() => { setText(value != null ? formatNumberForEdit(value) || '0' : ''); setEditing(true); }}
      style={{ cursor: 'pointer', padding: '2px 4px', minHeight: 18, color: value != null ? 'var(--theme-editable-text, var(--theme-text))' : 'var(--theme-text-secondary)', borderBottom: '1px dashed var(--theme-border)' }}>
      {value != null ? formatNumber(value) : (placeholder ?? '-')}
    </div>
  );
};

const EditableTextCell: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } }, [editing]);
  if (editing) {
    return (
      <input ref={inputRef} className="prop-input" style={{ padding: '2px 4px', fontSize: 11, width: '100%' }}
        value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { setEditing(false); onChange(text); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { setEditing(false); onChange(text); } if (e.key === 'Escape') setEditing(false); }}
        placeholder={placeholder} />
    );
  }
  return (
    <div onClick={() => { setText(value); setEditing(true); }}
      style={{ cursor: 'pointer', padding: '2px 4px', minHeight: 18, color: value ? 'var(--theme-editable-text, var(--theme-text))' : 'var(--theme-text-secondary)', borderBottom: '1px dashed var(--theme-border)' }}>
      {value || (placeholder ?? '-')}
    </div>
  );
};

export const ProjectInfoSettings: React.FC = () => {
  const { t, i18n } = useTranslation();
  const schedule = useAppStore(s => s.schedule);
  const setSchedule = (patch: Partial<typeof schedule>) => { const state = useAppStore.getState(); state.setSchedule(patch); state.updateDocument(state.activeDocumentId, { isModified: true }); };
  const items = useAppStore(s => s.items);
  const pushHistory = useAppStore(s => s.pushHistory);
  /** Valuta wisselen: één undo-stap, en niets omrekenen. */
  const changeCurrency = (next: string) => {
    const previous = safeCurrency(schedule.currency);
    if (next === previous) return;
    pushHistory(items, t('projectInfo.currency'), undefined, { currency: previous });
    setSchedule({ currency: next });
  };
  // ±160 valutanamen (app-taal en Engels, om in te zoeken) opzoeken kost tijd:
  // alleen opnieuw bij een andere valuta of taal.
  const options = useMemo(() => currencyOptions(safeCurrency(schedule.currency), i18n.language), [schedule.currency, i18n.language]);
  // Country (#115): one list, by name in the app language.
  const country = projectCountryOf(schedule);
  const countries = useMemo(() => countryPickerOptions(country ?? '', i18n.language, t('projectInfo.countryNone')), [country, i18n.language, t]);
  const countryTexts = useMemo(() => ({ search: t('projectInfo.countrySearch'), noMatch: t('projectInfo.countryNoMatch'), list: t('projectInfo.country') }), [t]);
  const updateProjectProperty = useAppStore(s => s.updateProjectProperty);
  const addProjectProperty = useAppStore(s => s.addProjectProperty);
  const removeProjectProperty = useAppStore(s => s.removeProjectProperty);

  const projectProperties = schedule.projectProperties ?? createDefaultProjectProperties();
  // The chosen variant only, like the grid and the reports (not the sum of all variants).
  const staart = estimateTotals(variantCalculatedItems(items, schedule));
  const totalExcl = staart.excl;
  const totalIncl = staart.incl;

  const currency = safeCurrency(schedule.currency);
  // A total next to its currency sign: 0 is "€ 0,00", not a bare "€".
  const money = (v: number) => `${currencySymbol(currency)} ${formatCurrencyKeepZero(v, currency)}`;
  const figuresSummary = projectProperties.filter(p => p.value != null && p.value > 0).map(p => `${p.name} ${formatNumber(p.value)} ${p.unit}`.trim()).join(' · ');

  return (
    <div className="project-data">
      <div className="pd-totals">
        <div className="pd-total">
          <span className="pd-total__label">{t('totalExclVat')}</span>
          <span className="pd-total__amount">{money(totalExcl)}</span>
        </div>
        <div className="pd-total">
          <span className="pd-total__label">{t('totalInclVat')}</span>
          <span className="pd-total__amount">{money(totalIncl)}</span>
        </div>
      </div>

      {/* Name, client and country are what everyone comes here for (and what the
          first tutorial asks for): this card is open each time the dialog opens. */}
      <ProjectDataCard id="project" icon={projectIcon} title={t('project')} defaultOpen remember={false}>
        <div style={{ marginBottom: 10 }}>
          <label className="prop-label" htmlFor="pd-project-name">{t('projectName')}</label>
          <input id="pd-project-name" className="prop-input" value={schedule.projectName} onChange={(e) => setSchedule({ projectName: e.target.value })} placeholder={t('projectName')} />
        </div>
        <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
          <div style={{ flex: 1 }}>
            <div className="prop-label">{t('projectNumber')}</div>
            <input className="prop-input" value={schedule.projectNumber} onChange={(e) => setSchedule({ projectNumber: e.target.value })} placeholder={t('projectNumber')} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="prop-label">{t('projectInfo.reportDate')}</div>
            <input className="prop-input" type="date" value={schedule.reportDate ?? ''} onChange={(e) => setSchedule({ reportDate: e.target.value || undefined })} />
          </div>
        </div>
        <div>
          <div className="prop-label">{t('client')}</div>
          <input className="prop-input" value={schedule.client} onChange={(e) => setSchedule({ client: e.target.value })} placeholder={t('client')} />
        </div>
        <div style={{ marginTop: 10 }}>
          <label className="prop-label" htmlFor="project-country">{t('projectInfo.country')}</label>
          {/* Typeable like the currency: a country is chosen only on Enter or a click, not on every typed letter. */}
          <CurrencyPicker id="project-country" value={country ?? ''} options={countries} onChange={(code) => chooseProjectCountry(code)} title={`${t('projectInfo.countryHelp')} ${t('projectInfo.countryMarkupsHelp')}`} describedBy={country && !taxDefaultsOf(country) ? 'project-country-help' : undefined} texts={countryTexts} shortList={false} filter={filterCountryOptions} />
          {/* Only the warning stays visible; the general explanation is the field's hover text. */}
          {country && !taxDefaultsOf(country) && (
            <div id="project-country-help" style={{ marginTop: 4, color: 'var(--theme-text-secondary)', fontSize: 11 }}>
              {t('projectInfo.countryNoTax', { country: countryName(country, i18n.language) })}
            </div>
          )}
        </div>
        <div style={{ marginTop: 10 }}>
          <label className="prop-label" htmlFor="project-currency">{t('projectInfo.currency')}</label>
          <CurrencyPicker id="project-currency" value={safeCurrency(schedule.currency)} options={options} onChange={changeCurrency} describedBy={schedule.budgetExchange ? 'project-currency-warning' : undefined} title={t('projectInfo.currencyHelp')} />
          {schedule.budgetExchange && (
            // Terug-exporteren naar het bronbestand weigert een andere valuta (xmlBudget.ts).
            <div id="project-currency-warning" role="note" style={{ marginTop: 6, paddingLeft: 6, borderLeft: '3px solid var(--theme-accent)', color: 'var(--theme-text)', fontSize: 11 }}>
              {t('projectInfo.currencyExchangeWarning', { format: schedule.budgetExchange.format.toUpperCase(), currency: safeCurrency(schedule.budgetExchange.scheduleSnapshot?.currency) })}
            </div>
          )}
        </div>
      </ProjectDataCard>

      <ContractSettings />

      <CompanyDetailsCard />

      <MeasurementSettings />

      <ProjectDataCard id="figures" icon={figuresIcon} title={t('projectInfo.keyFigures')} summary={figuresSummary} defaultOpen={!!figuresSummary}>
        <table className="project-metrics-table">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>{t('projectInfo.property')}</th>
              <th style={{ textAlign: 'right', width: 70 }}>{t('projectInfo.value')}</th>
              <th style={{ textAlign: 'center', width: 40 }}>{t('projectInfo.unitShort')}</th>
              <th style={{ textAlign: 'right', width: 68 }}>{t('projectInfo.perUnitExcl', { symbol: currencySymbol(schedule.currency) })}</th>
              <th style={{ textAlign: 'right', width: 68 }}>{t('projectInfo.perUnitIncl', { symbol: currencySymbol(schedule.currency) })}</th>
              <th style={{ width: 24 }}></th>
            </tr>
          </thead>
          <tbody>
            {projectProperties.map((prop) => {
              const hasVal = prop.value != null && prop.value > 0;
              const perExcl = hasVal && totalExcl > 0 ? totalExcl / prop.value! : null;
              const perIncl = hasVal && totalIncl > 0 ? totalIncl / prop.value! : null;
              return (
                <tr key={prop.id}>
                  <td>{prop.isDefault ? <span>{prop.name}</span> : <EditableTextCell value={prop.name} onChange={(v) => updateProjectProperty(prop.id, 'name', v)} placeholder={t('projectInfo.namePlaceholder')} />}</td>
                  <td style={{ textAlign: 'right' }}><EditableNumberCell value={prop.value} onChange={(v) => updateProjectProperty(prop.id, 'value', v)} placeholder="0" /></td>
                  <td style={{ textAlign: 'center', color: 'var(--theme-text-secondary)' }}>{prop.isDefault ? prop.unit : <EditableTextCell value={prop.unit} onChange={(v) => updateProjectProperty(prop.id, 'unit', v)} placeholder={t('projectInfo.unitPlaceholder')} />}</td>
                  <td style={{ textAlign: 'right', color: 'var(--theme-text-secondary)' }}>{perExcl != null ? formatCurrency(perExcl) : '-'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 500 }}>{perIncl != null ? formatCurrency(perIncl) : '-'}</td>
                  <td style={{ textAlign: 'center' }}>
                    {!prop.isDefault && (
                      <button className="metrics-delete-btn" onClick={() => removeProjectProperty(prop.id)} title={t('delete')}>
                        <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M12.78 4.28a.75.75 0 00-1.06-1.06L8 6.94 4.28 3.22a.75.75 0 00-1.06 1.06L6.94 8l-3.72 3.72a.75.75 0 101.06 1.06L8 9.06l3.72 3.72a.75.75 0 101.06-1.06L9.06 8l3.72-3.72z" /></svg>
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button className="metrics-add-btn" onClick={addProjectProperty} title={t('projectInfo.addKeyFigure')}>+ {t('projectInfo.addKeyFigure')}</button>
      </ProjectDataCard>
    </div>
  );
};

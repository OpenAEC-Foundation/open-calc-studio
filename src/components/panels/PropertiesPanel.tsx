import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { formatCurrency, formatNumber } from '@/utils/formatting';
import { isFooterRow } from '@/services/grid/gridRows';
import { regelParts } from '@/services/calculation/regelParts';
import { useVariantItems } from '@/hooks/useVariantItems';
import { formatUnit } from '@/i18n/formatUnit';
import { BranchTreeEditor } from './BranchTreeEditor';
import type { CostItem, FieldChange } from '@/types/costModel';
import './panels.css';
import { QuantityOriginCard } from '@/components/common/QuantityOriginCard';
import { PriceOriginCard } from '@/components/common/PriceOriginCard';


// OpenAEC section label style (JetBrains Mono, uppercase, amber on light)
const sectionStyle: React.CSSProperties = {
  fontFamily: 'JetBrains Mono, monospace',
  fontSize: 11,
  fontWeight: 500,
  color: 'var(--theme-accent)',
  textTransform: 'uppercase',
  letterSpacing: '0.1em',
  marginTop: 20,
  marginBottom: 10,
  paddingBottom: 6,
  borderBottom: '1px solid var(--theme-border)',
};

// ── Wijzigingshistorie ──

const FIELD_KEYS = new Set([
  'code', 'description', 'unit', 'quantity', 'materialPrice', 'laborPrice', 'notes',
  'normQuantity', 'normFactor', 'normDivisor', 'normUnitPrice', 'resourceType',
  'tariefGroep', 'labourRate', 'verrekenbaar', 'staartPercentage', 'nr',
]);

const fmtHistVal = (v: string | number | boolean | null): string => {
  if (v === null || v === '') return '—';
  if (typeof v === 'number') return formatNumber(v);
  return String(v);
};

const fmtHistDate = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('nl-NL', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
};

/** Toont de wijzigingshistorie van de geselecteerde regel: wat, oud→nieuw, wanneer, wie. */
const ItemHistoryView: React.FC<{ history?: FieldChange[] }> = ({ history }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const fieldLabel = (f: string) => (FIELD_KEYS.has(f) ? t(`propertiesPanel.fields.${f}`) : f);
  // Eenheden staan als code in de historie ('uur', 'st'); toon ze vertaald.
  const fmtVal = (field: string, v: string | number | boolean | null): string =>
    field === 'unit' && typeof v === 'string' && v !== '' ? formatUnit(v, t) : fmtHistVal(v);

  if (!history || history.length === 0) {
    return (
      <>
        <div style={sectionStyle}>{t('propertiesPanel.history')}</div>
        <div style={{ color: 'var(--theme-text-secondary)', fontStyle: 'italic' }}>
          {t('propertiesPanel.historyEmpty')}
        </div>
      </>
    );
  }

  const entries = [...history].reverse(); // nieuwste bovenaan
  return (
    <>
      <div
        style={{ ...sectionStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{t('propertiesPanel.historyCount', { count: history.length })}</span>
        <span style={{ fontSize: 10 }}>{open ? '▾' : '▸'}</span>
      </div>
      {open && (
        <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {entries.map((e, i) => (
            <div
              key={`${e.timestamp}-${i}`}
              style={{ borderLeft: '2px solid var(--theme-accent)', paddingLeft: 8, paddingTop: 1, paddingBottom: 3 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontWeight: 600 }}>{fieldLabel(e.field)}</span>
                <span style={{ color: 'var(--theme-text-secondary)', whiteSpace: 'nowrap' }}>{fmtHistDate(e.timestamp)}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ textDecoration: 'line-through', color: 'var(--theme-text-secondary)' }}>{fmtVal(e.field, e.oldValue)}</span>
                <span style={{ color: 'var(--theme-text-secondary)' }}>→</span>
                <span style={{ color: 'var(--theme-editable-text, var(--theme-text))', fontWeight: 500 }}>{fmtVal(e.field, e.newValue)}</span>
              </div>
              <div style={{ color: 'var(--theme-text-secondary)', fontSize: 10 }}>
                <span title={t('propertiesPanel.windowsUser')}>👤 {e.user}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};

export const PropertiesPanel: React.FC = () => {
  const { t } = useTranslation();
  const notesId = useId();
  const {
    activeRow, activeItemId, items, getGridRows, updateItem,
  } = useAppStoreFields(
    'activeRow', 'activeItemId', 'items', 'getGridRows', 'updateItem',
    // Voor getGridRows() hieronder.
    'gridView', 'schedule',
  );
  // Identiteit vóór index: activeItemId hoort gegarandeerd bij de
  // geselecteerde grid-rij. De rij-index alleen als fallback (bv. vlak na
  // laden), en dan via de gerenderde rijenlijst — een index in
  // getVisibleItems() wijst een ander item aan zodra er footerrijen zijn.
  // Eerst uit de gekozen variant: dan is het totaal dat van het raster (#277).
  const scopedItems = useVariantItems();
  const isActive = (i: CostItem) => i.id === activeItemId;
  const fromId = activeItemId ? scopedItems.find(isActive) ?? items.find(isActive) : undefined;
  const rowItem = fromId ? undefined : getGridRows()[activeRow];
  const item = fromId ?? (rowItem && !isFooterRow(rowItem.id) ? rowItem : undefined);
  // Notities: één undo-stap per bewerking, vastgelegd bij de eerste wijziging
  // na focus (knownbug 45; zoals de wizard). Zonder stap wiste Ctrl+Z ze.
  const notesEditStarted = useRef(false);
  const changeNotes = (id: string, value: string) => {
    if (!notesEditStarted.current) {
      const current = useAppStore.getState();
      current.pushHistory(current.items, t('notes'));
      notesEditStarted.current = true;
    }
    updateItem(id, 'notes', value);
  };

  return (
    <div style={{ padding: 12, fontSize: 11 }}>
      {/* Projectinformatie + kengetallen staan niet meer hier — die zitten in
          Begroting → Projectgegevens (lint-knop met dialoog). */}

      {item && (
        <>
          <div style={sectionStyle}>{t('selectedItem')}</div>
          <div style={{ marginBottom: 8 }}>
            <div className="prop-label">{t('selectedItem')}</div>
            <div className="prop-value" style={{ fontWeight: 600 }}>{item.description || t('noDescription')}</div>
          </div>
          <div style={{ marginBottom: 8 }}>
            <div className="prop-label">{t('type')}</div>
            {(() => {
              const typeInfo: Record<string, { label: string; bg: string; fg: string }> = {
                chapter: { label: t('propertiesPanel.types.chapter'), bg: 'rgba(22,163,74,0.15)', fg: '#16a34a' },
                begrotingspost: { label: t('propertiesPanel.types.begrotingspost'), bg: 'rgba(59,130,246,0.15)', fg: '#3b82f6' },
                bewakingspost: { label: t('propertiesPanel.types.bewakingspost'), bg: 'rgba(217,119,6,0.15)', fg: '#d97706' },
                regel: { label: t('propertiesPanel.types.regel'), bg: 'rgba(120,120,128,0.15)', fg: 'var(--theme-text-secondary)' },
                tekstregel: { label: t('propertiesPanel.types.tekstregel'), bg: 'rgba(120,120,128,0.12)', fg: 'var(--theme-text-secondary)' },
                witregel: { label: t('propertiesPanel.types.witregel'), bg: 'rgba(120,120,128,0.12)', fg: 'var(--theme-text-secondary)' },
              };
              const info = item.rowType.startsWith('staart_')
                ? { label: t('propertiesPanel.types.staart'), bg: 'rgba(120,120,128,0.12)', fg: 'var(--theme-text-secondary)' }
                : typeInfo[item.rowType] ?? { label: item.rowType, bg: 'rgba(120,120,128,0.12)', fg: 'var(--theme-text-secondary)' };
              return (
                <span style={{
                  display: 'inline-block', padding: '2px 10px', borderRadius: 9999,
                  background: info.bg, color: info.fg, fontSize: 11, fontWeight: 600,
                }}>{info.label}</span>
              );
            })()}
          </div>
          <div style={{ marginBottom: 8 }}>
            <div className="prop-label">{t('code')}</div>
            <div className="prop-value">{item.code || '-'}</div>
          </div>
          <div style={{ marginBottom: 8 }}>
            <label className="prop-label" htmlFor={notesId} style={{ display: 'block' }}>{t('notes')}</label>
            <textarea
              id={notesId}
              className="prop-textarea"
              value={item.notes}
              onFocus={() => { notesEditStarted.current = false; }}
              onChange={(e) => changeNotes(item.id, e.target.value)}
              placeholder={t('notesPlaceholder')}
            />
          </div>
          <div style={{ marginBottom: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <div className="prop-label">{t('unitPrice')}</div>
              {/* Bij een regel bewaart `unitPrice` het regelbedrag, niet de prijs per eenheid. */}
              <div className="prop-value">{formatCurrency(item.rowType === 'regel' ? regelParts(item).costPerUnit : item.unitPrice)}</div>
            </div>
            <div>
              <div className="prop-label">{t('total')}</div>
              <div className="prop-value" style={{ fontWeight: 600 }}>{formatCurrency(item.total)}</div>
            </div>
          </div>

          <ItemHistoryView history={item.history} />
          {!item.rowType.startsWith('staart_') && <QuantityOriginCard key={item.id} item={item} />}
          <PriceOriginCard item={item} />
        </>
      )}

      {/* Bedrijfsgegevens + Logo's staan niet meer hier — bedrijfsgegevens in
          Bestand → Bedrijfsgegevens, logo's in Rapportage → Logo's. */}

      {/* ── Begrotingsvarianten (in-/uitschakelen via Begroting → Varianten) ── */}
      <div style={sectionStyle}>{t('propertiesPanel.budgetVariants')}</div>
      <BranchTreeEditor />
    </div>
  );
};

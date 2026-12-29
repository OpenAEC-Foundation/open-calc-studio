import { contractDocument } from '@/services/execution/contractChanges';
import './report.css';
import React, { useMemo, useRef, useState, useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { measurementSheetFor, projectDocumentFor, reportRequestItems, reportRequestSchedule } from '@/services/print/reportRequest';
import { progressReportFor, progressReportTermId } from '@/services/print/progressReportRequest';
import { paymentCertificateFor } from '@/services/print/paymentCertificateRequest';
import { readExecution, termNumbers } from '@/services/execution/executionStatement';
import { orderListSources } from '@/services/print/orderListRequest';
import { orderSuppliers } from '@/services/report/orderList';
import { listOwnLibraries, subscribeOwnLibraries } from '@/services/pricing/ownLibraries';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { getReportRequestLocale } from '@/i18n/reportI18n';
import ProgressModal from '@/components/common/ProgressModal';

/** Get Tauri invoke function */
async function getTauriInvoke(): Promise<((cmd: string, args?: any) => Promise<any>) | null> {
  try {
    if (!(window as any).__TAURI_INTERNALS__) return null;
    const mod = await import('@tauri-apps/api/core');
    return mod.invoke;
  } catch {
    return null;
  }
}

/**
 * The report that is being made now, also after leaving this tab. Rust cannot
 * stop halfway, so the next report starts when this one is ready.
 */
let rendering: Promise<void> | undefined;

/** Value of "all suppliers" in the list; no price list has it, because an id never starts with a control character. */
const ALL_SUPPLIERS = '\u0001';

export const ReportPreview: React.FC = () => {
  const { t, i18n } = useTranslation();
  // Rapporttaal (instelling) — bij "auto" volgt hij i18n.language; beide
  // horen in de afhankelijkheden zodat de preview meewisselt.
  const reportLocale = useAppStore((s) => s.settings.reportLocale);
  const {
    schedule, items, reportView, reportShowQuantities, toggleReportShowQuantities, companyInfo,
    pageOrientation, pageSize, includeCover, includeSummary, setSchedule,
    reportTermId, setReportTermId, reportProgressAtContract, setReportProgressAtContract,
    reportOrderSupplier, setReportOrderSupplier, reportOrderPrices, setReportOrderPrices,
  } = useAppStoreFields(
    'schedule', 'items', 'reportView', 'reportShowQuantities', 'toggleReportShowQuantities',
    'companyInfo', 'pageOrientation', 'pageSize', 'includeCover', 'includeSummary', 'setSchedule',
    'reportTermId', 'setReportTermId', 'reportProgressAtContract', 'setReportProgressAtContract',
    'reportOrderSupplier', 'setReportOrderSupplier', 'reportOrderPrices', 'setReportOrderPrices',
  );
  // The report "Stand van het werk" and the payment certificate are about one term: the chosen one, or the latest.
  const execution = useMemo(() => readExecution(schedule.execution), [schedule.execution]);
  const numbers = useMemo(() => termNumbers(execution), [execution]);
  const progressTermId = progressReportTermId(schedule, reportTermId);

  // The order list (#347) names its suppliers after the price lists on this computer.
  const priceLists = useSyncExternalStore(subscribeOwnLibraries, listOwnLibraries);
  const suppliers = useMemo(
    () => (reportView === 'orderList' ? orderSuppliers(contractDocument(reportView, variantCalculatedItems(items, schedule), schedule).items, orderListSources(), false, i18n.language) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the names come from priceLists
    [reportView, items, schedule, priceLists, i18n.language],
  );

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const prevUrlRef = useRef<string | null>(null);
  const generationIdRef = useRef(0);

  // Ctrl+scroll zoom (non-passive listener)
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -10 : 10;
        setZoom(z => Math.max(30, Math.min(300, z + delta)));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleCancel = () => {
    generationIdRef.current += 1;
    setLoading(false);
  };

  // Generate PDF via Tauri backend (debounced)
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      const thisId = ++generationIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const invoke = await getTauriInvoke();
        if (!invoke) {
          setError(t('report.desktopRequired'));
          setLoading(false);
          return;
        }

        // Alle regels van de gekozen variant, met totalen over die variant
        // (zoals grid en statusbalk). Rust toont bij "alleen hoofdstuktotalen"
        // alleen de hoofdstukken, maar rekent de staart over alle regels.
        const { items: reportItems, changes } = contractDocument(reportView, variantCalculatedItems(items, schedule), schedule);
        const request = {
          schedule: reportRequestSchedule(schedule),
          items: reportRequestItems(reportItems),
          reportView,
          measurementSheet: measurementSheetFor(reportView, reportItems, schedule),
          progressReport: progressReportFor(reportView, reportItems, schedule),
          paymentCertificate: paymentCertificateFor(reportView, reportItems, schedule),
          contractChanges: changes,
          projectDocument: await projectDocumentFor(reportView, reportItems, schedule, changes),
          pageSize,
          pageOrientation,
          showHoeveelheid: reportShowQuantities,
          companyInfo: companyInfo || null,
          includeCover,
          includeSummary,
          // Teksten en notatie in de rapporttaal; Rust valt terug op Nederlands.
          ...(await getReportRequestLocale(undefined, schedule.currency, schedule.country ?? null)),
        };

        // IBIS-stijl en de directiebegroting delen de IBIS Typst-generator
        // (dezelfde tabel; de directiebegroting is een stijlvariant).
        const previewCommand = (reportView === 'ibis' || reportView === 'directie') ? 'generate_ibis_preview' : 'generate_pdf_preview';

        // One report at a time: of the changes made meanwhile only the last one is still wanted.
        await rendering;
        if (thisId !== generationIdRef.current) return;
        const pdf: Promise<ArrayBuffer> = invoke(previewCommand, { request });
        rendering = pdf.then(() => {}, () => {});
        const bytes = await pdf;

        // If cancelled or a newer generation started, discard this result
        if (thisId !== generationIdRef.current) return;

        const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);

        // Revoke previous URL
        if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
        prevUrlRef.current = url;
        setPdfUrl(url);
      } catch (e: any) {
        if (thisId !== generationIdRef.current) return;
        console.error('[ReportPreview] PDF generation failed:', e);
        setError(String(e));
      } finally {
        if (thisId === generationIdRef.current) {
          setLoading(false);
        }
      }
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [schedule, items, reportView, pageSize, pageOrientation, reportShowQuantities, companyInfo, includeCover, includeSummary, reportLocale, i18n.language, reportTermId, reportProgressAtContract, reportOrderSupplier, reportOrderPrices, priceLists]);

  // Other choices for the order list: the print button must not open the PDF of before, with prices.
  useEffect(() => { setPdfUrl(null); }, [reportOrderSupplier, reportOrderPrices]);

  // Cleanup blob URL on unmount
  useEffect(() => {
    return () => {
      generationIdRef.current += 1; // a report that is still being made is no longer wanted
      if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
    };
  }, []);

  const scale = zoom / 100;

  return (
    <div className="report-preview">
      <div className="report-toolbar">
        <span className="report-toolbar-info">
          {pageSize} {pageOrientation === 'landscape' ? t('landscape') : t('portrait')}
        </span>
        <label className="report-toolbar-check" title={t('report.quantitiesTooltip')}>
          <input type="checkbox" checked={reportShowQuantities} onChange={toggleReportShowQuantities} />
          {t('quantities')}
        </label>
        {reportView === 'hoofdaanneming' && (
          <label className="report-toolbar-check" title={t('report.subtotalsOnlyTooltip')}>
            <input
              type="checkbox"
              checked={!!schedule.reportAmountsSubtotalsOnly}
              onChange={() => setSchedule({ reportAmountsSubtotalsOnly: !schedule.reportAmountsSubtotalsOnly })}
            />
            {t('report.subtotalsOnly')}
          </label>
        )}
        {(reportView === 'standvanhetwerk' || reportView === 'termijnstaat') && execution.terms.length > 0 && (
          <>
            <select className="oa-field oa-field--compact report-toolbar-term" aria-label={t('execution.termPicker')} value={progressTermId ?? ''} onChange={(e) => setReportTermId(e.target.value)}>
              {execution.terms.map((term, index) => (
                <option key={term.id} value={term.id}>{[t('execution.term', { number: numbers[index] }), term.description.trim()].filter(Boolean).join(' · ')}</option>
              ))}
            </select>
            {/* The payment certificate is at contract level by nature. */}
            {reportView === 'standvanhetwerk' && (
              <label className="report-toolbar-check">
                <input type="checkbox" checked={reportProgressAtContract} onChange={() => setReportProgressAtContract(!reportProgressAtContract)} />
                {t('report.progressAtContract')}
              </label>
            )}
          </>
        )}
        {reportView === 'orderList' && (
          <>
            {suppliers.length > 1 && (
              <select className="oa-field oa-field--compact report-toolbar-term" aria-label={t('report.supplier')} value={suppliers.some(({ id }) => id === reportOrderSupplier) ? reportOrderSupplier! : ALL_SUPPLIERS} onChange={(e) => setReportOrderSupplier(e.target.value === ALL_SUPPLIERS ? null : e.target.value)}>
                <option value={ALL_SUPPLIERS}>{t('report.allSuppliers')}</option>
                {suppliers.map(({ id, name }) => <option key={id} value={id}>{name || t('report.supplierUnknown')}</option>)}
              </select>
            )}
            <label className="report-toolbar-check">
              <input type="checkbox" checked={reportOrderPrices} onChange={() => setReportOrderPrices(!reportOrderPrices)} />
              {t('report.showPrices')}
            </label>
          </>
        )}
        <div className="report-toolbar-zoom">
          <button className="report-zoom-btn" onClick={() => setZoom(z => Math.max(30, z - 10))}>−</button>
          <span className="report-zoom-label">{zoom}%</span>
          <button className="report-zoom-btn" onClick={() => setZoom(z => Math.min(300, z + 10))}>+</button>
        </div>
        <button
          className="report-print-btn"
          onClick={() => { if (pdfUrl) window.open(pdfUrl, '_blank'); }}
          disabled={!pdfUrl}
        >
          {t('print')}
        </button>
      </div>
      <ProgressModal
        open={loading}
        message={t('report.generatingPdf')}
        onCancel={handleCancel}
      />
      <div className="report-pages-wrapper report-pdf-wrapper" ref={wrapperRef}>
        {error && (
          <div className="report-error">
            <p>{error}</p>
          </div>
        )}
        {pdfUrl && (
          <iframe
            key={`${pageSize}-${pageOrientation}`}
            src={`${pdfUrl}#zoom=${zoom}`}
            className="report-pdf-frame"
            style={{ transform: `scale(${scale})`, transformOrigin: 'top center', width: `${100 / scale}%`, height: `${100 / scale}%` }}
            title="PDF Preview"
          />
        )}
      </div>
    </div>
  );
};

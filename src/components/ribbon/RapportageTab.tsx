import { resolveReportLanguage } from '@/i18n/reportI18n';
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import Modal from "../common/Modal";
import { ReportLogoSettings } from "../report/ReportLogoSettings";
import { ReportSignaturesSettings } from "../report/ReportSignaturesSettings";
import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import RibbonButtonStack from "./RibbonButtonStack";
import {
  printIcon,
  pdfExportIcon,
  excelExportIcon,
  exportIcon,
  reportWerkbeschrijvingIcon,
  reportHoofdaannemingIcon,
  reportOnderaannemingIcon,
  reportInschrijfstaatIcon,
  reportNacalculatieIcon,
  reportAfmetingenstaatIcon,
  reportStandVanHetWerkIcon,
  reportTermijnstaatIcon,
  reportBouw1Icon,
  reportBouw2Icon,
  reportDirectieIcon,
  reportProjectDocumentsIcon,
  portraitIcon,
  landscapeIcon,
  pageA4Icon,
  pageA3Icon,
  pageLetterIcon,
  pageTabloidIcon,
  logoIcon,
  settingsIcon,
} from "./icons";
import "./rapportProps.css";
import { useAppStore, useAppStoreFields } from "../../state/appStore";
import { outputCurrentReport } from "@/services/report/reportOutput";
import { generateIfcCostFile } from "../../services/ifc/ifcCostGenerator";
import { generateReport } from "../../services/report/reportGenerator";
import { variantCalculatedItems } from "@/services/grid/variantTotals";
import type { ReportView } from "../../state/slices/uiSlice";
import type { RibbonCommandId } from "./ribbonCommands";
import { reportShowsSettlementMarks } from "../../services/project/settlementMarks";
import { isLoadFailure, loadFailureText } from "@/utils/loadFailure";
import { countryHasProjectDocuments, isProjectDocumentView, projectDocumentViewsFor, type ProjectDocumentView } from "../../services/report/projectDocumentViews";
import { useMenuKeyboard } from "../../hooks/useMenuKeyboard";

const REPORT_VIEWS: { value: ReportView; helpId: RibbonCommandId; labelKey: string; icon: string; titleKey: string }[] = [
  { value: 'werkbeschrijving', helpId: 'reports.werkbeschrijving', labelKey: 'rapportage.viewWerkbeschrijving', icon: reportWerkbeschrijvingIcon, titleKey: 'rapportage.viewWerkbeschrijvingTitle' },
  { value: 'hoofdaanneming', helpId: 'reports.hoofdaanneming', labelKey: 'rapportage.viewHoofdaanneming', icon: reportHoofdaannemingIcon, titleKey: 'rapportage.viewHoofdaannemingTitle' },
  { value: 'onderaanneming', helpId: 'reports.onderaanneming', labelKey: 'rapportage.viewOnderaanneming', icon: reportOnderaannemingIcon, titleKey: 'rapportage.viewOnderaannemingTitle' },
  { value: 'inschrijfstaat', helpId: 'reports.inschrijfstaat', labelKey: 'rapportage.viewInschrijfstaat', icon: reportInschrijfstaatIcon, titleKey: 'rapportage.viewInschrijfstaatTitle' },
  { value: 'nacalculatie', helpId: 'reports.nacalculatie', labelKey: 'rapportage.viewNacalculatie', icon: reportNacalculatieIcon, titleKey: 'rapportage.viewNacalculatieTitle' },
  { value: 'bouw1', helpId: 'reports.bouw1', labelKey: 'rapportage.viewBouw1', icon: reportBouw1Icon, titleKey: 'rapportage.viewBouw1Title' },
  { value: 'ibis', helpId: 'reports.ibis', labelKey: 'rapportage.viewBouw2', icon: reportBouw2Icon, titleKey: 'rapportage.viewBouw2Title' },
  { value: 'directie', helpId: 'reports.directie', labelKey: 'rapportage.viewDirectie', icon: reportDirectieIcon, titleKey: 'rapportage.viewDirectieTitle' },
  { value: 'afmetingenstaat', helpId: 'reports.afmetingenstaat', labelKey: 'rapportage.viewAfmetingenstaat', icon: reportAfmetingenstaatIcon, titleKey: 'rapportage.viewAfmetingenstaatTitle' },
];

/** The reports of the billing terms (issue #46) have a group of their own, next to Export. */
const EXECUTION_VIEWS: typeof REPORT_VIEWS = [
  { value: 'standvanhetwerk', helpId: 'reports.standvanhetwerk', labelKey: 'rapportage.viewStandVanHetWerk', icon: reportStandVanHetWerkIcon, titleKey: 'rapportage.viewStandVanHetWerkTitle' },
  { value: 'termijnstaat', helpId: 'reports.termijnstaat', labelKey: 'rapportage.viewTermijnstaat', icon: reportTermijnstaatIcon, titleKey: 'rapportage.viewTermijnstaatTitle' },
];

export default function RapportageTab() {
  const { t } = useTranslation("ribbon");
  const { schedule, items, offerte, companyInfo, setActiveContentTab, reportView, setReportView, reportShowQuantities, toggleReportShowQuantities, pageOrientation, setPageOrientation, pageSize, setPageSize, setReportShowChanges, setSchedule: setScheduleState } = useAppStoreFields(
    'schedule', 'items', 'offerte', 'companyInfo', 'setActiveContentTab', 'reportView', 'setReportView',
    'reportShowQuantities', 'toggleReportShowQuantities', 'pageOrientation', 'setPageOrientation',
    'pageSize', 'setPageSize', 'setReportShowChanges', 'setSchedule',
  );
  const setSchedule = (patch: Partial<typeof schedule>) => { setScheduleState(patch); const state = useAppStore.getState(); state.updateDocument(state.activeDocumentId, { isModified: true }); };
  const [showLogos, setShowLogos] = useState(false);
  const [showProps, setShowProps] = useState(false);
  // Projectdocumenten: één knop met een lijst. De overzichten (#291) zijn er in elk land,
  // de Spaanse documenten (#161) alleen bij Spanje en Mexico.
  // De lijst staat in een portal: het lint knipt alles af wat eronder uitsteekt.
  const [docsPos, setDocsPos] = useState<{ top: number; left: number } | null>(null);
  const docsWrapRef = useRef<HTMLDivElement>(null);
  const docsMenuRef = useRef<HTMLDivElement>(null);
  const closeDocs = () => setDocsPos(null);
  const onDocsMenuKeyDown = useMenuKeyboard(docsMenuRef, closeDocs, !!docsPos);
  useEffect(() => {
    if (!docsPos) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.ribbon-docs-wrap, .ribbon-undo-dropdown')) setDocsPos(null);
    };
    const closeOnRibbonScroll = (e: Event) => {
      if ((e.target as HTMLElement).classList?.contains('ribbon-content-panel')) setDocsPos(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', closeOnRibbonScroll, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', closeOnRibbonScroll, true);
    };
  }, [docsPos]);
  const toggleDocs = () => {
    if (docsPos) { setDocsPos(null); return; }
    const r = docsWrapRef.current?.getBoundingClientRect();
    setDocsPos(r ? { top: r.bottom + 2, left: Math.max(4, Math.min(r.left, window.innerWidth - 250)) } : { top: 130, left: 200 });
  };
  const DOC_LABELS: Record<ProjectDocumentView, string> = {
    presupuestoMediciones: t('rapportage.docPresupuestoMediciones'),
    cuadroPrecios1: t('rapportage.docCuadroPrecios1'),
    cuadroPrecios2: t('rapportage.docCuadroPrecios2'),
    mediciones: t('rapportage.docMediciones'),
    presupuesto: t('rapportage.docPresupuesto'),
    resumen: t('rapportage.docResumen'),
    justificacionPrecios: t('rapportage.docJustificacionPrecios'),
    listadoRecursos: t('rapportage.docListadoRecursos'),
    orderList: t('rapportage.docOrderList'),
    largestItems: t('rapportage.docLargestItems'),
    chapterCosts: t('rapportage.docChapterCosts'),
  };

  const handleOutput = async (mode: 'print' | 'export') => {
    try { await outputCurrentReport(mode); }
    catch (error) { alert(`${t('rapportage.pdfExportFailed')}: ${error}`); }
  };

  const handleExcelExport = async () => {
    try {
      // The file follows the chosen report: "Stand van het werk" and the Dutch tender schedule have
      // a layout of their own; the other reports give the estimate in the report language (#354).
      if (reportView === 'standvanhetwerk') {
        const { saveProgressReportExcel } = await import('@/services/export/progressReportExporter');
        const result = await saveProgressReportExcel(schedule, items);
        if (!result.saved) alert(result.reason);
        return;
      }
      // That schedule is a Dutch document; in another report language the estimate goes out in that language.
      if (reportView !== 'inschrijfstaat' || resolveReportLanguage() !== 'nl') {
        await (await import('@/services/export/estimateExcelExporter')).saveEstimateExcel(schedule, items);
        return;
      }
      const { exportInschrijfstaatAsync } = await import('@/services/export/inschrijfstaatExporter');
      const blob = await exportInschrijfstaatAsync(schedule, variantCalculatedItems(items, schedule), companyInfo);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${schedule.name || "inschrijfstaat"}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(`${t("rapportage.excelExportFailed")}: ${isLoadFailure(err) ? loadFailureText(err) : err}`);
    }
  };

  const handleIfcExport = () => {
    const ifc = generateIfcCostFile(schedule, variantCalculatedItems(items, schedule), offerte);
    const blob = new Blob([ifc], { type: "application/x-step" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${schedule.name || "begroting"}.ifc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Self-contained HTML report of the estimate; opens in any browser. */
  const handleHtmlExport = () => {
    const html = generateReport(schedule, items);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${schedule.name || "begroting"}-rapport.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleViewClick = (view: ReportView) => {
    setReportView(view);
    setActiveContentTab("rapport");
  };

  const viewButtons = (views: typeof REPORT_VIEWS) => views.map((v) => (
    <RibbonButton
      key={v.value}
      helpId={v.helpId}
      icon={v.icon}
      label={t(v.labelKey)}
      title={t(v.titleKey)}
      onClick={() => handleViewClick(v.value)}
      active={reportView === v.value}
    />
  ));

  return (
    <div className="ribbon-content">
      <div className="ribbon-groups">
        <RibbonGroup label={t('rapportage.reporting')}>
          {viewButtons(REPORT_VIEWS)}
        </RibbonGroup>

        <RibbonGroup label={t('rapportage.projectGroup')}>
          <div className="ribbon-undo-dropdown-wrap ribbon-docs-wrap" ref={docsWrapRef}>
            <RibbonButton helpId="reports.projectDocuments"
              icon={reportProjectDocumentsIcon}
              label={t('rapportage.projectDocuments')}
              title={t('rapportage.projectDocumentsTitle')}
              active={isProjectDocumentView(reportView)}
              menuOpen={!!docsPos}
              onClick={toggleDocs}
            />
          </div>
          {docsPos && createPortal(
            <div className="ribbon-undo-dropdown" ref={docsMenuRef} role="menu" tabIndex={-1} aria-label={t('rapportage.projectDocuments')} onKeyDown={onDocsMenuKeyDown} style={{ position: 'fixed', top: docsPos.top, left: docsPos.left }}>
              {projectDocumentViewsFor(schedule.country, reportView).map((view) => (
                <button
                  key={view}
                  className={`ribbon-undo-dropdown-item${reportView === view ? ' active' : ''}`}
                  role="menuitemradio"
                  aria-checked={reportView === view}
                  onClick={() => { handleViewClick(view); setDocsPos(null); }}
                >
                  {DOC_LABELS[view]}
                </button>
              ))}
            </div>,
            document.body,
          )}
        </RibbonGroup>

        <RibbonGroup label={t('rapportage.display')}>
          <RibbonButton helpId="reports.properties"
            icon={settingsIcon}
            label={t('rapportage.properties')}
            title={t('rapportage.propertiesTitle')}
            onClick={() => setShowProps(true)}
            active={showProps}
          />
          <RibbonButton helpId="reports.pageA4"
            icon={pageA4Icon}
            label="A4"
            onClick={() => setPageSize('A4')}
            active={pageSize === 'A4'}
          />
          <RibbonButton helpId="reports.pageA3"
            icon={pageA3Icon}
            label="A3"
            onClick={() => setPageSize('A3')}
            active={pageSize === 'A3'}
          />
          {/* Amerikaanse maten; Mexico drukt op Letter (#161). */}
          <RibbonButton helpId="reports.pageLetter"
            icon={pageLetterIcon}
            label="Letter"
            onClick={() => setPageSize('Letter')}
            active={pageSize === 'Letter'}
          />
          <RibbonButton helpId="reports.pageTabloid"
            icon={pageTabloidIcon}
            label="Tabloid"
            onClick={() => setPageSize('Tabloid')}
            active={pageSize === 'Tabloid'}
          />
          <RibbonButton helpId="reports.portrait"
            icon={portraitIcon}
            label={t('rapportage.portrait')}
            onClick={() => setPageOrientation('portrait')}
            active={pageOrientation === 'portrait'}
          />
          <RibbonButton helpId="reports.landscape"
            icon={landscapeIcon}
            label={t('rapportage.landscape')}
            onClick={() => setPageOrientation('landscape')}
            active={pageOrientation === 'landscape'}
          />
          <RibbonButton helpId="reports.logos"
            icon={logoIcon}
            label={t('rapportage.logos')}
            title={t('rapportage.logosTitle')}
            onClick={() => setShowLogos(true)}
          />
        </RibbonGroup>

        <RibbonGroup label={t("rapportage.printing")}>
          <RibbonButton helpId="reports.print" icon={printIcon} label={t("rapportage.print")} onClick={() => void handleOutput('print')} />
        </RibbonGroup>

        <RibbonGroup label={t("rapportage.export")}>
          <RibbonButton helpId="reports.pdfExport" icon={pdfExportIcon} label={t("rapportage.pdfExport")} onClick={() => void handleOutput('export')} />
          {/* Short names: the group label already says Export; the full name is the tooltip. */}
          <RibbonButtonStack>
            <RibbonButton helpId="reports.excelExport" icon={excelExportIcon} label="Excel" title={t("rapportage.excelExport")} size="small" onClick={handleExcelExport} />
            <RibbonButton helpId="reports.ifcExport" icon={exportIcon} label="IFC" title={t("rapportage.ifcExport")} size="small" onClick={handleIfcExport} />
            <RibbonButton helpId="reports.htmlExport" icon={exportIcon} label="HTML" title={t("rapportage.htmlExport")} size="small" onClick={handleHtmlExport} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('common:workspace.shell.execution')}>
          {viewButtons(EXECUTION_VIEWS)}
        </RibbonGroup>
      </div>

      <Modal className="report-logo-dialog" open={showLogos} onClose={() => setShowLogos(false)} title={t('rapportage.logosModalTitle')}>
        <ReportLogoSettings />
      </Modal>

      <Modal open={showProps} onClose={() => setShowProps(false)} title={t('rapportage.propsModalTitle')} className="rapport-props-dialog">
        <div className="rapport-props">
          <label className="rapport-props-row" title={t('rapportage.propShowQuantitiesHelp')}>
            <input
              type="checkbox"
              title={t('rapportage.propShowQuantitiesHelp')}
              checked={reportShowQuantities}
              onChange={toggleReportShowQuantities}
            />
            <span>
              <strong>{t('rapportage.propShowQuantities')}</strong>
            </span>
          </label>
          <label className="rapport-props-row" title={t('rapportage.propMarkChangesHelp')}>
            <input
              type="checkbox"
              title={t('rapportage.propMarkChangesHelp')}
              checked={!!schedule.reportShowChanges}
              onChange={() => setReportShowChanges(!schedule.reportShowChanges)}
            />
            <span>
              <strong>{t('rapportage.propMarkChanges')}</strong>
            </span>
          </label>
          <label className="rapport-props-row" title={t('rapportage.propChapterTotalsOnlyHelp')}>
            <input
              type="checkbox"
              title={t('rapportage.propChapterTotalsOnlyHelp')}
              checked={!!schedule.reportChapterTotalsOnly}
              onChange={() => setSchedule({ reportChapterTotalsOnly: !schedule.reportChapterTotalsOnly })}
            />
            <span>
              <strong>{t('rapportage.propChapterTotalsOnly')}</strong>
            </span>
          </label>
          <label className="rapport-props-row" title={t('rapportage.propShowVerrekenbaarHelp')}>
            <input
              type="checkbox"
              title={t('rapportage.propShowVerrekenbaarHelp')}
              checked={reportShowsSettlementMarks(schedule)}
              onChange={() => setSchedule({ reportShowVerrekenbaar: !reportShowsSettlementMarks(schedule) })}
            />
            <span>
              <strong>{t('rapportage.propShowVerrekenbaar')}</strong>
            </span>
          </label>
          <label className="rapport-props-row" title={t('rapportage.propAmountsSubtotalsOnlyHelp')}>
            <input
              type="checkbox"
              title={t('rapportage.propAmountsSubtotalsOnlyHelp')}
              checked={!!schedule.reportAmountsSubtotalsOnly}
              onChange={() => setSchedule({ reportAmountsSubtotalsOnly: !schedule.reportAmountsSubtotalsOnly })}
            />
            <span>
              <strong>{t('rapportage.propAmountsSubtotalsOnly')}</strong>
            </span>
          </label>
          <div className="rapport-props-row" title={t('rapportage.propHeaderHelp')} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ minWidth: 120 }}>
              <strong>{t('rapportage.propHeader')}</strong>
            </span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
              {t('rapportage.height')}
              <input
                type="number" min={6} max={30} step={1}
                value={schedule.reportHeaderHeightMm ?? 10}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setSchedule({ reportHeaderHeightMm: Number.isFinite(v) ? Math.min(30, Math.max(6, v)) : undefined });
                }}
                style={{ width: 52 }}
                className="prop-input"
              /> mm
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
              {t('rapportage.lineColor')}
              <input
                type="color"
                value={schedule.reportHeaderLineColor ?? '#D97706'}
                onChange={(e) => setSchedule({ reportHeaderLineColor: e.target.value })}
                style={{ width: 34, height: 22, padding: 0, border: '1px solid var(--theme-border)', borderRadius: 3, background: 'none' }}
                title={t('rapportage.lineColorTitle')}
              />
            </label>
            <button
              style={{ fontSize: 10, background: 'none', border: '1px solid var(--theme-border)', borderRadius: 3, padding: '2px 8px', color: 'var(--theme-text-secondary)', cursor: 'pointer' }}
              onClick={() => setSchedule({ reportHeaderHeightMm: undefined, reportHeaderLineColor: undefined })}
            >{t('rapportage.default')}</button>
          </div>
          {/* Ondertekening onder het Resumen (#161): alleen waar de projectdocumenten in beeld zijn. */}
          {countryHasProjectDocuments(schedule.country) && <ReportSignaturesSettings schedule={schedule} onChange={(reportSignatures) => setSchedule({ reportSignatures })} />}
        </div>
      </Modal>
    </div>
  );
}

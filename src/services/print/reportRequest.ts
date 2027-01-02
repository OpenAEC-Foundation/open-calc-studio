/**
 * Schedule- en itemvelden voor de PDF-request naar Rust (Bouw 1, IBIS,
 * directie en de generieke rapporten). De veldnamen volgen de serde-namen
 * van `ReportRequest`/`CostItem` in src-tauri/src/reports/mod.rs.
 *
 * Altijd alle regels (van de gekozen variant, via `variantCalculatedItems`)
 * meesturen: met "alleen hoofdstuktotalen" filtert Rust zelf de getoonde rijen
 * (reportChapterTotalsOnly), maar rekent de staart over alle regels — net als
 * de app.
 */
import { regelHours } from '@/services/calculation/labourHours';
import type { CostItem, CostSchedule } from '@/types/costModel';
import { reportShowsSettlementMarks } from '@/services/project/settlementMarks';
import { buildMeasurementSheet, type MeasurementSheetEntry } from '@/services/measurement/measurementSheet';
import { measurementDecimalsOf } from '@/services/measurement/measurementLines';
import { getReportContext, resolvePdfLanguage } from '@/i18n/reportI18n';
import { buildProjectDocument, isProjectDocumentView, type ProjectDocument } from '@/services/report/projectDocuments';
import type { ContractChanges } from '@/services/execution/contractChanges';
import { projectDocumentWithChanges } from './contractChangeLines';
import { orderListOptionsFor } from './orderListRequest';

/**
 * De afmetingenstaat (#45) voor de PDF-request: alleen bij dat rapport, de
 * andere rapporten krijgen null. Rust rekent de meetregels niet zelf uit.
 */
export function measurementSheetFor(
  reportView: string,
  items: CostItem[],
  schedule: Pick<CostSchedule, 'measurementDecimals'>,
): MeasurementSheetEntry[] | null {
  return reportView === 'afmetingenstaat' ? buildMeasurementSheet(items, measurementDecimalsOf(schedule)) : null;
}

/**
 * Het Spaanse projectdocument (#161) voor de PDF-request: alleen bij die
 * views, de andere rapporten krijgen null. Rust tekent alleen de rijen.
 */
export async function projectDocumentFor(
  reportView: string,
  items: CostItem[],
  schedule: Pick<CostSchedule, 'measurementDecimals' | 'currency' | 'country' | 'projectProperties'> & Partial<Pick<CostSchedule, 'reportSignatures' | 'reportDate' | 'author' | 'client'>>,
  changes: ContractChanges | null = null,
): Promise<ProjectDocument | null> {
  if (!isProjectDocumentView(reportView)) return null;
  const ctx = await getReportContext(resolvePdfLanguage(), schedule.country ?? null);
  return projectDocumentWithChanges(buildProjectDocument(reportView, items, schedule, ctx, orderListOptionsFor(reportView)), changes, ctx);
}

export function reportRequestSchedule(schedule: CostSchedule) {
  return {
    name: schedule.name,
    projectName: schedule.projectName,
    projectNumber: schedule.projectNumber,
    client: schedule.client,
    author: schedule.author,
    description: schedule.description,
    status: schedule.status,
    algemeneKosten: schedule.algemeneKosten,
    winstRisico: schedule.winstRisico,
    tarieven: schedule.tarieven,
    staartRows: schedule.staartRows || null,
    reportDate: schedule.reportDate ?? null,
    reportShowChanges: schedule.reportShowChanges ?? false,
    // Always explicit: Rust shows the column when this is missing, but Spain and Mexico hide it by default (#161).
    reportShowVerrekenbaar: reportShowsSettlementMarks(schedule),
    reportAmountsSubtotalsOnly: schedule.reportAmountsSubtotalsOnly ?? false,
    reportChapterTotalsOnly: schedule.reportChapterTotalsOnly ?? false,
    reportHeaderHeightMm: schedule.reportHeaderHeightMm ?? null,
    reportHeaderLineColor: schedule.reportHeaderLineColor ?? null,
    changeTrackingSince: schedule.changeTrackingSince ?? null,
  };
}

export function reportRequestItems(items: CostItem[]) {
  return items.map(item => ({
    id: item.id,
    code: item.code,
    description: item.description,
    nr: item.nr || null,
    rowType: item.rowType,
    quantity: item.quantity,
    unit: item.unit,
    unitPrice: item.unitPrice,
    total: item.total,
    normUnitPrice: item.normUnitPrice,
    // Materiaalprijs van een kale post (kostprijskolom materiaal vs. loon)
    materialPrice: item.materialPrice ?? null,
    laborPrice: item.laborPrice,
    depth: item.depth,
    parentId: item.parentId,
    staartPercentage: item.staartPercentage,
    staartBasis: item.staartBasis ?? null,
    staartDoelbedrag: item.staartDoelbedrag ?? null,
    staartVastBedrag: item.staartVastBedrag ?? null,
    // Btw: per-onderdeel tarief en de handmatige laag-grondslag
    staartBtwBasis: item.staartBtwBasis ?? null,
    btwTarief: item.btwTarief ?? null,
    verrekenbaar: item.verrekenbaar,
    resourceType: item.resourceType,
    tariefGroep: item.tariefGroep,
    normQuantity: item.normQuantity,
    normFactor: item.normFactor,
    normDivisor: item.normDivisor,
    // Arbeidsuren volgens dezelfde regel als het grid (labourHours.ts), zodat
    // de PDF (Bouw1, IBIS) geen eigen urenformule nodig heeft (#165).
    hours: item.rowType === 'regel' ? regelHours(item) : null,
    history: item.history ?? null,
  }));
}

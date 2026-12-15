/**
 * The report "Stand van het werk" (issue #142) for a print or PDF request:
 * only for that report, the others get null. Which term and at which level
 * are choices of the report screen, kept in the store.
 */
import type { CostItem, CostSchedule } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';
import { effectiveContractSum, readContractInfo } from '@/services/contract/contractInfo';
import { readExecution, termContractSum } from '@/services/execution/executionStatement';
import { buildProgressReport, type ProgressLevel, type ProgressReport } from '@/services/execution/progressReport';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { measurementDecimalsOf } from '@/services/measurement/measurementLines';

export const PROGRESS_REPORT_VIEW = 'standvanhetwerk';

/** The term the report is about: the chosen one, or the latest when none is chosen or it is gone. */
export function progressReportTermId(schedule: Pick<CostSchedule, 'execution'>, chosen: string | null | undefined): string | null {
  const terms = readExecution(schedule.execution).terms;
  return (terms.find(term => term.id === chosen) ?? terms[terms.length - 1])?.id ?? null;
}

/**
 * `items` are the rows of the chosen variant with their totals (see
 * `variantCalculatedItems`). Without `options` the choices of the report
 * screen count. Null for another report, and when there is no term yet.
 */
export function progressReportFor(
  reportView: string,
  items: CostItem[],
  schedule: Pick<CostSchedule, 'execution' | 'contract' | 'measurementDecimals'>,
  options: { termId?: string | null; level?: ProgressLevel } = {},
): ProgressReport | null {
  if (reportView !== PROGRESS_REPORT_VIEW) return null;
  const ui = useAppStore.getState();
  const termId = progressReportTermId(schedule, options.termId !== undefined ? options.termId : ui.reportTermId);
  if (!termId) return null;
  const level = options.level ?? (ui.reportProgressAtContract ? 'contract' : 'direct');
  const execution = readExecution(schedule.execution);
  // The sum the client pays: the agreed one, or the total of the estimate excl. VAT. A locked term keeps the sum of the day it was locked.
  const contractSum = termContractSum(execution, termId, effectiveContractSum(schedule.contract, estimateTotals(items).excl));
  const estimated = readContractInfo(schedule.contract).contractSum === null;
  return buildProgressReport(items, execution, termId, contractSum, level, measurementDecimalsOf(schedule), estimated);
}

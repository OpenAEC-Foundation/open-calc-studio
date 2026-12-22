/** Headless bidirectional conversion. No React or DOM dependency. */
import { fileContentFor } from '../services/ifcx/ifcxFile';
import { isOwnFile, toIfcxPath } from '../services/file/ownFormat';
import type { CostItem, CostSchedule, ProjectFile } from '../types/costModel';
import { genId, genIfcGuid } from '../services/importers/core';
import { importXmlBudget, exportXmlBudget } from '../services/exchange/xmlBudget';
import { serializeProject, deserializeProject } from '../services/file/fileService';
import { importBudgetTable, exportBudgetTable, type BudgetTableProfile } from '../services/exchange/tabularBudget';
export { importBudgetTable, exportBudgetTable };
export type { BudgetTableProfile };
import type { ExchangeFormat } from '../services/exchange/types';
export { importXmlBudget, exportXmlBudget } from '../services/exchange/xmlBudget';
export type { ExchangeFormat, BudgetExchangeSource } from '../services/exchange/types';

export interface ConversionResult { data: Uint8Array; fileName: string; warnings: string[] }

const ifcxFile = (schedule: CostSchedule, items: CostItem[], sourceName: string, warnings: string[]): ConversionResult => {
  const fileName = toIfcxPath(null, sourceName.replace(/\.[^.]+$/, ''));
  return { data: new TextEncoder().encode(fileContentFor(fileName, serializeProject(schedule, items))), fileName, warnings };
};

/** An exchange file, a table or an older estimate file as a complete estimate in `.ifcx`. */
export function convertToIfcx(data: ArrayBuffer | Uint8Array | string, fileName: string, options: { currency?: string; profile?: BudgetTableProfile } = {}): ConversionResult {
  if (/\.(csv|xlsx|xls)$/i.test(fileName)) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
    const result = importBudgetTable(bytes,fileName,options.profile);
    return ifcxFile(result.project.schedule, result.project.items, fileName, result.warnings);
  }
  if (isOwnFile(fileName)) {
    // An older estimate file, complete: also its quotation, spreadsheets and versions.
    const target = toIfcxPath(null, fileName);
    const text = typeof data === 'string' ? data : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    return { data: new TextEncoder().encode(fileContentFor(target, JSON.stringify(deserializeProject(text)))), fileName: target, warnings: [] };
  }
  const source = typeof data === 'string' ? data : new TextDecoder('utf-8', { fatal:true, ignoreBOM:true }).decode(data);
  const result = importXmlBudget(source, fileName, options.currency);
  const schedule: CostSchedule = {
    id:genId(), name:fileName, description:'', status:'DRAFT', predefinedType:'ESTIMATE', currency:options.currency ?? 'EUR',
    projectName:'', projectNumber:'', client:'', author:'', ifcGuid:genIfcGuid(), uitvoeringskosten:0, algemeneKosten:0, winstRisico:0,
    ...result.schedule,
  };
  return ifcxFile(schedule, result.items, fileName, result.warnings);
}

/** `input`: the text of an `.ifcx` or an older estimate file, or a project. */
export function convertFromProject(input: string | ProjectFile, format: ExchangeFormat | 'csv' | 'xlsx', fileName = `budget.${format === 'xc4' ? 'xml' : format}`): ConversionResult {
  const project = typeof input === 'string' ? deserializeProject(input) : input;
  if (format === 'csv' || format === 'xlsx') return { ...exportBudgetTable(project,format), fileName };
  const result = exportXmlBudget(project.schedule,project.items,format);
  return { data:new TextEncoder().encode(result.text), fileName, warnings:result.warnings };
}

/** @deprecated Former name; writes `.ifcx` like `convertToIfcx` (#244). */
export const convertToIfcCalc = convertToIfcx;
/** @deprecated Former name of `convertFromProject`. */
export const convertFromIfcCalc = convertFromProject;

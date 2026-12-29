import type { ImportResult } from '../services/importers/types';
import { isIfcxExchangeJson } from '../services/importers/ifcxDetection';
export type { ImportResult } from '../services/importers/types';

/** Error.name van een .ifc zonder planning en zonder kostenplan (een gebouwmodel). */
export const IFC_WITHOUT_ESTIMATE = 'IfcWithoutEstimate';

/** Naam van het wortelelement, na de XML-declaratie, commentaar en doctype. */
function xmlRootName(xml: string): string | null {
  return /^\uFEFF?\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<([A-Za-z_][\w.:-]*)/.exec(xml)?.[1] ?? null;
}

/** Browser import API: load only the parser needed for the selected file. */
export async function importBudget(data: ArrayBuffer, fileName: string): Promise<ImportResult> {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (['xls', 'xlsx', 'csv'].includes(extension ?? '') && typeof document !== 'undefined' && typeof Worker !== 'undefined') {
    return (await import('../services/importers/importWorkerClient')).runImportWorker<ImportResult>('budget', data, fileName);
  }
  const text = () => new TextDecoder().decode(data);
  if (['ifcx', 'json'].includes(extension ?? '') && isIfcxExchangeJson(text())) {
    return (await import('../services/importers/ifcxImporter')).importIfcx(text());
  }
  // Some legacy .calc/.mdb files actually contain a native JSON project.
  if (['ocs', 'ifccalc', 'ifcx', 'json'].includes(extension ?? '') ||
      (['calc', 'mdb'].includes(extension ?? '') && text().trimStart().startsWith('{'))) {
    const { deserializeProject } = await import('../services/file/fileService');
    const project = deserializeProject(text());
    return { schedule: project.schedule, items: project.items, companyInfo: project.companyInfo, warnings: [], format: 'ocs', ownEstimate: true };
  }
  switch (extension) {
    case 'xpwe': case 'xc4': case 'xml': {
      const xml = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
      // De TRADXML-export is ook .xml, met <Begroting> als wortel (knownbug 112).
      if (extension === 'xml' && xmlRootName(xml) === 'Begroting') return (await import('../services/importers/tradxmlImporter')).importTradxml(xml);
      return (await import('../services/exchange/xmlBudget')).importXmlBudget(xml, fileName);
    }
    case 'ifc': {
      // Een planning (taken, zoals Open Planner Studio die opslaat) of een kostenplan (#155).
      // Een gebouwmodel hoort in de 3D-weergave en wordt hier geweigerd.
      const ifc = text();
      const { isPlannerIfc, importPlannerIfc } = await import('../services/importers/plannerIfcImporter');
      if (isPlannerIfc(ifc)) return importPlannerIfc(ifc);
      if (/=\s*IFCCOST(?:SCHEDULE|ITEM)\s*\(/i.test(ifc)) {
        return { ...(await import('../services/ifc/ifcCostParser')).parseIfcCostFile(ifc), warnings: [], format: 'ifc' };
      }
      const err = new Error((await import('../i18n/uiText')).uiText('diagnostics.plannerIfcImporter.noPlanningOrEstimate',
        'This IFC file holds no planning and no cost schedule. A building model opens in the 3D view.'));
      // Herkenbaar, zodat slepen of dubbelklikken op een gebouwmodel stil blijft (zie openDesktopFiles).
      err.name = IFC_WITHOUT_ESTIMATE;
      throw err;
    }
    case 'bc3': return (await import('../services/importers/bc3Importer')).importBc3File(data);
    case 'onlv': case 'onlb': return (await import('../services/importers/onlvImporter')).importOnlvFile(data);
    case 'x81': case 'x82': case 'x83': case 'x84': case 'x86': case 'x87':
      return (await import('../services/importers/gaebImporter')).importGaeb(text(), fileName);
    case 'dnc': return { ...await (await import('../services/importers/dncImporter')).importDncFile(data, fileName), format: 'dnc' };
    case 'xtb': return { ...await (await import('../services/importers/xtbImporter')).importXtbFile(data), format: 'xtb' };
    case 'xls': return { ...(await import('../services/importers/bascalcImporter')).importBasCalcFile(data), warnings: [], format: 'bascalc' };
    case 'calc': case 'mdb': {
      (await import('./browserBuffer')).installBuffer();
      return { ...(await import('../services/importers/wpcalcImporter')).importWpCalcFile(data), format: 'wpcalc' };
    }
    case 'csv': case 'xlsx': {
      const { decodeCsvText, parseCsv, autoDetectMapping, buildFromMapping } = await import('../services/importers/genericTabularImporter');
      const table = extension === 'csv' ? parseCsv(decodeCsvText(data), fileName) : (await import('../services/importers/workbookReader')).parseXlsxTabular(data, fileName);
      // Een CSV uit Open Planner Studio heeft een vaste indeling (#155).
      const { isPlannerCsv, importPlannerCsv } = await import('../services/importers/plannerCsvImporter');
      if (isPlannerCsv(table.headers)) return importPlannerCsv(table);
      return buildFromMapping(table, autoDetectMapping(table.headers));
    }
    case 'rsx': return (await import('../services/importers/rsxImporter')).importRsx(text());
    case 'cuf': return (await import('../services/importers/cufImporter')).importCuf(text());
    default: throw new Error(`Unsupported budget format: ${extension || '(none)'}`);
  }
}

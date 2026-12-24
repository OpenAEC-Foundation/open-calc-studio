/**
 * A company template (#234): an estimate without anything of the project it came from. It is an ordinary estimate
 * file, so it can also be on a shared folder or be opened by itself.
 *
 * Only what is named here goes along. A field that is added to the estimate later stays out until somebody puts it in
 * these lists: forgetting something is better than handing over data of a client.
 */
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { BUILTIN_CODES } from '@/data/codeLibrary';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';
import { withoutMeasurementLines } from '@/services/measurement/measurementLines';
import { remapPostReferences } from '@/services/measurement/measurementRefs';
import { useAppStore } from '@/state/appStore';
import { isStagartRowType, type CostItem, type CostSchedule } from '@/types/costModel';

/**
 * Left out on purpose: links to spreadsheets, drawings, models and Excel files, the change history (it has names), and
 * the fixed amounts of a markup row (target amount, fixed rounding, base of the low VAT), which belong to one project.
 * `quantityPerParent` comes with the own recipes (#233): a resource that follows the quantity of its item.
 */
const ROW_FIELDS: readonly (keyof CostItem | 'quantityPerParent')[] = [
  'sortOrder', 'depth', 'rowType', 'code', 'nr', 'description', 'notes', 'unit', 'quantity', 'quantityPerParent',
  'materialPrice', 'laborPrice', 'unitPrice', 'total', 'priceOrigin', 'resourceType', 'resourceLibraryId',
  'normQuantity', 'normFactor', 'normDivisor', 'normUnitPrice', 'percentageBase', 'tariefGroep', 'labourRate',
  'staartPercentage', 'staartBasis', 'staartAfrondingStap', 'btwTarief', 'verrekenbaar', 'branchId',
  'measurementLines', 'measurementColumns', 'measurementLinesCollapsed', 'isCollapsed',
  'textBold', 'textItalic', 'textUnderline', 'textAlign', 'textSize',
];

const SCHEDULE_FIELDS: readonly (keyof CostSchedule)[] = [
  'predefinedType', 'currency', 'country', 'priceCountry', 'priceLibraries', 'directCostsOnly',
  'uitvoeringskosten', 'algemeneKosten', 'winstRisico', 'tarieven', 'priceRounding', 'measurementDecimals',
  'branches', 'branchesEnabled', 'activeBranchId',
  'changeDisplayMode', 'reportShowChanges', 'reportChapterTotalsOnly', 'reportShowVerrekenbaar',
  'reportAmountsSubtotalsOnly', 'reportHeaderHeightMm', 'reportHeaderLineColor',
];

const EMPTY_ROW: Omit<CostItem, 'id' | 'ifcGuid'> = {
  parentId: null, sortOrder: 0, depth: 0, rowType: 'chapter', code: '', nr: '', description: '', notes: '', unit: 'st', quantity: null,
  materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, staartPercentage: null,
  normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null, resourceType: null, resourceLibraryId: null,
  tariefGroep: null, verrekenbaar: null,
};

function pick<T extends object>(source: T, fields: readonly string[]): Partial<T> {
  return Object.fromEntries(Object.entries(source).filter(([key, value]) => value !== undefined && fields.includes(key))) as Partial<T>;
}

export interface Estimate { schedule: CostSchedule; items: CostItem[] }

/** The estimate without project data, with new ids everywhere. The estimate itself does not change. */
export function withoutProject({ schedule: from, items: rows }: Estimate, name: string, keepQuantities = true): Estimate {
  const ids = new Map(rows.map(row => [row.id, crypto.randomUUID() as string]));
  const items = rows.map((row): CostItem => {
    const copy: CostItem = {
      ...EMPTY_ROW, ...pick(row, ROW_FIELDS), id: ids.get(row.id)!, parentId: (row.parentId && ids.get(row.parentId)) || null, ifcGuid: generateIfcGuid(),
    };
    if (copy.measurementLines) {
      copy.measurementLines = remapPostReferences(copy.measurementLines.map(({ link: _link, ...line }) => line), ids);
    }
    // The quantity of a markup row is its percentage.
    return keepQuantities || copy.rowType === 'chapter' || isStagartRowType(copy.rowType) ? copy : { ...withoutMeasurementLines(copy), quantity: null };
  });
  const base = createDefaultSchedule();
  const schedule: CostSchedule = {
    ...base, ...pick(from, SCHEDULE_FIELDS), name,
    // The figures that are asked for go along, not what they are for this project.
    projectProperties: (from.projectProperties ?? base.projectProperties)?.map(property => ({ ...property, id: crypto.randomUUID(), value: null })),
  };
  return { schedule, items: recalculateItems(items, effectiveTarieven(schedule), schedule.priceRounding, schedule.measurementDecimals) };
}

/** The template as the text of an estimate file. */
export const templateText = (estimate: Estimate, name: string, keepQuantities = true): string => {
  const { schedule, items } = withoutProject(estimate, name, keepQuantities);
  return serializeProject(schedule, items);
};

/**
 * A new, unsaved estimate from the text of an estimate file. It need not be saved as a template: what belongs to a
 * project stays behind here as well. The file does not change.
 */
export function startFromFile(text: string, fileName: string): string {
  const id = crypto.randomUUID();
  const { schedule, items } = withoutProject(deserializeProject(text), fileName);
  useAppStore.getState().addDocument({ id, filePath: null, fileName, isModified: false, items, schedule });
  return id;
}

/** A new estimate with the STABU chapters of the code list (Dutch), and the usual markups and VAT of a new estimate. */
export function startWithStabuChapters(fileName: string): string {
  const id = crypto.randomUUID();
  const chapters = BUILTIN_CODES.filter(({ scheme }) => scheme === 'stabu').map(({ code, description }, sortOrder): CostItem => ({
    ...EMPTY_ROW, id: crypto.randomUUID(), ifcGuid: generateIfcGuid(), sortOrder, code, description,
  }));
  useAppStore.getState().addDocument({ id, filePath: null, fileName, isModified: false, items: [...chapters, ...createDefaultItems()] });
  useAppStore.getState().setSchedule({ name: fileName });
  return id;
}

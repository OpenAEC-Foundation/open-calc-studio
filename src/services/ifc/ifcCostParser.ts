import { COST_ROW_TYPES } from '@/types/costModel';
import type { CostItem, CostSchedule, CostUnit, ResourceType, RowType } from '@/types/costModel';
import { generateIfcGuid } from './ifcHelpers';
import { parseStepFile, splitStepArgs, extractString, extractNumber, extractRef, extractRefs, extractTypedValue } from './stepReader';
import type { StepEntity } from './stepReader';
import { MEASUREMENT_COLUMN_KEYS, MEASUREMENT_FIELDS, canHaveMeasurementLines } from '@/services/measurement/measurementLines';
import { ifcMeasurementCellName, importMeasurementColumns, importMeasurementLines } from '@/services/measurement/measurementLinesExchange';

/** Eenheid bij het type IfcPhysicalQuantity zoals de generator ze schrijft. */
const QUANTITY_UNITS: Record<string, CostUnit> = {
  IFCQUANTITYLENGTH: 'm', IFCQUANTITYAREA: 'm²', IFCQUANTITYVOLUME: 'm³',
  IFCQUANTITYWEIGHT: 'kg', IFCQUANTITYTIME: 'uur', IFCQUANTITYCOUNT: 'st',
  // Kommagetal zonder eigen eenheid; de echte eenheid staat in OCS_ItemProperties.
  IFCQUANTITYNUMBER: 'st',
};

export function parseIfcCostFile(content: string): { schedule: CostSchedule; items: CostItem[] } {
  const entities = parseStepFile(content);
  const entityMap = new Map<number, StepEntity>();
  for (const e of entities) entityMap.set(e.id, e);

  // Find IfcCostSchedule
  const schedEntity = entities.find((e) => e.type === 'IFCCOSTSCHEDULE');
  const schedArgs = schedEntity ? splitStepArgs(schedEntity.args) : [];

  const schedule: CostSchedule = {
    id: crypto.randomUUID(),
    name: schedArgs[2] ? extractString(schedArgs[2]) : 'Imported',
    description: schedArgs[3] ? extractString(schedArgs[3]) : '',
    status: 'DRAFT',
    predefinedType: 'ESTIMATE',
    currency: 'EUR',
    projectName: '',
    projectNumber: '',
    client: '',
    author: '',
    ifcGuid: generateIfcGuid(),
    uitvoeringskosten: 6,
    algemeneKosten: 9,
    winstRisico: 5,
  };

  // Valuta uit IfcMonetaryUnit: IFC4 schrijft een label ('USD'), IFC2x3 een
  // enum (.USD.). Alleen een geldige 3-lettercode; anders blijft EUR staan.
  const monetary = entities.find((e) => e.type === 'IFCMONETARYUNIT');
  const currencyCode = monetary?.args.trim().replace(/^'(.*)'$/, '$1').replace(/^\.(.*)\.$/, '$1').trim().toUpperCase() ?? '';
  if (/^[A-Z]{3}$/.test(currencyCode)) schedule.currency = currencyCode;

  // Find IfcProject for project name. De generator schrijft schedule.ifcGuid als GlobalId van
  // het project (de schedule krijgt een eigen id), dus die lezen we hier terug (knownbug 151).
  const projectEntity = entities.find((e) => e.type === 'IFCPROJECT');
  const projectGuid = projectEntity ? extractString(splitStepArgs(projectEntity.args)[0] ?? '$') : '';
  const scheduleGuid = extractString(schedArgs[0] ?? '$');
  schedule.ifcGuid = projectGuid || scheduleGuid || schedule.ifcGuid;
  if (projectEntity) {
    const pArgs = splitStepArgs(projectEntity.args);
    schedule.projectName = extractString(pArgs[2] ?? '$');
  }

  // Property sets per object (IfcRelDefinesByProperties): setnaam → eigenschap → waarde.
  // Samengestelde eigenschappen (IfcComplexProperty) staan apart: setnaam → lijst in
  // bestandsvolgorde (namen kunnen in een vreemd bestand dubbel voorkomen).
  type PropValues = Map<string, string | number | null>;
  interface ComplexProp { name: string; usageName: string; members: PropValues }
  const singleValues = (refs: number[]): PropValues => {
    const props: PropValues = new Map();
    for (const ref of refs) {
      const prop = entityMap.get(ref);
      if (prop?.type !== 'IFCPROPERTYSINGLEVALUE') continue;
      const propArgs = splitStepArgs(prop.args);
      props.set(extractString(propArgs[0] ?? '$'), extractTypedValue(propArgs[2] ?? '$'));
    }
    return props;
  };
  const psetsByObject = new Map<number, Map<string, PropValues>>();
  const complexByObject = new Map<number, Map<string, ComplexProp[]>>();
  for (const rel of entities.filter((e) => e.type === 'IFCRELDEFINESBYPROPERTIES')) {
    const rArgs = splitStepArgs(rel.args);
    const pset = entityMap.get(extractRef(rArgs[5] ?? '$') ?? -1);
    if (!pset || pset.type !== 'IFCPROPERTYSET') continue;
    const psArgs = splitStepArgs(pset.args);
    const propRefs = extractRefs(psArgs[4] ?? '()');
    const props = singleValues(propRefs);
    const complex: ComplexProp[] = [];
    for (const ref of propRefs) {
      const prop = entityMap.get(ref);
      if (prop?.type !== 'IFCCOMPLEXPROPERTY') continue;
      const propArgs = splitStepArgs(prop.args);
      complex.push({
        name: extractString(propArgs[0] ?? '$'),
        usageName: extractString(propArgs[2] ?? '$'),
        members: singleValues(extractRefs(propArgs[3] ?? '()')),
      });
    }
    const psetName = extractString(psArgs[2] ?? '$');
    for (const objectRef of extractRefs(rArgs[4] ?? '()')) {
      const sets = psetsByObject.get(objectRef) ?? new Map();
      sets.set(psetName, props);
      psetsByObject.set(objectRef, sets);
      if (complex.length > 0) {
        const complexSets = complexByObject.get(objectRef) ?? new Map();
        complexSets.set(psetName, complex);
        complexByObject.set(objectRef, complexSets);
      }
    }
  }

  // Tarieven per tariefgroep (OCS_Tarieven op de IfcCostSchedule).
  const tarieven = schedEntity ? psetsByObject.get(schedEntity.id)?.get('OCS_Tarieven') : undefined;
  if (tarieven) {
    const parsed: Record<string, number> = {};
    for (const [name, value] of tarieven) {
      if (name.startsWith('Tarief_') && typeof value === 'number') parsed[name.slice('Tarief_'.length)] = value;
    }
    if (Object.keys(parsed).length > 0) schedule.tarieven = parsed;
  }

  // Build cost items from IfcCostItem entities
  const costItemEntities = entities.filter((e) => e.type === 'IFCCOSTITEM');
  const itemMap = new Map<number, CostItem>();
  const ownRowType = new Set<number>(); // regeltype uit OCS_ItemProperties gelezen

  for (const entity of costItemEntities) {
    const args = splitStepArgs(entity.args);
    const item: CostItem = {
      id: crypto.randomUUID(),
      parentId: null,
      sortOrder: 0,
      code: extractString(args[2] ?? '$'),
      description: extractString(args[3] ?? '$'),
      unit: 'st',
      quantity: null,
      materialPrice: null,
      laborPrice: null,
      unitPrice: 0,
      total: 0,
      isCollapsed: false,
      depth: 0,
      notes: '',
      ifcGuid: extractString(args[0] ?? '$') || generateIfcGuid(),
      rowType: 'begrotingspost',
      staartPercentage: null,
      nr: '',
      normQuantity: null,
      normFactor: null,
      normDivisor: null,
      normUnitPrice: null,
      resourceType: null,
      resourceLibraryId: null,
      verrekenbaar: null,
      tariefGroep: null,
    };
    itemMap.set(entity.id, item);

    // Prijzen uit CostValues (IFC4X3: Category = 7e, Components = 10e attribuut van
    // IfcCostValue). Een opgeteld bedrag ('*') wordt via zijn componenten gelezen (knownbug 151).
    const readCostValue = (ref: number, depth: number) => {
      const cv = entityMap.get(ref);
      if (cv?.type !== 'IFCCOSTVALUE' || depth > 4) return;
      const cvArgs = splitStepArgs(cv.args);
      if (cvArgs.length < 10) return; // ouder formaat zonder koppeling: niet te herleiden
      const components = extractRefs(cvArgs[9] ?? '$');
      if (components.length > 0) { for (const c of components) readCostValue(c, depth + 1); return; }
      const category = extractString(cvArgs[6] ?? '$').toUpperCase();
      const value = extractNumber(cvArgs[2] ?? '$');
      if (category === 'MATERIAL') item.materialPrice = value;
      else if (category === 'LABOR' || category === 'LABOUR') item.laborPrice = value;
    };
    for (const ref of extractRefs(args[7] ?? '$')) readCostValue(ref, 0);

    // Hoeveelheid uit CostQuantities (4e attribuut van een IfcPhysicalSimpleQuantity).
    const quantity = entityMap.get(extractRefs(args[8] ?? '$')[0] ?? -1);
    if (quantity && QUANTITY_UNITS[quantity.type]) {
      item.quantity = extractNumber(splitStepArgs(quantity.args)[3] ?? '$');
      item.unit = QUANTITY_UNITS[quantity.type];
    }

    // Eigen velden uit OCS_ItemProperties: regeltype, tariefgroep, middelsoort, verrekenbaarheid,
    // eenheid en staartpercentage. Zonder deze set werd een post een hoofdstuk en een
    // staartregel een gewone post zonder percentage (knownbug 106).
    const own = psetsByObject.get(entity.id)?.get('OCS_ItemProperties');
    if (own) {
      const text = (name: string) => { const v = own.get(name); return typeof v === 'string' ? v : ''; };
      const rowType = text('rowType');
      if ((COST_ROW_TYPES as readonly string[]).includes(rowType)) {
        item.rowType = rowType as RowType;
        ownRowType.add(entity.id);
      }
      const tg = text('tariefGroep');
      if (tg === 'A' || tg === 'B' || tg === 'C') item.tariefGroep = tg;
      const rt = text('resourceType');
      if (['onderaannemer', 'materieel', 'materiaal', 'arbeid', 'overig'].includes(rt)) item.resourceType = rt as ResourceType;
      const vk = text('verrekenbaar');
      if (vk === 'V' || vk === 'A' || vk === 'N' || vk === 'F') item.verrekenbaar = vk;
      if (text('unit')) item.unit = text('unit') as CostUnit;
      const perParent = own.get('quantityPerParent');
      if (typeof perParent === 'number' && item.rowType === 'regel') item.quantityPerParent = perParent;
      const pct = own.get('staartPercentage');
      if (typeof pct === 'number' && item.rowType.startsWith('staart_')) item.staartPercentage = pct;
      const basis = text('staartBasis');
      if ((basis === 'kostprijs' || basis === 'cumulatief') && item.rowType.startsWith('staart_')) item.staartBasis = basis;
    }

    // Meetregels uit OCS_MeasurementLines (#45). De eigenschappen van een set hebben in
    // IFC geen vaste volgorde, dus de naam 'Line <n>' bepaalt die. Een regel zonder
    // nummer (wel UsageName 'MeasurementLine') komt daarna, in bestandsvolgorde.
    // De hoeveelheid blijft die uit CostQuantities.
    const measured = complexByObject.get(entity.id)?.get('OCS_MeasurementLines');
    if (measured && canHaveMeasurementLines(item)) {
      const ordered = measured
        .map((prop, index) => ({ ...prop, index, n: Number(prop.name.match(/^Line (\d+)$/)?.[1] ?? NaN) }))
        .filter((p) => Number.isInteger(p.n) || p.usageName === 'MeasurementLine')
        .sort((a, b) => (Number.isInteger(a.n) ? a.n : Infinity) - (Number.isInteger(b.n) ? b.n : Infinity) || a.index - b.index);
      const raw = ordered.map(({ members }) => {
        const text = (name: string) => { const v = members.get(name); return typeof v === 'string' ? v : undefined; };
        const number = (name: string) => { const v = members.get(name); return typeof v === 'number' ? v : null; };
        const cells = [...MEASUREMENT_FIELDS, ...MEASUREMENT_COLUMN_KEYS];
        const formulas = Object.fromEntries(
          cells
            .map((f) => [f, text(`${ifcMeasurementCellName(f)}Formula`)] as const)
            .filter(([, v]) => v !== undefined),
        );
        return {
          description: text('Description') ?? '',
          ...Object.fromEntries(cells.map((f) => [f, number(ifcMeasurementCellName(f))])),
          formulas, expression: text('Expression'), subtotal: text('Subtotal'),
        };
      });
      // Eigen kolommen (#139): 'ColumnE' = naam, in de set zelf.
      const ownSet = psetsByObject.get(entity.id)?.get('OCS_MeasurementLines');
      const columns = importMeasurementColumns(MEASUREMENT_COLUMN_KEYS
        .map((key) => ({ key, name: ownSet?.get(ifcMeasurementCellName(key)) }))
        .filter((c) => typeof c.name === 'string'));
      const lines = importMeasurementLines(raw, columns);
      if (lines) {
        item.measurementLines = lines;
        if (columns) item.measurementColumns = columns;
        if (psetsByObject.get(entity.id)?.get('OCS_MeasurementLines')?.get('Collapsed') === 1) item.measurementLinesCollapsed = true;
      }
    }
  }

  // Hoofdposten: met IfcRelAssignsToControl aan de IfcCostSchedule (knownbug 297). Andere
  // programma's kunnen hier ook geneste posten noemen; IfcRelNests hieronder bepaalt dan hun plek.
  let topOrder = 0;
  for (const rel of entities.filter((e) => e.type === 'IFCRELASSIGNSTOCONTROL')) {
    const args = splitStepArgs(rel.args);
    if (!schedEntity || extractRef(args[6] ?? '$') !== schedEntity.id) continue;
    for (const ref of extractRefs(args[4] ?? '()')) {
      const item = itemMap.get(ref);
      if (item) item.sortOrder = topOrder++;
    }
  }

  // Parse IfcRelNests for hierarchy
  const relNests = entities.filter((e) => e.type === 'IFCRELNESTS');
  for (const rel of relNests) {
    const args = splitStepArgs(rel.args);
    const relatingRef = extractRef(args[4] ?? '$');
    const relatedRefs = extractRefs(args[5] ?? '()');

    if (relatingRef === null) continue;

    const parentItem = itemMap.get(relatingRef);
    if (parentItem) {
      // Parent is a cost item - set children's parentId. Zonder eigen regeltype (een IFC van
      // een ander programma) is een ouder een hoofdstuk.
      if (!ownRowType.has(relatingRef)) {
        parentItem.rowType = 'chapter';
        parentItem.verrekenbaar = 'V';
      }
      for (let i = 0; i < relatedRefs.length; i++) {
        const childItem = itemMap.get(relatedRefs[i]);
        if (childItem) {
          childItem.parentId = parentItem.id;
          childItem.sortOrder = i;
        }
      }
    }
    // If parent is the schedule, children are top-level (onze exports van vóór knownbug 297)
    if (relatingRef === schedEntity?.id) {
      for (let i = 0; i < relatedRefs.length; i++) {
        const childItem = itemMap.get(relatedRefs[i]);
        if (childItem) {
          childItem.sortOrder = i;
        }
      }
    }
  }

  // Calculate depths
  const items = Array.from(itemMap.values());
  const childrenOf = new Map<string | null, CostItem[]>();
  for (const item of items) {
    const siblings = childrenOf.get(item.parentId);
    if (siblings) siblings.push(item); else childrenOf.set(item.parentId, [item]);
  }
  // Elke ouder (ook een begrotingspost met regels eronder) geeft diepte door, niet alleen een
  // hoofdstuk; `seen` voorkomt een eindeloze lus bij een kring in het bestand.
  const seen = new Set<string>();
  function setDepth(parentId: string | null, depth: number) {
    for (const item of childrenOf.get(parentId) ?? []) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        item.depth = depth;
        setDepth(item.id, depth + 1);
      }
    }
  }
  setDepth(null, 0);

  return { schedule, items };
}

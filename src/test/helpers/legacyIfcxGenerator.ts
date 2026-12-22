import type { CostItem, CostSchedule, OfferteDocument } from '@/types/costModel';
import { createDefaultProjectProperties } from '@/types/costModel';
import { getGrandTotal } from '@/services/calculation/calculator';
import { exportMeasurementColumns, exportMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import { measurementDecimalsOf } from '@/services/measurement/measurementLines';
import { MEASUREMENT_COLUMN_KEYS, MEASUREMENT_FIELDS } from '@/services/measurement/measurementLines';

/**
 * De eigen IFCX-export van Calc t/m 2026.51 (`ifcx::cost::…` / `ifcx::ocs::…`), van vóór het
 * gedeelde schema. Staat hier om te testen dat zulke bestanden leesbaar blijven; de app schrijft
 * `src/services/ifcx/writeProject.ts`.
 */

/**
 * Beschrijving van {@link ExchangedMeasurementLine} voor de `schemas`-sectie
 * van een IfcX-bestand, zodat andere programma's weten wat er staat.
 */
export const IFCX_MEASUREMENT_SCHEMAS = {
  'ifcx::ocs::measurementLines': {
    value: {
      dataType: 'Array',
      arrayRestrictions: {
        value: {
          dataType: 'Object',
          objectRestrictions: {
            values: {
              description: { dataType: 'String' },
              ...Object.fromEntries([...MEASUREMENT_FIELDS, ...MEASUREMENT_COLUMN_KEYS].map((f) => [f, { dataType: 'Real', optional: true }])),
              formulas: {
                dataType: 'Object',
                optional: true,
                objectRestrictions: { values: Object.fromEntries([...MEASUREMENT_FIELDS, ...MEASUREMENT_COLUMN_KEYS].map((f) => [f, { dataType: 'String', optional: true }])) },
              },
              expression: { dataType: 'String', optional: true },
              subtotal: { dataType: 'Enum', optional: true, enumRestrictions: { options: ['partial', 'cumulative'] } },
              surcharge: { dataType: 'Real', optional: true },
              value: { dataType: 'Real', optional: true },
            },
          },
        },
      },
    },
  },
  'ifcx::ocs::measurementLinesCollapsed': { value: { dataType: 'Boolean' } },
  // Eigen kolommen (#139): de letter (e–h) waaronder de regels hun getal hebben, en de naam.
  'ifcx::ocs::measurementColumns': {
    value: {
      dataType: 'Array',
      arrayRestrictions: {
        value: {
          dataType: 'Object',
          objectRestrictions: {
            values: {
              key: { dataType: 'Enum', enumRestrictions: { options: [...MEASUREMENT_COLUMN_KEYS] } },
              name: { dataType: 'String' },
            },
          },
        },
      },
    },
  },
} as const;

/**
 * IfcX JSON generator — IFC5-development (IfcX alpha) format
 *
 * Produces the flat IFC5 node list that IFC5 readers (buildingSMART, ifc-lite) compose (#136):
 * - every object is its own node in `data`, with a `path` id without `/`
 *   (a `/` would make IFC5 readers treat it as a reference into another node)
 * - `children` maps a readable name to the child's path
 * - the IFC type sits in `bsi::ifc::class` ({ code, uri })
 * - `attributes` with namespaced keys (bsi::ifc::prop::, ifcx::cost::, ifcx::ocs::)
 * - header with `ifcxVersion` and `dataVersion`
 *
 * Older Calc exports nested whole child objects in `children` and put the type in
 * `inherits: ['IfcX']`; the importer reads both (see ifcxCompose.ts).
 *
 * Conforms to https://github.com/buildingSMART/IFC5-development
 */

/** Generate a UUID v4 string */
export function uuid4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Map OCS resourceType to ifcx::cost::breakdown category */
function mapResourceTypeToBreakdownKey(rt: string | null): string {
  switch (rt) {
    case 'materiaal': return 'material';
    case 'arbeid': return 'labor';
    case 'materieel': return 'equipment';
    case 'onderaannemer': return 'subcontractor';
    default: return 'material';
  }
}

/** Map staart rowType to NEN 2699 phase */
function mapStagartToPhase(rowType: string): Record<string, unknown> | null {
  switch (rowType) {
    case 'staart_ukk':
      return {
        standard: 'NEN 2699:2017',
        phase: 'B',
        phaseName: 'Bouwkosten',
        subPhase: 'B3',
        subPhaseName: 'Uitvoeringskosten',
        investmentType: 'overhead',
        lifecyclePhase: 'construction',
      };
    case 'staart_ak':
      return {
        standard: 'NEN 2699:2017',
        phase: 'C',
        phaseName: 'Bijkomende kosten',
        subPhase: 'C1',
        subPhaseName: 'Algemene kosten',
        investmentType: 'overhead',
        lifecyclePhase: 'construction',
      };
    case 'staart_wr':
      return {
        standard: 'NEN 2699:2017',
        phase: 'C',
        phaseName: 'Bijkomende kosten',
        subPhase: 'C2',
        subPhaseName: 'Winst en risico',
        investmentType: 'profit',
        lifecyclePhase: 'construction',
      };
    default:
      return null;
  }
}

/** Sanitize a string for use as a child name */
function pathSegment(s: string): string {
  return s.replace(/[^a-zA-Z0-9_\-. ]/g, '').trim() || 'unnamed';
}

/** IFC class attribute as IFC5 writes it */
export function ifcClass(code: string): { code: string; uri: string } {
  return { code, uri: `https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/${code}` };
}

/** IFC5 header; `ifcxVersion` is what IFC5 readers check (#136) */
export function ifcxHeader(description: string): IfcxDocument['header'] {
  return {
    id: uuid4(),
    ifcxVersion: 'ifcx_alpha',
    dataVersion: '1.0.0',
    author: 'Open Calc Studio',
    timestamp: new Date().toISOString(),
    description,
  };
}

// ── IfcX node types ──

interface IfcxNode {
  path: string;
  attributes: Record<string, unknown>;
  children?: Record<string, string>;
}

interface IfcxDocument {
  header: {
    id: string;
    ifcxVersion: string;
    dataVersion: string;
    author: string;
    timestamp: string;
    description: string;
  };
  imports: { uri: string }[];
  schemas: Record<string, unknown>;
  data: IfcxNode[];
}

/** Build the cost breakdown attribute for a non-chapter item */
function buildBreakdown(item: CostItem): Record<string, unknown> | null {
  const materialAmount = item.materialPrice ?? 0;
  const laborAmount = item.laborPrice ?? 0;
  const totalAmount = materialAmount + laborAmount;

  if (totalAmount <= 0) return null;

  const breakdown: Record<string, unknown> = {
    material: {
      amount: materialAmount,
      percentage: totalAmount > 0 ? Math.round((materialAmount / totalAmount) * 1000) / 10 : 0,
    },
    labor: {
      amount: laborAmount,
      percentage: totalAmount > 0 ? Math.round((laborAmount / totalAmount) * 1000) / 10 : 0,
    },
    equipment: { amount: 0, percentage: 0 },
    subcontractor: { amount: 0, percentage: 0 },
    total: totalAmount,
    unit: item.unit || 'st',
  };

  // For resource rows (regels), set the right breakdown category
  if (item.rowType === 'regel' && item.resourceType) {
    const key = mapResourceTypeToBreakdownKey(item.resourceType);
    if (key === 'equipment' || key === 'subcontractor') {
      (breakdown[key] as Record<string, unknown>).amount = materialAmount;
      (breakdown[key] as Record<string, unknown>).percentage =
        totalAmount > 0 ? Math.round((materialAmount / totalAmount) * 1000) / 10 : 0;
      (breakdown.material as Record<string, unknown>).amount = 0;
      (breakdown.material as Record<string, unknown>).percentage = 0;
    }
  }

  // For staart items, add surcharge info
  const isStagart = item.rowType.startsWith('staart_');
  if (isStagart && item.staartPercentage !== null) {
    (breakdown as Record<string, unknown>).surcharges = {
      [item.rowType.replace('staart_', '').toUpperCase()]: {
        percentage: item.staartPercentage,
        amount: item.total,
      },
    };
  }

  return breakdown;
}

/** Hands out unique node paths without `/` (IFC5 reads a `/` as a reference into another node). */
function pathIds() {
  const used = new Set<string>();
  return (preferred: string | undefined): string => {
    let path = preferred && /^[A-Za-z0-9_\-.:$]+$/.test(preferred) ? preferred : uuid4();
    while (used.has(path)) path = uuid4();
    used.add(path);
    return path;
  };
}

/** Unique, readable child names, in sort order */
function childNames(children: CostItem[]): [string, CostItem][] {
  const used = new Set<string>();
  return [...children].sort((a, b) => a.sortOrder - b.sortOrder).map((child) => {
    const base = pathSegment(child.code || child.nr || child.id.slice(0, 8));
    let key = base;
    let n = 1;
    while (used.has(key)) key = `${base}_${++n}`;
    used.add(key);
    return [key, child];
  });
}

/** Add the IfcX node for a CostItem and its descendants to `out`; returns its path */
function buildCostItemNode(
  item: CostItem,
  childrenByParent: Map<string, CostItem[]>,
  nextPath: (preferred: string | undefined) => string,
  out: IfcxNode[],
  measurementDecimals: number,
): string {
  const path = nextPath(item.id);
  const isStagart = item.rowType.startsWith('staart_');

  const attributes: Record<string, unknown> = {
    'bsi::ifc::class': ifcClass('IfcCostItem'),
    'bsi::ifc::prop::Name': item.code || '',
    'bsi::ifc::prop::Description': item.description || '',
    'ifcx::ocs::rowType': item.rowType,
    'ifcx::ocs::ifcGuid': item.ifcGuid,
    // De sleutels van `children` geven geen betrouwbare volgorde: gehele-getalsleutels
    // ('2', '10') komen in JavaScript altijd eerst (knownbug 99).
    'ifcx::ocs::sortOrder': item.sortOrder,
  };

  // Quantity
  if (item.quantity != null && item.quantity !== 0) {
    attributes['bsi::ifc::prop::Quantity'] = {
      value: item.quantity,
      unit: item.unit || 'st',
    };
  } else if (item.unit) {
    // Zonder hoeveelheid toch de eenheid bewaren, anders wordt het 'st' (knownbug 105).
    attributes['ifcx::ocs::unit'] = item.unit;
  }

  // Cost breakdown for non-chapter items
  if (item.rowType !== 'chapter') {
    const breakdown = buildBreakdown(item);
    if (breakdown) {
      attributes['ifcx::cost::breakdown'] = breakdown;
    }

    // Unit prices
    if (item.materialPrice != null && item.materialPrice !== 0) {
      attributes['ifcx::cost::materialPrice'] = item.materialPrice;
    }
    if (item.laborPrice != null && item.laborPrice !== 0) {
      attributes['ifcx::cost::laborPrice'] = item.laborPrice;
    }
    if (item.unitPrice !== 0) {
      attributes['ifcx::cost::unitPrice'] = item.unitPrice;
    }
    if (item.total !== 0) {
      attributes['ifcx::cost::total'] = item.total;
    }
  }

  // NEN 2699 phase for staart items
  if (isStagart) {
    const phase = mapStagartToPhase(item.rowType);
    if (phase) {
      attributes['ifcx::cost::phase'] = phase;
    }
    if (item.staartPercentage !== null) {
      attributes['ifcx::cost::staartPercentage'] = item.staartPercentage;
    }
  }

  // Norm calculation fields (for 'regel' rows)
  if (item.rowType === 'regel') {
    if (item.normQuantity != null || item.normFactor != null || item.normDivisor != null || item.normUnitPrice != null) {
      attributes['ifcx::ocs::normCalculation'] = {
        ...(item.normQuantity != null ? { quantity: item.normQuantity } : {}),
        ...(item.normFactor != null ? { factor: item.normFactor } : {}),
        ...(item.normDivisor != null ? { divisor: item.normDivisor } : {}),
        ...(item.normUnitPrice != null ? { unitPrice: item.normUnitPrice } : {}),
      };
    }
  }

  // Optional OCS properties
  if (item.tariefGroep) {
    attributes['ifcx::ocs::tariefGroep'] = item.tariefGroep;
  }
  if (item.resourceType) {
    attributes['ifcx::ocs::resourceType'] = item.resourceType;
  }
  if (item.verrekenbaar) {
    attributes['ifcx::ocs::verrekenbaar'] = item.verrekenbaar;
  }
  // Btw-tarief, variant en notities: zonder deze velden verandert het totaal na een
  // round trip (knownbug 105).
  if (item.btwTarief) {
    attributes['ifcx::ocs::btwTarief'] = item.btwTarief;
  }
  if (item.branchId) {
    attributes['ifcx::ocs::branchId'] = item.branchId;
  }
  if (item.notes) {
    attributes['ifcx::ocs::notes'] = item.notes;
  }
  // Meetregels (afmetingenstaat, #45): de hoeveelheid hierboven is hun som.
  if (item.measurementLines?.length) {
    attributes['ifcx::ocs::measurementLines'] = exportMeasurementLines(item.measurementLines, measurementDecimals);
    if (item.measurementLinesCollapsed) attributes['ifcx::ocs::measurementLinesCollapsed'] = true;
    // Eigen kolommen (#139): de namen; de getallen staan per regel onder hun letter.
    const columns = exportMeasurementColumns(item.measurementColumns);
    if (columns) attributes['ifcx::ocs::measurementColumns'] = columns;
  }

  const node: IfcxNode = { path, attributes };
  out.push(node);

  // Children follow their parent in the list; the parent refers to them by path
  const children = childrenByParent.get(item.id);
  if (children && children.length > 0) {
    node.children = {};
    for (const [key, child] of childNames(children)) {
      node.children[key] = buildCostItemNode(child, childrenByParent, nextPath, out, measurementDecimals);
    }
  }

  return path;
}

export function generateIfcxJson(
  schedule: CostSchedule,
  items: CostItem[],
  offerte?: OfferteDocument,
): string {
  const nextPath = pathIds();
  const projectPath = nextPath(schedule.id ? `${schedule.id}-project` : undefined);
  const schedulePath = nextPath(schedule.id);

  // Build parent->children map
  const childrenByParent = new Map<string, CostItem[]>();
  for (const item of items) {
    if (item.parentId) {
      const list = childrenByParent.get(item.parentId) ?? [];
      list.push(item);
      childrenByParent.set(item.parentId, list);
    }
  }

  // Top-level items (no parent)
  const topLevelItems = items.filter(i => i.parentId === null);

  // Btw-tarief uit de staartregel 'Btw hoog' (zelfde bron als de ÖNORM-export).
  // 0 % is een echte waarde; zonder btw-regel laten we vatRate weg in plaats van
  // 21 % te verzinnen.
  const btwPct = items.find(i => i.rowType === 'staart_btw')?.staartPercentage;
  const vatRate = typeof btwPct === 'number' && Number.isFinite(btwPct) ? { vatRate: btwPct } : {};

  // Build schedule attributes
  const scheduleAttributes: Record<string, unknown> = {
    'bsi::ifc::class': ifcClass('IfcCostSchedule'),
    'bsi::ifc::prop::Name': schedule.name,
    'bsi::ifc::prop::Description': schedule.description || '',
    'bsi::ifc::prop::PredefinedType': schedule.predefinedType,
    'bsi::ifc::prop::Status': schedule.status,
    'bsi::ifc::prop::Identification': schedule.projectNumber || '',
    'ifcx::cost::currency': {
      currency: schedule.currency || 'EUR',
      ...vatRate,
      vatIncluded: false,
    },
  };

  // Tarieven + staartkosten-percentages. Elk veld los: een begroting zonder
  // tarieven verliest anders haar percentages bij export → import. 0 is een
  // echte waarde en blijft behouden.
  const metadata: Record<string, unknown> = {};
  if (schedule.tarieven && Object.keys(schedule.tarieven).length > 0) {
    metadata.tarieven = schedule.tarieven;
  }
  for (const key of ['uitvoeringskosten', 'algemeneKosten', 'winstRisico'] as const) {
    const value = schedule[key];
    if (typeof value === 'number' && Number.isFinite(value)) metadata[key] = value;
  }
  if (Object.keys(metadata).length > 0) {
    scheduleAttributes['ifcx::cost::metadata'] = metadata;
  }
  // Varianten: de regels dragen hun branchId, de boom en de gekozen variant staan hier
  // (knownbug 105).
  if (schedule.branches && schedule.branches.length > 0) {
    scheduleAttributes['ifcx::ocs::variants'] = {
      branches: schedule.branches,
      ...(schedule.branchesEnabled != null ? { enabled: schedule.branchesEnabled } : {}),
      ...(schedule.activeBranchId ? { activeBranchId: schedule.activeBranchId } : {}),
    };
  }

  // Build the cost item nodes; the schedule refers to the top-level ones by path
  const costItemNodes: IfcxNode[] = [];
  const costItemChildren: Record<string, string> = {};
  for (const [key, item] of childNames(topLevelItems)) {
    costItemChildren[key] = buildCostItemNode(item, childrenByParent, nextPath, costItemNodes, measurementDecimalsOf(schedule));
  }

  // Build schedule node
  const scheduleNode: IfcxNode = {
    path: schedulePath,
    attributes: scheduleAttributes,
  };
  if (Object.keys(costItemChildren).length > 0) {
    scheduleNode.children = costItemChildren;
  }

  // ── Project metrics (building metrics / kengetallen) ──
  const projectProps = schedule.projectProperties ?? createDefaultProjectProperties();
  const grandTotal = getGrandTotal(items);
  const metricsObj: Record<string, unknown> = {};
  for (const prop of projectProps) {
    if (prop.value != null) {
      const key = prop.name.replace(/\s+/g, '_');
      const pricePerUnit = prop.value > 0 && grandTotal > 0 ? grandTotal / prop.value : null;
      metricsObj[key] = {
        value: prop.value,
        unit: prop.unit,
        ...(pricePerUnit != null ? { pricePerUnit: Math.round(pricePerUnit * 100) / 100 } : {}),
      };
    }
  }

  // Build project node
  const projectAttributes: Record<string, unknown> = {
    'bsi::ifc::class': ifcClass('IfcProject'),
    'bsi::ifc::prop::Name': schedule.projectName || schedule.name,
    'bsi::ifc::prop::Description': schedule.description || '',
    'bsi::ifc::prop::Author': schedule.author || '',
    'bsi::ifc::prop::Client': schedule.client || '',
  };

  if (Object.keys(metricsObj).length > 0) {
    projectAttributes['ifcx::ocs::projectMetrics'] = metricsObj;
  }

  const projectNode: IfcxNode = {
    path: projectPath,
    attributes: projectAttributes,
    children: {
      CostSchedules: schedulePath,
    },
  };
  const data: IfcxNode[] = [projectNode, scheduleNode, ...costItemNodes];

  // Add offerte data if available
  if (offerte) {
    const offerteAttributes: Record<string, unknown> = {
      'bsi::ifc::class': ifcClass('IfcApproval'),
      'ifcx::contract::quote': {
        status: 'draft',
        offerteNummer: offerte.offerteNummer,
        offerteDatum: offerte.offerteDatum,
        geldigheid: offerte.geldigheid,
        type: offerte.type,
      },
    };

    if (offerte.geadresseerde) {
      offerteAttributes['ifcx::contract::recipient'] = offerte.geadresseerde;
    }

    if (offerte.betalingstermijnen && offerte.betalingstermijnen.length > 0) {
      offerteAttributes['ifcx::contract::paymentSchedule'] = {
        milestones: offerte.betalingstermijnen.map(t => ({
          description: t.beschrijving,
          percentage: t.percentage,
          notes: t.toelichting,
        })),
      };
    }

    if (offerte.garanties && offerte.garanties.length > 0) {
      offerteAttributes['ifcx::contract::warranties'] = offerte.garanties.map(g => ({
        component: g.onderdeel,
        term: g.termijn,
        notes: g.toelichting,
        linkedCostItemIds: g.linkedCostItemIds,
      }));
    }

    if (offerte.voorwaarden) {
      offerteAttributes['ifcx::contract::conditions'] = {
        text: offerte.voorwaarden,
      };
    }

    // Add offerte as sibling to CostSchedules
    const offertePath = nextPath(schedule.id ? `${schedule.id}-quote` : undefined);
    projectNode.children!['Offerte'] = offertePath;
    data.push({ path: offertePath, attributes: offerteAttributes });
  }

  const doc: IfcxDocument = {
    header: ifcxHeader(`Cost schedule export: ${schedule.name}`),
    imports: [
      { uri: 'https://ifcx.dev/@standards.buildingsmart.org/ifc/core/ifc@v5a.ifcx' },
    ],
    // Alleen de meetregels hebben (nog) een beschrijving; de overige ocs-attributen niet.
    schemas: items.some((i) => i.measurementLines?.length) ? { ...IFCX_MEASUREMENT_SCHEMAS } : {},
    data,
  };

  return JSON.stringify(doc, null, 2);
}

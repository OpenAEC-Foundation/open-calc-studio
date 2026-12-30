import { uiText } from '@/i18n/uiText';
import type { CostItem, CostSchedule } from '@/types/costModel';
import { createDefaultProjectProperties } from '@/types/costModel';
import i18next from 'i18next';
// Eén generator voor GlobalIds: eerste teken 0-3, zoals IFC vraagt (knownbug 153).
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';

/**
 * Empty schedule for initial state before async load.
 *
 * De drie opslag-scalars (uitvoeringskosten/algemeneKosten/winstRisico) vormen
 * het LEGACY 3-opslagmodel dat nog wordt gelezen door rapport-, export- en
 * MCP-lagen. De echte staartberekening draait op de detail-staart-items
 * (createDefaultItems → staart_ak_oa/abk/…): dát is de bron van waarheid.
 *
 * Om te voorkomen dat beide representaties uit elkaar lopen, leiden we de
 * scalars af uit die items (op waarde) i.p.v. losse magische getallen:
 *   - uitvoeringskosten ← ABK-percentage         (staart_abk)
 *   - algemeneKosten    ← AK over onderaanneming  (staart_ak_oa)
 *   - winstRisico       ← winst-percentage        (staart_winst)
 * Let op: winstRisico dekt alléén winst; de aparte risico-opslag (staart_risico,
 * 3%) zit hier bewust niet in — net als in het bestaande gedrag.
 */
export function createDefaultSchedule(): CostSchedule {
  const staart = createDefaultItems();
  const pctOf = (rowType: string): number =>
    staart.find((i) => i.rowType === rowType)?.staartPercentage ?? 0;
  return {
    id: crypto.randomUUID(),
    name: i18next.t('newBudget', { defaultValue: 'New budget' }),
    description: '',
    status: 'DRAFT',
    predefinedType: 'ESTIMATE',
    currency: 'EUR',
    projectName: '',
    projectNumber: '',
    client: '',
    author: '',
    ifcGuid: generateIfcGuid(),
    uitvoeringskosten: pctOf('staart_abk'),
    algemeneKosten: pctOf('staart_ak_oa'),
    winstRisico: pctOf('staart_winst'),
    projectProperties: createDefaultProjectProperties(),
  };
}

/** Default items with staartkosten for a new budget */
export function createDefaultItems(): CostItem[] {
  const makeItem = (rowType: string, description: string, pct: number | null, sortOrder: number): CostItem => ({
    id: crypto.randomUUID(),
    parentId: null,
    sortOrder,
    code: '',
    description,
    unit: pct !== null ? '%' : 'st',
    quantity: pct,
    materialPrice: null,
    laborPrice: null,
    unitPrice: 0,
    total: 0,
    isCollapsed: false,
    depth: 0,
    notes: '',
    ifcGuid: generateIfcGuid(),
    rowType: rowType as any,
    staartPercentage: pct,
    nr: '',
    normQuantity: null,
    normFactor: null,
    normDivisor: null,
    normUnitPrice: null,
    resourceType: null,
    resourceLibraryId: null,
    verrekenbaar: null,
    tariefGroep: null,
  });

  /** The other overheads in the cost price: on the direct costs, not on each other (#385). */
  const onDirectCosts = (item: CostItem): CostItem => ({ ...item, staartBasis: 'kostprijs' });

  return [
    // Only over the subcontracting as it is.
    makeItem('staart_ak_oa', uiText("defaults.subcontractOverhead", "Overheads on subcontracting:"), 9, 9000),
    onDirectCosts(makeItem('staart_abk', uiText("defaults.generalOverhead", "General overheads:"), 6, 9001)),
    onDirectCosts(makeItem('staart_garanties', uiText("defaults.guarantees", "Guarantees:"), 2, 9002)),
    onDirectCosts(makeItem('staart_wvpm', uiText("defaults.preparation", "Work preparation & project management"), 2, 9003)),
    // On the cost price: the direct costs with the overheads above.
    makeItem('staart_risico', uiText("defaults.risk", "Risk:"), 3, 9004),
    makeItem('staart_winst', uiText("defaults.profit", "Profit:"), 5, 9005),
    makeItem('staart_verzekering', uiText("defaults.insurance", "Insurance:"), 0.5, 9006),
    makeItem('staart_btw_laag', uiText("defaults.vatLow", "Low VAT:", { taxName: "__none__" }), 9, 9007),
    makeItem('staart_btw', uiText("defaults.vatHigh", "High VAT:", { taxName: "__none__" }), 21, 9008),
    makeItem('staart_afronding', uiText("defaults.rounding", "Rounding"), null, 9009),
  ];
}


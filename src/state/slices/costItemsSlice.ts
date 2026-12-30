import { perUnitPostIds, withoutQuantityPerParent } from '@/services/calculation/perUnitQuantity';
import { hasHourlyRate } from '@/services/calculation/regelParts';
import { isHourUnit } from '@/services/calculation/labourHours';
import type { StateCreator } from 'zustand';
import { assignBranch } from '@/services/grid/branchAssignment';
import { uiText } from '@/i18n/uiText';
import type { CostItem, CostSchedule, CostUnit, RowType, ExcelLink, QuantityLink, MeasurementLine, MeasurementColumn } from '@/types/costModel';
import { isStagartRowType } from '@/types/costModel';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { isMarkupRow, markupBlocks, ownMarkupType } from '@/services/calculation/markupBlocks';
import { projectCountryOf } from '@/services/project/countryPlan';
import { newEstimateCountry } from '@/services/project/newEstimateCountry';
import { costPriceRowsToAdd, importedTail } from '@/services/project/importedTail';
import i18next from 'i18next';
import { recalculateItems, effectiveTarieven } from '@/services/calculation/calculator';
import { followItemQuantity } from '@/services/calculation/indirectCosts';
import { withVariantTotals } from '@/services/grid/variantTotals';
import { variantItems } from '@/services/grid/variantScope';

/** Met varianten aan: de ids van de actieve variant (uren verdelen raakt alleen die regels). */
function visibleIdsOf(s: { items: CostItem[]; schedule?: CostSchedule }): ReadonlySet<string> | undefined {
  if (!s.schedule?.branchesEnabled || !s.schedule.activeBranchId) return undefined;
  return new Set(variantItems(s.items, s.schedule).map((it) => it.id));
}
import { prorateUrenForTariefGroep, prorateUrenAll, prorateUrenForChapter } from '@/services/calculation/urenProrate';
import { createDefaultItems } from '@/data/defaultBudget';
import { appendHistory, shouldTrackField } from '@/services/history/itemHistory';
import { getCachedOsUsername } from '@/services/system/osUser';
import { buildGridRows } from '@/services/grid/gridRows';
import { captureQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { measurementDecimalsOf, measurementSum, quantityMatchesLines, sameQuantity } from '@/services/measurement/measurementLines';
import { postHasReferences, resolveLinesForPost, withReferenceHistory } from '@/services/measurement/measurementRefs';
// Eén generator voor GlobalIds: eerste teken 0-3, zoals IFC vraagt (knownbug 153).
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';

function generateId(): string {
  return crypto.randomUUID();
}


export interface CostItemsSlice {
  items: CostItem[];
  setItems: (items: CostItem[]) => void;
  addItem: (parentId: string | null, afterIndex?: number) => string;
  addChapter: (parentId: string | null, afterItemId?: string) => string;
  addBewakingspost: (parentId: string, afterItemId?: string) => string;
  addRegel: (parentId: string, afterItemId?: string) => string;
  /**
   * Voeg een rekenregel toe "direct onder" het gegeven item — de gedeelde
   * actie achter de +-knop bij de rij én de lint-knoppen:
   *  - regel → als broertje direct onder die regel
   *  - begrotings-/bewakingspost → als laatste regel ín die post
   *  - hoofdstuk → in de laatste post van dat hoofdstuk (of maakt er één aan)
   *  - null / lege begroting → maakt hoofdstuk + post + regel aan
   */
  insertRegelBelow: (itemId: string | null) => string;
  addTekstregel: (parentId: string, afterItemId?: string) => string;
  addWitregel: (parentId: string | null, afterItemId?: string) => string;
  deleteItem: (id: string) => void;
  /** Meerdere rijen (met hun onderliggende rijen) in één keer verwijderen: één herberekening. */
  deleteItems: (ids: string[]) => void;
  updateItem: (id: string, field: string, value: string | number | null | boolean | CostUnit | ExcelLink | QuantityLink) => void;
  /** Meerdere velden of rijen in één keer wijzigen, met dezelfde regels als updateItem: één herberekening. */
  updateItems: (patches: { id: string; field: string; value: string | number | null | boolean | CostUnit | ExcelLink | QuantityLink }[]) => void;
  /**
   * Meetregels van een (bewakings)post zetten (#96). De hoeveelheid van de
   * post wordt de som van de regels, en de middelen eronder die hetzelfde
   * aantal hadden als de post schalen mee, zodat het totaal meebeweegt.
   * Een andere bron voor de hoeveelheid (Excel-, rekenblad-, PDF- of
   * IFC-koppeling) vervalt. `null` of een lege lijst haalt de regels weg en
   * laat de hoeveelheid staan.
   */
  /**
   * Meetregels van een post zetten; de hoeveelheid wordt hun som. Met
   * `columns` ook de eigen kolommen (#139); een lege lijst haalt ze weg.
   * Zonder regels gaan ook de eigen kolommen weg.
   */
  setMeasurementLines: (id: string, lines: MeasurementLine[] | null, columns?: MeasurementColumn[]) => void;
  /** Assign selected rows and all descendants as one undoable edit (#150). */
  assignItemsToBranch: (ids: string[], branchId: string) => void;
  moveItems: (ids: string[], targetId: string, position: 'before' | 'after' | 'inside') => void;
  /**
   * Moves a markup before or after another markup (#189); not tax or rounding rows.
   * Markups are calculated from top to bottom, so this changes the cascade.
   */
  moveMarkup: (id: string, targetId: string, position: 'before' | 'after') => void;
  /**
   * Adds a markup of 0 % (#189) and returns its id. By default below the other
   * markups, above rounding and tax, calculated on everything above it. With
   * `inCostPrice` it goes below the markups that make the cost price and is
   * calculated on the direct costs. The person can change the base afterwards.
   * An estimate without any tail row (an import) also gets the tax rows of its
   * country and the rounding (#330).
   */
  addMarkup: (description: string, inCostPrice?: boolean) => string;
  /**
   * Give an estimate without a cost price one (#383): the standard overheads of its country at 0 %,
   * above the markups it has. The total stays the same. Does nothing when there is nothing to add.
   */
  addCostPrice: () => void;
  indentItem: (id: string) => void;
  outdentItem: (id: string) => void;
  toggleCollapse: (id: string) => void;
  /** Klap alleen de meetregels van een post in of uit (#96); de middelen blijven staan. */
  toggleMeasurementLines: (id: string) => void;
  /** Alle meetregels in- of uitklappen (alleen weergave, geen undo-stap). */
  setAllMeasurementLinesCollapsed: (collapsed: boolean) => void;
  /**
   * Toon een rij in het raster: klap de bovenliggende rijen open, ga naar het
   * raster en selecteer de rij. Geeft false terug als de rij niet bestaat of
   * door een kapotte ouderketen niet getoond kan worden.
   */
  revealItem: (id: string) => boolean;
  /**
   * Klap alle bewakingsposten in één keer in of uit (lint-knop): zijn er nog
   * uitgeklapte bewakingsposten, dan gaan ze allemaal dicht; anders allemaal
   * open. Geeft terug of ze nu ingeklapt zijn.
   */
  toggleAllBewakingspostenCollapsed: () => boolean;
  /**
   * Klap de hele begroting in tot een gekozen niveau:
   * - 'hoofdstuk': alleen de top-hoofdstukken zichtbaar
   * - 'paragraaf': sub-hoofdstukken dicht, top-hoofdstukken open
   * - 'begrotingspost': posten dicht (regels/bewakingsposten verborgen)
   * - 'bewakingspost': bewakingsposten dicht, de rest open
   * - 'alles': alles openklappen
   */
  collapseToLevel: (niveau: 'hoofdstuk' | 'paragraaf' | 'begrotingspost' | 'bewakingspost' | 'alles') => void;
  /**
   * Vermenigvuldig alle prijsvelden (prijs/middel, materiaal, arbeid) met een
   * factor — bv. 1.10 voor +10%. Staart-percentages blijven ongemoeid; de
   * totalen worden herrekend.
   */
  scaleAllPrices: (factor: number, scope?: ScaleScope) => void;
  recalculate: () => void;
  /**
   * Proportionally rescale `normQuantity` of all `regel` items with the given
   * tariefGroep so that the sum of their uren equals `newTotal`.
   *
   * Used by the WPCalc "Uren" overview where the user can edit a group total
   * to redistribute hours over the underlying regels naar rato.
   */
  prorateUrenByTariefGroep: (tariefGroep: 'A' | 'B' | 'C' | null, newTotal: number) => void;
  /** Rescale normQuantity of ALL regels so the grand-total uren equals newTotal. */
  prorateUrenTotal: (newTotal: number) => void;
  /** Rescale normQuantity of all regel descendants in a chapter so its total uren equals newTotal. */
  prorateUrenForChapter: (chapterId: string, newTotal: number) => void;
  getVisibleItems: () => CostItem[];
  /**
   * De gerenderde grid-rijenlijst: getVisibleItems() minus staart-rijen,
   * met branch-filtering en (in WPCalc-weergave) hoofdstuk-footerrijen.
   * `activeRow`/selectie-indices horen bij DEZE lijst — gebruik deze om
   * een rij-index naar een item te vertalen, nooit getVisibleItems().
   */
  getGridRows: () => CostItem[];
}

/** Find the insert index after the given item's subtree, or at end of parent's children */
export function findInsertIndex(items: CostItem[], parentId: string | null, afterItemId?: string): number {
  if (afterItemId) {
    const afterIdx = items.findIndex((i) => i.id === afterItemId);
    if (afterIdx >= 0) {
      const afterItem = items[afterIdx];
      // Skip past the entire subtree of afterItem
      let endIdx = afterIdx + 1;
      while (endIdx < items.length && items[endIdx].depth > afterItem.depth) {
        endIdx++;
      }
      return endIdx;
    }
  }
  // Fallback: insert after the last child of parent (or at end)
  if (parentId) {
    const parentIdx = items.findIndex((i) => i.id === parentId);
    if (parentIdx >= 0) {
      const parentItem = items[parentIdx];
      let endIdx = parentIdx + 1;
      while (endIdx < items.length && items[endIdx].depth > parentItem.depth) {
        endIdx++;
      }
      return endIdx;
    }
  }
  return items.length;
}

/**
 * Een nieuwe rij hoort bij de variant van zijn ouder (knownbug 163); zonder
 * ouder, of onder een ouder zonder variant, krijgt hij er geen.
 */
export function withParentBranch(item: CostItem, items: CostItem[]): CostItem {
  const branchId = item.parentId ? items.find((i) => i.id === item.parentId)?.branchId : undefined;
  return branchId ? { ...item, branchId } : item;
}

export function createDefaultItem(parentId: string | null, sortOrder: number, depth: number, rowType: RowType = 'begrotingspost'): CostItem {
  return {
    id: generateId(),
    parentId,
    sortOrder,
    code: '',
    description: '',
    unit: 'st',
    quantity: null,
    materialPrice: null,
    laborPrice: null,
    unitPrice: 0,
    total: 0,
    isCollapsed: false,
    depth,
    notes: '',
    ifcGuid: generateIfcGuid(),
    rowType,
    staartPercentage: null,
    nr: '',
    normQuantity: null,
    normFactor: null,
    normDivisor: null,
    normUnitPrice: null,
    resourceType: null,
    resourceLibraryId: null,
    verrekenbaar: rowType === 'chapter' ? 'V' : null,
    tariefGroep: null,
  };
}

/** Waarde die een veld van een post of regel kan krijgen. */
type ItemFieldValue = string | number | null | boolean | CostUnit | ExcelLink | QuantityLink;

/**
 * Eén veld van één rij wijzigen, met alle regels die daarbij horen (loon dat
 * vervalt, meetregels die wegvallen, historie). Zonder herberekening: die doet
 * de aanroeper één keer, ook als er veel rijen tegelijk wijzigen.
 */
function applyFieldUpdate(item: any, field: string, value: ItemFieldValue, s: any, historyUser: string, historyNow: number): any {
    const updated = { ...item, [field]: value };
    if (item.priceOrigin && ['normUnitPrice', 'materialPrice', 'laborPrice', 'unit'].includes(field) && item[field] !== value) {
      updated.priceOrigin = { ...item.priceOrigin, locked: true };
    }
    // Norm leegmaken op een regel met tariefgroep: het loon kwam uit
    // norm × tarief, dus dat vervalt ook — net als bij norm 0 (knownbug 7).
    if (field === 'normQuantity' && value == null && item.rowType === 'regel' && hasHourlyRate(item) && item.normQuantity != null) {
      updated.laborPrice = null;
    }
    // Tariefgroep of eigen uurloon weghalen op een regel met norm: ook dan
    // kwam het loon uit norm × tarief en vervalt het, tenzij het andere
    // uurloon nog staat; anders bleef het oude loon staan.
    if ((field === 'tariefGroep' || field === 'labourRate') && (value == null || value === '') && item.rowType === 'regel'
      && hasHourlyRate(item) && !hasHourlyRate(updated) && item.normQuantity != null) {
      updated.laborPrice = null;
    }
    // In UI-2 is de norm "uren per eenheid". Een regel zonder soort en
    // zonder groep wordt dan arbeid, zodat zijn uren meetellen
    // (labourHours.ts telt een norm zonder soort niet als uren). Geen
    // tariefgroep zetten: dat rekent loon bij en verandert het totaal.
    if (field === 'normQuantity' && value != null && item.rowType === 'regel' && (s as any).gridView === 'wpcalc'
      && !item.resourceType && !item.tariefGroep) {
      updated.resourceType = 'arbeid';
    }
    // Een regel die zijn post met een vaste verhouding volgt (#233): een ander
    // getal intypen of een koppeling kiezen stopt dat voor deze regel.
    if ((field === 'quantity' && !sameQuantity(item.quantity, value as number | null)) || ((field === 'excelLink' || field === 'quantityLink') && value)) {
      delete updated.quantityPerParent;
    }
    if (field === 'quantityLink') updated.quantityOrigin = value ? captureQuantityOrigin(value as QuantityLink, s) : undefined;
    // Een andere hoeveelheid dan de som van de meetregels: de regels
    // kloppen dan niet meer en vervallen (#96). De grid vraagt dat
    // eerst; andere wegen (paneel, MCP, koppelingen) volgen dezelfde regel.
    // Precies de som intypen houdt ze juist (een bestand van buiten kan iets afwijken).
    if (field === 'quantity' && item.measurementLines?.length && !sameQuantity(item.quantity, value as number | null)
      && !quantityMatchesLines({ quantity: value as number | null, measurementLines: item.measurementLines }, measurementDecimalsOf(s.schedule))) {
      delete updated.measurementLines;
      delete updated.measurementColumns;
    }
    // Een koppeling (Excel, PDF, IFC, deelblad) wordt de bron van de
    // hoeveelheid; meetregels en een koppeling gaan niet samen, net als
    // andersom in setMeasurementLines. De UI vraagt het eerst.
    if ((field === 'excelLink' || field === 'quantityLink') && value && item.measurementLines?.length) {
      delete updated.measurementLines;
      delete updated.measurementColumns;
    }
    // Wijzigingshistorie: leg bewerkbare waarde-velden vast (wie/wanneer/wat)
    if (shouldTrackField(field)) {
      updated.history = appendHistory(item, field, item[field], value, historyUser, historyNow);
    }
    // Sync staartPercentage when quantity changes on staart rows
    if (field === 'quantity' && item.rowType.startsWith('staart_')) {
      updated.staartPercentage = value;
    }
    // Arbeid in uren: tariefgroep A en norm 1, zodat de regel het groepstarief
    // rekent. Eenheid uur maakt een regel niet meer zelf arbeid: wie materieel
    // in uren huurt, kreeg dan loon en arbeidsuren (#165). Dus pas als de regel
    // uur én soort Arbeid heeft, in welke volgorde je ze ook kiest.
    // Alleen op een regel zonder norm en zonder prijs: anders rekent de
    // tariefgroep een uurloon bij en verandert het totaal (knownbugs 5), of
    // wordt een bewuste norm 0 een 1 (knownbugs 6).
    // Elke schrijfwijze van uren telt (uur, uren, u., h): zo werken geïmporteerde
    // regels hetzelfde als met de keuze uit de lijst.
    if ((field === 'unit' || field === 'resourceType') && item.rowType === 'regel'
      && isHourUnit(updated.unit) && updated.resourceType === 'arbeid') {
      const heeftPrijs = !!(updated.normUnitPrice || updated.materialPrice || updated.laborPrice);
      if (updated.normQuantity == null && !heeftPrijs) {
        // Met een eigen uurloon geen groep erbij: dat uurloon geldt al.
        if (!updated.tariefGroep && updated.labourRate == null) updated.tariefGroep = 'A';
        updated.normQuantity = 1;
      }
    }
    // Andersom (knownbug 266): de eenheid gaat van uur af terwijl groep A en
    // norm 1 er nog precies zo staan als hierboven ingevuld. Dan vervallen
    // ze weer, met het loon dat eruit kwam. Een zelf gekozen groep, norm,
    // uurloon of prijs blijft staan.
    const leavesHours = field === 'unit' && item.rowType === 'regel' && isHourUnit(item.unit) && !isHourUnit(updated.unit);
    if (leavesHours
      && item.resourceType === 'arbeid' && item.tariefGroep === 'A' && item.normQuantity === 1
      && item.labourRate == null && !item.normFactor && !item.normUnitPrice && !item.materialPrice) {
      updated.tariefGroep = null;
      updated.normQuantity = null;
      updated.laborPrice = null;
    }
    // Uurloon kiezen op een arbeidsregel in uren zonder norm (#173): het
    // uurloon wordt de prijs, met norm 1 (zichtbaar). Anders telde het niet
    // mee en leek groep A toch gekozen. Alleen zonder prijs: een prijs laat
    // de app nooit stil vallen. Het grid vraagt dat eerst en zet dan zelf om
    // (convertToHourLine); paneel, assistent en MCP laten de prijs staan.
    // Materieel in uren blijft buiten schot (#165), net als een regel in m².
    if ((field === 'tariefGroep' || field === 'labourRate') && value != null && value !== ''
      && item.rowType === 'regel' && (!updated.resourceType || updated.resourceType === 'arbeid')
      && isHourUnit(updated.unit) && updated.normQuantity == null
      && !updated.normUnitPrice && !updated.materialPrice && !updated.laborPrice) {
      updated.normQuantity = 1;
      if (!updated.resourceType) updated.resourceType = 'arbeid';
    }
    return updated;
}

export interface ItemPatch { id: string; field: string; value: ItemFieldValue }

/** Wat `scaledPrices` overslaat. Lijsten, geen Sets: zo blijft de actie als JSON aan te roepen (desktopActions.json). */
export interface ScaleScope {
  /** Alleen deze rijen; de tarieven van de groepen gelden altijd voor de hele begroting. */
  rowIds: readonly string[];
  /** Van deze rijen blijft de prijs staan; alleen het loon schaalt mee. */
  keepPriceOf: readonly string[];
  /** Uurlonen en tarieven blijven staan. */
  keepWages: boolean;
}

/** Alle prijzen en uurlonen maal `factor`; percentages blijven. Alleen rekenen, de store verandert niet. */
export function scaledPrices(
  { items, schedule }: { items: CostItem[]; schedule: CostSchedule }, factor: number, scope?: ScaleScope,
): { items: CostItem[]; tarieven: ReturnType<typeof effectiveTarieven> } {
  const schaal = (v: number | null): number | null => (v == null ? null : v * factor);
  // Arbeid op een regel met tariefgroep wordt bij elke bewerking opnieuw
  // norm ÷ capaciteit × tarief. Alleen laborPrice schalen werd dus bij de
  // volgende bewerking teruggedraaid: schaal de tarieven mee (knownbug 8).
  // Ook zonder eigen tarieven (nieuwe begroting) rekent elke bewerking met de
  // standaardtarieven, dus die worden dan geschaald en vastgelegd. Op centen.
  const wages = !scope?.keepWages;
  const inScope = scope && new Set(scope.rowIds);
  const keepPriceOf = new Set(scope?.keepPriceOf);
  const tarieven = Object.fromEntries(
    Object.entries(effectiveTarieven(schedule)).map(([k, v]) => [k, wages ? Math.round(v * factor * 100) / 100 : v]),
  ) as ReturnType<typeof effectiveTarieven>;
  return { tarieven, items: recalculateItems(items.map((item) => {
    if (item.rowType.startsWith('staart_')) return item; // percentages, geen prijzen
    if (inScope && !inScope.has(item.id)) return item;
    if (item.normUnitPrice == null && item.materialPrice == null && item.laborPrice == null && item.labourRate == null) return item;
    return {
      ...item,
      ...(keepPriceOf.has(item.id) ? {} : { normUnitPrice: schaal(item.normUnitPrice), materialPrice: schaal(item.materialPrice) }),
      ...(wages ? { laborPrice: schaal(item.laborPrice) } : {}),
      // Een eigen uurloon schaalt mee, op centen zoals de tarieven;
      // anders draait de volgende herberekening het loon terug.
      ...(wages && item.labourRate != null ? { labourRate: Math.round(item.labourRate * factor * 100) / 100 } : {}),
    };
  }), tarieven, schedule?.priceRounding, schedule?.measurementDecimals) };
}

/**
 * De rijen na deze wijzigingen, in één keer doorgerekend; `null` als geen rij veranderde.
 * De store en de opdrachten (src/commands) wijzigen rijen zo volgens dezelfde regels.
 */
export function patchedItems(
  s: { items: CostItem[]; schedule?: CostSchedule; [key: string]: unknown }, patches: ItemPatch[],
): CostItem[] | null {
  const historyUser = getCachedOsUsername();
  const historyNow = Date.now();
  // Per rij de wijzigingen in volgorde, zoals losse updateItem-aanroepen.
  const byId = new Map<string, ItemPatch[]>();
  for (const patch of patches) {
    const list = byId.get(patch.id);
    if (list) list.push(patch); else byId.set(patch.id, [patch]);
  }
  const edited = new Set<string>();
  const next = s.items.map((item) => {
    const list = byId.get(item.id);
    if (!list) return item;
    let updated = item;
    for (const { field, value } of list) {
      if (field === 'verrekenbaar' && updated.rowType !== 'chapter') continue;
      updated = applyFieldUpdate(updated, field, value, s, historyUser, historyNow);
    }
    if (updated !== item) edited.add(item.id);
    return updated;
  });
  if (edited.size === 0) return null;
  // Eén herberekening voor alle rijen samen (knownbug 224).
  return withReferenceHistory(s.items, recalculateItems(
    followItemQuantity(s.items, next, edited),
    effectiveTarieven(s.schedule),
    s.schedule?.priceRounding,
    s.schedule?.measurementDecimals,
  ), null, historyUser, historyNow, (item) => postHasReferences(item) && !edited.has(item.id));
}

/**
 * De rijen met deze meetregels op een post, doorgerekend; `null` als de rij geen post is.
 * Zonder store, zodat de rekendienst dezelfde regels volgt (#273).
 */
export function itemsWithMeasurementLines(
  s: { items: CostItem[]; schedule: CostSchedule }, id: string, lines: MeasurementLine[] | null, columns?: MeasurementColumn[],
): CostItem[] | null {
  const post = s.items.find((i) => i.id === id);
  if (!post || (post.rowType !== 'begrotingspost' && post.rowType !== 'bewakingspost')) return null;
  // Vakken met een verwijzing (#45) meteen doorrekenen, zodat de hoeveelheid,
  // de historie en de middelen de goede waarde krijgen.
  const decimals = measurementDecimalsOf(s.schedule);
  // Nieuwe eigen kolommen eerst op de post: verwijzingen ernaar rekenen dan mee.
  const withColumns = (item: CostItem): CostItem => {
    if (columns === undefined) return item;
    if (columns.length > 0) return { ...item, measurementColumns: columns };
    const { measurementColumns: _gone, ...rest } = item;
    return rest;
  };
  const itemsForRefs = columns === undefined ? s.items : s.items.map((i) => (i.id === id ? withColumns(i) : i));
  if (lines?.length) lines = resolveLinesForPost(itemsForRefs, id, lines, decimals);
  if (!lines || lines.length === 0) {
    return s.items.map((item) => {
      if (item.id !== id) return item;
      const { measurementLines: _dropped, measurementColumns: _columns, ...rest } = item;
      return rest;
    });
  }
  const newLines = lines;
  const historyUser = getCachedOsUsername();
  const historyNow = Date.now();
  const oldQty = post.quantity;
  const newQty = measurementSum(newLines, decimals);
  const changed = !sameQuantity(oldQty, newQty);
  // Middelen volgen alleen een echt aantal: vanaf leeg of 0 zou elk middel
  // met aantal 0 of leeg (bv. een 0%-regel uit BC3) ineens meetellen.
  // Een post met vaste verhoudingen (#233): die regels zet de herberekening, de andere staan vast.
  // Alleen de eigen prijs met indirecte kosten volgt ook dan (followItemQuantity).
  const scaleResources = changed && oldQty != null && oldQty !== 0 && !perUnitPostIds(s.items).has(id);
  return withReferenceHistory(s.items, recalculateItems(
    followItemQuantity(s.items, s.items.map((item): CostItem => {
      if (item.id === id) {
        const updated: CostItem = { ...withColumns(item), measurementLines: newLines, quantity: newQty, excelLink: null, quantityLink: null, quantityOrigin: undefined };
        if (changed) updated.history = appendHistory(item, 'quantity', item.quantity, newQty, historyUser, historyNow);
        return updated;
      }
      // Middelen die het aantal van de post volgden, volgen het nieuwe.
      // Dat is dezelfde afspraak als bij de BC3-export: een regel met het
      // aantal van de post geldt per eenheid van de post (rendement).
      if (scaleResources && item.parentId === id && item.rowType === 'regel' && sameQuantity(item.quantity, oldQty)) {
        return { ...item, quantity: newQty };
      }
      return item;
    }), new Set([id])),
    effectiveTarieven(s.schedule),
    s.schedule?.priceRounding,
    s.schedule?.measurementDecimals,
  ), id, historyUser, historyNow);
}

// De rijenlijst wordt per wijziging tientallen keren gevraagd (lint, paneel,
// statusbalk, toetsen). Eén keer opbouwen per items-lijst; die verandert nooit
// ter plekke. Wie de lijst krijgt, mag hem niet wijzigen.
const visibleItemsCache = new WeakMap<CostItem[], CostItem[]>();
const gridRowsCache = new WeakMap<CostItem[], { scope: unknown[]; rows: CostItem[] }>();

export const createCostItemsSlice: StateCreator<CostItemsSlice> = (set, get) => {
  /**
   * Afrondingsregel van de begroting (#83). Elke herberekening geeft hem mee:
   * zonder rekent recalculateItems onafgerond en zet de eerste bewerking de
   * afronding van een BC3-begroting stil terug.
   */
  const priceRounding = () => (get() as any).schedule?.priceRounding ?? null;
  /** Decimalen van de afmetingenstaat (#139); om dezelfde reden bij elke herberekening. */
  const measurementDecimals = () => (get() as any).schedule?.measurementDecimals as number | undefined;
  /** Mark the active document as modified */
  /**
   * Na in- of uitklappen verschuiven de rij-nummers in het raster. Een
   * selectiebereik bestaat uit rij-nummers en zou dan naar ándere rijen wijzen
   * (Delete zou daar werken): terug naar alleen de actieve cel. De actieve rij
   * volgt zijn item; is dat nu verborgen (zijn hoofdstuk ging dicht), dan gaat
   * de selectie naar de dichtstbijzijnde zichtbare ouder.
   */
  /**
   * Na verplaatsen staan de rijen op andere rij-nummers. De selectie blijft
   * op de verplaatste rijen (anders zou een Delete direct na het slepen
   * ándere rijen raken). Zijn ze niet te zien (in een dichte map gezet), dan
   * gaat de selectie naar de dichtstbijzijnde zichtbare ouder.
   */
  const selectMovedRows = (movedIds: string[]) => {
    const s = get() as any; // volledige AppStore at runtime (selectie)
    if (!s.getGridRows || movedIds.length === 0) return;
    const rows: { id: string }[] = s.getGridRows();
    const rowOf = new Map(rows.map((r, row) => [r.id, row]));
    const indices = movedIds
      .map((movedId) => rowOf.get(movedId) ?? -1)
      .filter((row) => row >= 0)
      .sort((a, b) => a - b);
    if (indices.length === 0) {
      set({ activeItemId: movedIds[0] } as Partial<CostItemsSlice>);
      keepSelectionAfterFold();
      return;
    }
    const first = indices[0], last = indices[indices.length - 1];
    // Een bereik alleen als de rijen ook echt aaneensluiten.
    const range = indices.length > 1 && last - first === indices.length - 1;
    set({
      activeItemId: rows[first].id, activeRow: first,
      selectionStart: range ? first : null, selectionEnd: range ? last : null,
      cellSelectionStart: null, cellSelectionEnd: null,
    } as Partial<CostItemsSlice>);
  };

  const keepSelectionAfterFold = () => {
    set({ selectionStart: null, selectionEnd: null, cellSelectionStart: null, cellSelectionEnd: null } as Partial<CostItemsSlice>);
    const s = get() as any; // volledige AppStore at runtime (selectie)
    if (!s.activeItemId || !s.getGridRows) return;
    const rows: { id: string }[] = s.getGridRows();
    const rowOf = (rowId: string) => rows.findIndex((r) => r.id === rowId);
    const byId = new Map<string, CostItem>(s.items.map((i: CostItem) => [i.id, i]));
    let id: string | null = s.activeItemId;
    const seen = new Set<string>();
    while (id && rowOf(id) < 0 && !seen.has(id)) {
      seen.add(id);
      id = byId.get(id)?.parentId ?? null;
    }
    const row = id ? rowOf(id) : -1;
    if (row < 0) return;
    if (id !== s.activeItemId || row !== s.activeRow) {
      set({ activeItemId: id, activeRow: row } as Partial<CostItemsSlice>);
    }
  };

  const markModified = () => {
    const s = get() as any; // full AppStore at runtime
    if (s.activeDocumentId && s.updateDocument) {
      s.updateDocument(s.activeDocumentId, { isModified: true });
    }
  };

  return {
  // priceRounding: n.v.t. — nieuwe lege begroting heeft nog geen afrondingsregel
  items: recalculateItems(createDefaultItems()),

  // Met de tarieven van het schema, net als elke bewerking: zonder rekende
  // ongedaan maken arbeid met oude prijzen door terwijl de tarieven al nieuw
  // waren, en sprong de volgende losse bewerking stil naar een ander bedrag
  // (knownbug 10). Regels zonder norm houden hun direct ingevulde uurloon.
  setItems: (items) => set((s: any) => ({ items: recalculateItems(items, effectiveTarieven(s.schedule), s.schedule?.priceRounding, s.schedule?.measurementDecimals) })),

  addItem: (parentId, afterIndex) => {
    const state = get();
    const siblings = state.items.filter((i) => i.parentId === parentId);
    const depth = parentId ? (state.items.find((i) => i.id === parentId)?.depth ?? 0) + 1 : 0;
    const sortOrder = afterIndex !== undefined ? afterIndex + 1 : siblings.length;
    const newItem = withParentBranch(createDefaultItem(parentId, sortOrder, depth), state.items);

    // Insert at correct position in flat array
    let insertIndex = state.items.length;
    if (afterIndex !== undefined) {
      const siblingItems = state.items.filter((i) => i.parentId === parentId);
      if (siblingItems[afterIndex]) {
        const afterItem = siblingItems[afterIndex];
        const flatIdx = state.items.indexOf(afterItem);
        // Find end of afterItem's subtree
        let endIdx = flatIdx + 1;
        while (endIdx < state.items.length && state.items[endIdx].depth > afterItem.depth) {
          endIdx++;
        }
        insertIndex = endIdx;
      }
    }

    const newItems = [...state.items];
    newItems.splice(insertIndex, 0, newItem);
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    return newItem.id;
  },

  addChapter: (parentId, afterItemId) => {
    const state = get();
    const depth = parentId ? (state.items.find((i) => i.id === parentId)?.depth ?? 0) + 1 : 0;
    const siblings = state.items.filter((i) => i.parentId === parentId);
    const newItem: CostItem = {
      ...createDefaultItem(parentId, siblings.length, depth, 'chapter'),
      description: i18next.t('newChapter', { defaultValue: 'New chapter' }),
    };
    const newItems = [...state.items];
    newItems.splice(findInsertIndex(state.items, parentId, afterItemId), 0, withParentBranch(newItem, state.items));
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    return newItem.id;
  },

  addBewakingspost: (parentId, afterItemId) => {
    const state = get();
    const parent = state.items.find((i) => i.id === parentId);
    if (!parent) return '';
    const depth = parent.depth + 1;
    const siblings = state.items.filter((i) => i.parentId === parentId);
    const newItem: CostItem = {
      ...createDefaultItem(parentId, siblings.length, depth, 'bewakingspost'),
      description: i18next.t('newMonitorPost', { defaultValue: 'New monitoring item' }),
    };
    const newItems = [...state.items];
    newItems.splice(findInsertIndex(state.items, parentId, afterItemId), 0, withParentBranch(newItem, state.items));
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    return newItem.id;
  },

  addRegel: (parentId, afterItemId) => {
    const state = get();
    const parent = state.items.find((i) => i.id === parentId);
    if (!parent) return '';
    const depth = parent.depth + 1;
    const siblings = state.items.filter((i) => i.parentId === parentId);
    const newItem: CostItem = {
      ...createDefaultItem(parentId, siblings.length, depth, 'regel'),
      description: i18next.t('newCalculationRule', { defaultValue: 'New calculation line' }),
    };
    const newItems = [...state.items];
    newItems.splice(findInsertIndex(state.items, parentId, afterItemId), 0, withParentBranch(newItem, state.items));
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    return newItem.id;
  },

  insertRegelBelow: (itemId) => {
    const state = get();
    const item = itemId ? state.items.find((i) => i.id === itemId) : undefined;

    // Lege begroting of geen item: hoofdstuk + post + regel aanmaken.
    if (!item || state.items.length === 0) {
      const chapterId = state.addChapter(null);
      const postId = state.addItem(chapterId);
      return get().addRegel(postId);
    }

    // Vind de post (begrotings-/bewakingspost) waar de regel in hoort.
    let parentId = '';
    if (item.rowType === 'bewakingspost' || item.rowType === 'begrotingspost') {
      parentId = item.id;
    } else if (item.rowType === 'chapter') {
      // Op een hoofdstuk: laatste post-kind gebruiken of er één aanmaken.
      const child = state.items
        .filter((i) => i.parentId === item.id && (i.rowType === 'begrotingspost' || i.rowType === 'bewakingspost'))
        .pop();
      parentId = child ? child.id : state.addItem(item.id);
    } else {
      // Regel/tekstregel/witregel: loop omhoog naar de dichtstbijzijnde post.
      let current: CostItem | undefined = item;
      while (current) {
        if (current.rowType === 'bewakingspost' || current.rowType === 'begrotingspost') {
          parentId = current.id;
          break;
        }
        current = state.items.find((i) => i.id === current!.parentId);
      }
    }
    if (!parentId) return '';
    // afterItemId = het aangeklikte item → de regel komt direct onder zijn
    // subtree. Bij een hoofdstuk: gewoon achteraan in de gevonden post.
    return get().addRegel(parentId, item.rowType === 'chapter' ? undefined : item.id);
  },

  addTekstregel: (parentId, afterItemId) => {
    const state = get();
    const parent = state.items.find((i) => i.id === parentId);
    if (!parent) return '';
    const depth = parent.depth + 1;
    const siblings = state.items.filter((i) => i.parentId === parentId);
    const newItem: CostItem = {
      ...createDefaultItem(parentId, siblings.length, depth, 'tekstregel'),
      description: '',
    };
    const newItems = [...state.items];
    newItems.splice(findInsertIndex(state.items, parentId, afterItemId), 0, withParentBranch(newItem, state.items));
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    return newItem.id;
  },

  addWitregel: (parentId, afterItemId) => {
    const state = get();
    const depth = parentId ? (state.items.find((i) => i.id === parentId)?.depth ?? 0) + 1 : 0;
    const newItem: CostItem = {
      ...createDefaultItem(parentId, 0, depth, 'witregel'),
      description: '',
    };
    const newItems = [...state.items];
    newItems.splice(findInsertIndex(state.items, parentId, afterItemId), 0, withParentBranch(newItem, state.items));
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    return newItem.id;
  },

  deleteItem: (id) => get().deleteItems([id]),

  deleteItems: (ids) => {
    if (ids.length === 0) return;
    const state = get();
    // Eén ouder→kinderen-kaart en een eigen stapel: voorheen werd per kind de
    // hele lijst gefilterd (kwadratisch) en recursief afgelopen (knownbug 225).
    const childrenOf = new Map<string, string[]>();
    for (const item of state.items) {
      const parentId = item.parentId;
      if (!parentId) continue;
      const list = childrenOf.get(parentId);
      if (list) list.push(item.id); else childrenOf.set(parentId, [item.id]);
    }
    const idsToDelete = new Set<string>(ids);
    const stack = [...ids];
    while (stack.length) {
      for (const childId of childrenOf.get(stack.pop()!) ?? []) {
        if (idsToDelete.has(childId)) continue;
        idsToDelete.add(childId);
        stack.push(childId);
      }
    }
    // Eén herberekening voor alle rijen samen (knownbug 224).
    set({ items: recalculateItems(state.items.filter((i) => !idsToDelete.has(i.id)), undefined, priceRounding(), measurementDecimals()) });
    markModified();
  },

  assignItemsToBranch: (ids, branchId) => {
    const state = get() as any;
    const assigned = assignBranch(state.items, state.schedule, ids, branchId);
    if (assigned === state.items) return;
    state.pushHistory(state.items, uiText('branches.assign', 'Assign to variant (including child rows)'));
    set({ items: recalculateItems(assigned, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    // Assignment may hide the selected rows in the currently chosen variant.
    selectMovedRows(ids);
    const current = get() as any;
    const rows = current.getGridRows();
    if (!rows.some((row: CostItem) => row.id === current.activeItemId)) {
      current.setActiveCell(Math.max(0, Math.min(current.activeRow, rows.length - 1)), current.activeCol);
    }
  },

  updateItem: (id, field, value) => {
    // Verrekenbaar only allowed on chapter rows
    if (field === 'verrekenbaar') {
      const item = get().items.find((i) => i.id === id);
      if (item && item.rowType !== 'chapter') return;
    }
    // Een notitie telt nergens in mee (rekenen, nummering, verwijzingen,
    // varianten): dan hoeft de begroting niet doorgerekend te worden.
    if (field === 'notes') {
      set((s: any) => ({
        items: s.items.map((item: any) => item.id === id ? applyFieldUpdate(item, field, value, s, getCachedOsUsername(), Date.now()) : item),
      }));
      markModified();
      return;
    }
    const state = get() as any;
    const tarieven = (field === 'tariefGroep' || field === 'normQuantity')
      ? effectiveTarieven(state.schedule)
      : undefined;
    const historyUser = getCachedOsUsername();
    const historyNow = Date.now();
    const edited = new Set([id]);
    set((s: any) => ({
      // Posten die via een verwijzing (#45) meeveranderen, krijgen ook een regel in hun historie (#139).
      items: withReferenceHistory(s.items, recalculateItems(
        followItemQuantity(s.items, s.items.map((item: any) => item.id === id ? applyFieldUpdate(item, field, value, s, historyUser, historyNow) : item), edited),
        tarieven ?? effectiveTarieven(s.schedule),
        s.schedule?.priceRounding,
        s.schedule?.measurementDecimals,
      ), id, historyUser, historyNow),
    }));
    markModified();
  },

  updateItems: (patches) => {
    if (patches.length === 0) return;
    set((s: any) => { const items = patchedItems(s, patches); return items ? { items } : {}; });
    markModified();
  },

  setMeasurementLines: (id, lines, columns) => {
    const items = itemsWithMeasurementLines(get() as any, id, lines, columns);
    if (!items) return;
    set({ items });
    markModified();
  },

  moveItems: (ids, targetId, position) => {
    const state = get();
    if (!ids || ids.length === 0) return;
    const idsSet = new Set(ids);
    if (idsSet.has(targetId)) return;

    // Build parent lookup for current items
    const byId = new Map(state.items.map((it) => [it.id, it] as const));

    // Does a row above this one move too? One walk up, not one per moving row.
    const movesAlong = (id: string): boolean => {
      const seen = new Set<string>();
      for (let cur = byId.get(id); cur?.parentId && !seen.has(cur.id); cur = byId.get(cur.parentId)) {
        if (cur.parentId !== id && idsSet.has(cur.parentId)) return true;
        seen.add(cur.id);
      }
      return false;
    };
    // Reject if target is a descendant of any moving item
    if (movesAlong(targetId)) return;

    const target = byId.get(targetId);
    if (!target) return;

    // Determine new parent + depth base
    let newParentId: string | null;
    let newParentDepth: number;
    if (position === 'inside') {
      if (target.rowType !== 'chapter' && target.rowType !== 'begrotingspost' && target.rowType !== 'bewakingspost') {
        return; // cannot drop inside a non-container
      }
      newParentId = target.id;
      newParentDepth = target.depth;
    } else {
      newParentId = target.parentId ?? null; // oude opslag: undefined = hoogste niveau
      newParentDepth = target.parentId
        ? (byId.get(target.parentId)?.depth ?? -1)
        : -1;
    }

    // Work on the tree in VISIBLE order — exactly how getVisibleItems() orders a
    // sibling group: by sortOrder, ties by flat-array index. The flat array may
    // differ from that order (imports, MCP add_item); recalculateItems() later
    // re-derives sortOrder from array order, so the array we hand it must already
    // be in visible tree order, otherwise unrelated sibling groups get reshuffled.
    const arrayIndex = new Map<string, number>();
    state.items.forEach((it, i) => arrayIndex.set(it.id, i));
    const childrenByParent = new Map<string | null, CostItem[]>();
    for (const item of state.items) {
      const key = item.parentId ?? null;
      const list = childrenByParent.get(key);
      if (list) list.push(item);
      else childrenByParent.set(key, [item]);
    }
    for (const list of childrenByParent.values()) {
      list.sort((a, b) => {
        // Staartregels houden hun volgorde in de opslag (exports en de staart
        // lezen ze zo); alleen gewone rijen volgen de zichtbare volgorde.
        if (a.rowType.startsWith('staart_') && b.rowType.startsWith('staart_')) {
          return (arrayIndex.get(a.id) ?? 0) - (arrayIndex.get(b.id) ?? 0);
        }
        const so = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
        return so !== 0 ? so : (arrayIndex.get(a.id) ?? 0) - (arrayIndex.get(b.id) ?? 0);
      });
    }
    // Visible (depth-first, collapse ignored) position of every reachable item.
    const visibleIndex = new Map<string, number>();
    const walkOld = (parentId: string | null) => {
      for (const child of childrenByParent.get(parentId) ?? []) {
        if (visibleIndex.has(child.id)) continue; // cycle guard
        visibleIndex.set(child.id, visibleIndex.size);
        walkOld(child.id);
      }
    };
    walkOld(null);
    const orderKey = (id: string) =>
      visibleIndex.get(id) ?? state.items.length + (arrayIndex.get(id) ?? 0);

    // Moving roots in visible order; ids inside another moving id travel along
    // with that ancestor's subtree.
    const topLevelMovers = [...idsSet]
      .filter((id) => byId.has(id) && !movesAlong(id))
      .sort((a, b) => orderKey(a) - orderKey(b));
    if (topLevelMovers.length === 0) return;
    const moverSet = new Set(topLevelMovers);

    // New sibling list of the destination parent.
    const oldDest = childrenByParent.get(newParentId) ?? [];
    const dest = oldDest.filter((it) => !moverSet.has(it.id));
    let insertAt: number;
    if (position === 'inside') {
      insertAt = 0; // first child in visible order
    } else {
      const t = dest.findIndex((it) => it.id === targetId);
      if (t === -1) return;
      insertAt = position === 'before' ? t : t + 1;
    }
    const newDest = [
      ...dest.slice(0, insertAt),
      ...topLevelMovers.map((id) => byId.get(id)!),
      ...dest.slice(insertAt),
    ];

    // No-op: every mover already sits under the destination parent and the
    // visible sibling order is unchanged → keep the same items reference.
    const sameParent = topLevelMovers.every((id) => (byId.get(id)!.parentId ?? null) === newParentId);
    if (sameParent && newDest.length === oldDest.length && newDest.every((it, i) => it === oldDest[i])) {
      return;
    }

    // Detach movers from their old sibling groups (others keep their order).
    for (const oldKey of new Set(topLevelMovers.map((id) => byId.get(id)!.parentId ?? null))) {
      childrenByParent.set(oldKey, childrenByParent.get(oldKey)!.filter((it) => !moverSet.has(it.id)));
    }

    // Reparent movers + shift the depth of their whole subtree.
    const replaced = new Map<string, CostItem>();
    const shiftSubtree = (id: string, delta: number, seen: Set<string>) => {
      for (const child of childrenByParent.get(id) ?? []) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        replaced.set(child.id, { ...child, depth: Math.max(0, child.depth + delta) });
        shiftSubtree(child.id, delta, seen);
      }
    };
    for (const id of topLevelMovers) {
      const root = byId.get(id)!;
      const delta = (newParentDepth + 1) - root.depth;
      // Een verhouding (#233) hoort bij de oude post; onder een andere post blijft het aantal staan.
      const moved = root.parentId === newParentId ? root : withoutQuantityPerParent(root);
      replaced.set(id, { ...moved, parentId: newParentId, depth: Math.max(0, root.depth + delta) });
      if (delta !== 0) shiftSubtree(id, delta, new Set([id]));
    }
    // Destination group gets fresh sortOrders matching its new visible order.
    childrenByParent.set(newParentId, newDest.map((it, i) => {
      const cur = replaced.get(it.id) ?? it;
      const next = cur.sortOrder === i ? cur : { ...cur, sortOrder: i };
      replaced.set(it.id, next);
      return next;
    }));

    // Rebuild the flat array in visible tree order; unreachable items
    // (orphans / cycles) keep their relative order at the end.
    const newItems: CostItem[] = [];
    const placed = new Set<string>();
    const walkNew = (parentId: string | null) => {
      for (const child of childrenByParent.get(parentId) ?? []) {
        if (placed.has(child.id)) continue;
        placed.add(child.id);
        newItems.push(replaced.get(child.id) ?? child);
        walkNew(child.id);
      }
    };
    walkNew(null);
    for (const it of state.items) {
      if (!placed.has(it.id)) newItems.push(replaced.get(it.id) ?? it);
    }

    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
    selectMovedRows(topLevelMovers);
  },

  addMarkup: (description, inCostPrice = false) => {
    const items: CostItem[] = get().items;
    const tail = items.filter((i) => isStagartRowType(i.rowType));
    if (tail.length === 0) {
      const { schedule, settings } = get() as any;
      const country = projectCountryOf(schedule) ?? newEstimateCountry(settings?.lastCountry);
      tail.push(...importedTail(country, i18next.language).filter((i) => !isMarkupRow(i)));
    }
    const blocks = markupBlocks(tail);
    // Below the last markup of its block; rounding and tax rows keep their place after it.
    const above = inCostPrice ? blocks.markups[blocks.costPriceRows - 1] : blocks.markups[blocks.markups.length - 1];
    const at = above ? tail.indexOf(above) + 1 : 0;
    // staart_ukk and staart_wr are the plain "percentage of a base" rows: an estimate can
    // hold several of them, and reports and exports print them under their own name.
    const added: CostItem = {
      ...makeStaartItem(ownMarkupType(inCostPrice), description, 0, 0),
      staartBasis: inCostPrice ? 'kostprijs' : null,
    };
    tail.splice(at, 0, added);
    const first = Math.min(9000, ...tail.filter((i) => i !== added).map((i) => i.sortOrder ?? 0));
    const renumbered = tail.map((i, n) => (i.sortOrder === first + n ? i : { ...i, sortOrder: first + n }));
    set((s: any) => ({
      items: recalculateItems(
        [...s.items.filter((i: CostItem) => !isStagartRowType(i.rowType)), ...renumbered],
        effectiveTarieven(s.schedule),
        s.schedule?.priceRounding,
        s.schedule?.measurementDecimals,
      ),
    }));
    markModified();
    return added.id;
  },

  addCostPrice: () => {
    const items: CostItem[] = get().items;
    const overheads = costPriceRowsToAdd(items, projectCountryOf((get() as any).schedule), i18next.language);
    if (overheads.length === 0) return;
    const tail = [...overheads, ...items.filter((i) => isStagartRowType(i.rowType))];
    const first = Math.min(9000, ...tail.map((i) => i.sortOrder ?? 0));
    set((s: any) => ({
      items: recalculateItems(
        [...s.items.filter((i: CostItem) => !isStagartRowType(i.rowType)), ...tail.map((i, n) => ({ ...i, sortOrder: first + n }))],
        effectiveTarieven(s.schedule),
        s.schedule?.priceRounding,
        s.schedule?.measurementDecimals,
      ),
    }));
    markModified();
  },

  moveMarkup: (id, targetId, position) => {
    if (id === targetId) return;
    const items: CostItem[] = get().items;
    const moving = items.find((i) => i.id === id);
    const target = items.find((i) => i.id === targetId);
    // Markups only: tax and rounding keep their fixed place below them.
    if (!moving || !target || !isMarkupRow(moving) || !isMarkupRow(target)) return;
    // A markup stays in its block (inside the cost price or on top of it), as in the
    // panel; only an estimate that is already mixed (an odd import) is free.
    const blocks = markupBlocks(items);
    if (!blocks.mixed && blocks.inCostPrice(moving) !== blocks.inCostPrice(target)) return;
    // Markup rows stay at the end of the array in their own order (see
    // normalizeItemOrder); that order is the order the markups are calculated in.
    const markups = items.filter((i) => isStagartRowType(i.rowType) && i.id !== id);
    const at = markups.findIndex((i) => i.id === targetId) + (position === 'after' ? 1 : 0);
    markups.splice(at, 0, moving);
    // sortOrder follows, for readers of saved files and exports.
    const first = Math.min(...markups.map((i) => i.sortOrder ?? 0));
    const renumbered = markups.map((i, n) => (i.sortOrder === first + n ? i : { ...i, sortOrder: first + n }));
    const before = items.filter((i) => isStagartRowType(i.rowType));
    if (renumbered.every((i, n) => i.id === before[n].id)) return;
    set((s: any) => ({
      items: recalculateItems(
        [...s.items.filter((i: CostItem) => !isStagartRowType(i.rowType)), ...renumbered],
        effectiveTarieven(s.schedule),
        s.schedule?.priceRounding,
        s.schedule?.measurementDecimals,
      ),
    }));
    markModified();
  },

  indentItem: (id) => {
    const state = get();
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    // Alleen broers en zussen uit de gekozen variant: anders komt de rij onder
    // een ouder die niet te zien is en verdwijnt hij uit beeld (knownbug 164).
    const scope = visibleIdsOf(state as unknown as { items: CostItem[]; schedule?: CostSchedule });
    const siblings = state.items.filter((i) => i.parentId === item.parentId && (i.id === id || !scope || scope.has(i.id)));
    const idx = siblings.findIndex((s) => s.id === id);
    if (idx <= 0) return;
    const newParent = siblings[idx - 1];
    // Can only indent into a container row type
    if (newParent.rowType !== 'chapter' && newParent.rowType !== 'begrotingspost' && newParent.rowType !== 'bewakingspost') return;
    const newItems = state.items.map((i) =>
      i.id === id ? { ...withoutQuantityPerParent(i), parentId: newParent.id, depth: newParent.depth + 1 } : i
    );
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
  },

  outdentItem: (id) => {
    const state = get();
    const item = state.items.find((i) => i.id === id);
    if (!item || !item.parentId) return;
    const parent = state.items.find((i) => i.id === item.parentId);
    if (!parent) return;
    const newItems = state.items.map((i) =>
      i.id === id ? { ...withoutQuantityPerParent(i), parentId: parent.parentId, depth: Math.max(0, item.depth - 1) } : i
    );
    set({ items: recalculateItems(newItems, undefined, priceRounding(), measurementDecimals()) });
    markModified();
  },

  toggleCollapse: (id) => {
    set((state) => ({
      items: state.items.map((item) =>
        item.id === id ? { ...item, isCollapsed: !item.isCollapsed } : item
      ),
    }));
    keepSelectionAfterFold();
  },

  setAllMeasurementLinesCollapsed: (collapsed) => {
    set((state) => ({
      items: state.items.map((item) =>
        item.measurementLines?.length && !!item.measurementLinesCollapsed !== collapsed
          ? { ...item, measurementLinesCollapsed: collapsed }
          : item),
    }));
  },

  toggleMeasurementLines: (id) => {
    set((state) => ({
      items: state.items.map((item) =>
        item.id === id ? { ...item, measurementLinesCollapsed: !item.measurementLinesCollapsed } : item
      ),
    }));
  },

  revealItem: (id) => {
    const state = get() as any; // full AppStore at runtime (selectie, tabs)
    const byId = new Map<string, CostItem>(state.items.map((item: CostItem) => [item.id, item]));
    if (!byId.has(id)) return false;
    const parents = new Set<string>();
    let parent = byId.get(id)!.parentId;
    while (parent) {
      // Cyclus of verweesde ouder: niet te tonen.
      if (parents.has(parent) || !byId.has(parent)) return false;
      parents.add(parent);
      parent = byId.get(parent)!.parentId;
    }
    // Openklappen is weergave-navigatie, net als de inklapknop in het raster:
    // geen undo-stap en geen 'document gewijzigd'.
    if (state.items.some((item: CostItem) => parents.has(item.id) && item.isCollapsed)) {
      set({
        items: state.items.map((item: CostItem) =>
          parents.has(item.id) && item.isCollapsed ? { ...item, isCollapsed: false } : item
        ),
      });
    }
    const after = get() as any;
    const row = after.getGridRows().findIndex((r: { id: string }) => r.id === id);
    if (row < 0) return false;
    after.setActiveSubSheet?.(null);
    after.clearSelectedColumns?.();
    after.setActiveContentTab?.('grid');
    after.setActiveCell(row, 1, id);
    return true;
  },

  toggleAllBewakingspostenCollapsed: () => {
    const state = get();
    // Nog minstens één open bewakingspost → alles inklappen; anders uitklappen.
    const collapse = state.items.some(
      (i) => i.rowType === 'bewakingspost' && !i.isCollapsed,
    );
    set({
      items: state.items.map((item) =>
        item.rowType === 'bewakingspost' ? { ...item, isCollapsed: collapse } : item,
      ),
    });
    keepSelectionAfterFold();
    return collapse;
  },

  collapseToLevel: (niveau) => {
    const state = get();
    // Bepaal per item of het dicht moet: alles óp en boven het gekozen
    // niveau blijft open, het gekozen niveau zelf gaat dicht.
    const dicht = (i: CostItem): boolean => {
      switch (niveau) {
        case 'hoofdstuk':
          return i.rowType === 'chapter' && i.depth === 0;
        case 'paragraaf':
          return i.rowType === 'chapter' && i.depth >= 1;
        case 'begrotingspost':
          return i.rowType === 'begrotingspost';
        case 'bewakingspost':
          return i.rowType === 'bewakingspost';
        case 'alles':
          return false;
      }
    };
    set({
      items: state.items.map((item) => {
        const isContainer =
          item.rowType === 'chapter' || item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';
        if (!isContainer) return item;
        const val = dicht(item);
        return item.isCollapsed === val ? item : { ...item, isCollapsed: val };
      }),
    });
    keepSelectionAfterFold();
  },

  scaleAllPrices: (factor, scope) => {
    const state = get() as any;
    if (!Number.isFinite(factor) || factor <= 0) return;
    const { items, tarieven } = scaledPrices(state, factor, scope);
    set({ ...(state.schedule ? { schedule: { ...state.schedule, tarieven } } : {}), items });
    markModified();
  },

  recalculate: () => {
    set((state: any) => ({ items: recalculateItems(state.items, undefined, state.schedule?.priceRounding, state.schedule?.measurementDecimals) }));
  },

  prorateUrenByTariefGroep: (tariefGroep, newTotal) => {
    set((s: any) => {
      const tarieven = effectiveTarieven(s.schedule);
      const rescaled = prorateUrenForTariefGroep(s.items, tariefGroep, newTotal, visibleIdsOf(s));
      return { items: recalculateItems(rescaled, tarieven, s.schedule?.priceRounding, s.schedule?.measurementDecimals) };
    });
    markModified();
  },

  prorateUrenTotal: (newTotal: number) => {
    set((s: any) => {
      const tarieven = effectiveTarieven(s.schedule);
      const rescaled = prorateUrenAll(s.items, newTotal, visibleIdsOf(s));
      return { items: recalculateItems(rescaled, tarieven, s.schedule?.priceRounding, s.schedule?.measurementDecimals) };
    });
    markModified();
  },

  prorateUrenForChapter: (chapterId: string, newTotal: number) => {
    set((s: any) => {
      const tarieven = effectiveTarieven(s.schedule);
      const rescaled = prorateUrenForChapter(s.items, chapterId, newTotal, visibleIdsOf(s));
      return { items: recalculateItems(rescaled, tarieven, s.schedule?.priceRounding, s.schedule?.measurementDecimals) };
    });
    markModified();
  },

  getVisibleItems: () => {
    const { items } = get();
    const known = visibleItemsCache.get(items);
    if (known) return known;
    // Render the tree depth-first with each sibling group ordered by sortOrder
    // (stable on flat-array index). This keeps every row under its correct parent
    // regardless of the flat `items` array order — e.g. when items are appended
    // out of hierarchical order (MCP add_item, imports). Collapsed containers keep
    // their own row but their descendants are skipped.
    const childrenByParent = new Map<string | null, CostItem[]>();
    for (const item of items) {
      const key = item.parentId ?? null;
      const list = childrenByParent.get(key);
      if (list) list.push(item);
      else childrenByParent.set(key, [item]);
    }
    for (const list of childrenByParent.values()) {
      // sort() is stable, so equal sortOrder keeps the array order.
      list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }

    const visible: CostItem[] = [];
    const seen = new Set<string>();
    const walk = (parentId: string | null) => {
      const children = childrenByParent.get(parentId);
      if (!children) return;
      for (const item of children) {
        // Guard against broken/cyclic parentId data (e.g. malformed .calc imports):
        // visiting an item already seen would recurse forever → stack overflow → crash.
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        visible.push(item);
        if (!item.isCollapsed) walk(item.id);
      }
    };
    walk(null);
    visibleItemsCache.set(items, visible);
    return visible;
  },

  getGridRows: () => {
    const state = get() as any; // full AppStore at runtime (gridView/schedule)
    const schedule = state.schedule ?? {};
    const items: CostItem[] = state.items;
    const scope = [state.gridView ?? 'wpcalc', schedule.branchesEnabled, schedule.activeBranchId, schedule.branches, schedule.priceRounding, schedule.measurementDecimals];
    const known = gridRowsCache.get(items);
    if (known && known.scope.every((value, i) => value === scope[i])) return known.rows;
    // Totalen over alleen de gekozen variant (knownbug 12/264).
    const rows = buildGridRows(withVariantTotals(state.getVisibleItems(), items, schedule), state.gridView ?? 'wpcalc', schedule);
    gridRowsCache.set(items, { scope, rows });
    return rows;
  },
};
};

import { derivedLaborPrice, isDirectModel, regelParts } from './regelParts';
import type { CostItem, PriceRounding, StaartItemBreakdown } from '../../types/costModel';
import { isStagartRowType } from '../../types/costModel';
import { normalizePriceRounding, roundHalfUp } from './priceRounding';
import { resolveMeasurementReferences } from '../measurement/measurementRefs';
import { applyQuantityPerParent } from './perUnitQuantity';
import { normalizeMeasurementDecimals } from '../measurement/measurementLines';

/**
 * De velden die een herberekening mag schrijven, elk met de vraag of het gelijk
 * bleef. Alleen deze worden vergeleken om te zien of een post veranderde
 * (keepUnchangedItems); alle velden vergelijken kost meer. De kopieën waarin
 * gerekend wordt zijn van het type WorkingItem: een ander veld schrijven is een
 * typefout. Een functie per veld is sneller dan een lus over de veldnamen.
 */
const SAME_VALUE = {
  total: (a, b) => Object.is(a.total, b.total),
  unitPrice: (a, b) => Object.is(a.unitPrice, b.unitPrice),
  laborPrice: (a, b) => Object.is(a.laborPrice, b.laborPrice),
  normUnitPrice: (a, b) => Object.is(a.normUnitPrice, b.normUnitPrice),
  quantity: (a, b) => Object.is(a.quantity, b.quantity),
  unit: (a, b) => Object.is(a.unit, b.unit),
  nr: (a, b) => Object.is(a.nr, b.nr),
  parentId: (a, b) => Object.is(a.parentId, b.parentId),
  depth: (a, b) => Object.is(a.depth, b.depth),
  sortOrder: (a, b) => Object.is(a.sortOrder, b.sortOrder),
  // De uitsplitsing is steeds een nieuw object: daarvan telt de inhoud.
  staartItemBreakdown: ({ staartItemBreakdown: a }, { staartItemBreakdown: b }) =>
    Object.is(a, b) || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && (Object.keys(b) as (keyof StaartItemBreakdown)[]).every((key) => Object.is(a[key], b[key]))),
} satisfies Partial<Record<keyof CostItem, (before: CostItem, after: CostItem) => boolean>>;
type CalculatedField = keyof typeof SAME_VALUE;
export const CALCULATED_FIELDS = Object.keys(SAME_VALUE) as CalculatedField[];
const SAME_VALUES = Object.values(SAME_VALUE);
type WorkingItem = Readonly<Omit<CostItem, CalculatedField>> & Pick<CostItem, CalculatedField>;

/**
 * Canonieke item-volgorde: depth-first per parentId, zodat kinderen altijd
 * direct (aaneengesloten) onder hun ouder staan. Dit is dé invariant waar de
 * rest van de app op leunt — rapportages, prints, exporters, nummering en
 * verplaats-/invoeglogica lezen de array sequentieel en zijn alleen correct
 * als deze volgorde klopt. Importeurs en de MCP-bridge voegen items echter
 * plat (achteraan) toe; daarom normaliseert recalculateItems de volgorde bij
 * elke herberekening waarin die niet al klopt (zie isCanonicalItemOrder).
 *
 * Regels:
 * - sibling-volgorde = bestaande relatieve array-volgorde (stabiel; respecteert
 *   versleep-acties die alléén de array herordenen);
 * - depth wordt her-afgeleid uit de boom; sortOrder wordt vastgelegd als de
 *   uiteindelijke sibling-index (voor externe lezers van opgeslagen bestanden);
 * - onbereikbare items (wees met onbekende parentId, of cyclus) blijven
 *   behouden en komen ná de reguliere boom — data verdwijnt nooit stilletjes;
 * - staart_* regels staan altijd helemaal achteraan.
 */
export function normalizeItemOrder(items: WorkingItem[]): WorkingItem[] {
  const byParent = new Map<string | null, WorkingItem[]>();
  const staart: WorkingItem[] = [];
  for (const item of items) {
    if (item.parentId === undefined) item.parentId = null;
    if (isStagartRowType(item.rowType)) {
      staart.push(item);
      continue;
    }
    const key = item.parentId;
    const list = byParent.get(key);
    if (list) list.push(item);
    else byParent.set(key, [item]);
  }

  const ordered: WorkingItem[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    const kids = byParent.get(parentId);
    if (!kids) return;
    for (let i = 0; i < kids.length; i++) {
      const item = kids[i];
      if (seen.has(item.id)) continue; // cyclus-guard
      seen.add(item.id);
      item.depth = depth;
      item.sortOrder = i;
      ordered.push(item);
      walk(item.id, depth + 1);
    }
  };
  walk(null, 0);

  // Wezen/cycli: behouden in hun bestaande relatieve volgorde.
  for (const item of items) {
    if (!isStagartRowType(item.rowType) && !seen.has(item.id)) {
      seen.add(item.id);
      ordered.push(item);
    }
  }

  return [...ordered, ...staart];
}

/**
 * Staat de lijst al in de canonieke volgorde, met kloppende `depth` en
 * `sortOrder`? Dan verandert `normalizeItemOrder` er niets aan en kan
 * `recalculateItems` het hergroeperen overslaan (knownbug 227): de meeste
 * bewerkingen wijzigen een waarde, niet de structuur.
 *
 * Eén doorloop met de keten van open ouders. Bij twijfel `false` (wees, kring,
 * dubbele id, staartregel niet achteraan, ontbrekende parentId): dan
 * normaliseert de aanroeper gewoon, dus `false` is altijd veilig.
 */
export function isCanonicalItemOrder(items: CostItem[]): boolean {
  const openIds: string[] = [];
  // Aantal al geziene kinderen per open ouder; index 0 is het hoogste niveau.
  const childCounts: number[] = [0];
  const seen = new Set<string>();
  let inStaart = false;
  for (const item of items) {
    if (item.parentId === undefined) return false;
    if (isStagartRowType(item.rowType)) { inStaart = true; continue; }
    if (inStaart) return false;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    if (item.parentId === null) {
      openIds.length = 0;
    } else {
      while (openIds.length > 0 && openIds[openIds.length - 1] !== item.parentId) openIds.pop();
      if (openIds.length === 0) return false;
    }
    const depth = openIds.length;
    childCounts.length = depth + 1;
    if (item.depth !== depth || item.sortOrder !== childCounts[depth]) return false;
    childCounts[depth]++;
    openIds.push(item.id);
    childCounts.push(0);
  }
  return true;
}

/** Uurtarieven als het schema er (nog) geen heeft, zoals een nieuwe begroting. */
export const DEFAULT_TARIEVEN: Readonly<Record<string, number>> = Object.freeze({ A: 64, B: 43, C: 82 });

/** De tarieven waarmee gerekend wordt: die van het schema, anders de standaard. */
export function effectiveTarieven(schedule?: { tarieven?: Record<string, number> } | null): Record<string, number> {
  // Een lege tabel (bv. WpCalc-import zonder tarieven) telt als geen tarieven:
  // anders werd het loon van elke normregel 0.
  const eigen = schedule?.tarieven;
  return { ...(eigen && Object.keys(eigen).length > 0 ? eigen : DEFAULT_TARIEVEN) };
}

/**
 * Herberekent alle bedragen. `priceRounding` is de afrondingsregel van de
 * begroting (`schedule.priceRounding`, #83): geef hem altijd mee, ook waar
 * geen tarieven meegaan — een aanroep zonder regel rekent onafgerond en zet
 * de afronding van een BC3-begroting dus stil terug.
 *
 * `measurementDecimals` (`schedule.measurementDecimals`, #139) idem: posten
 * met verwijzingen in hun meetregels tellen hun som opnieuw op, en zonder
 * zouden ze bij elke bewerking terugvallen op 3 decimalen.
 */
export function recalculateItems(
  items: CostItem[],
  tarieven?: Record<string, number>,
  priceRounding?: PriceRounding | null,
  measurementDecimals?: number,
): CostItem[] {
  const { sources, rows } = calculateRows(items, tarieven, priceRounding, measurementDecimals);
  return keepUnchangedItems(sources, rows);
}

/**
 * De berekening zelf: elke rij als nieuwe kopie, met op dezelfde plek de rij waar hij uit kwam.
 * Los van recalculateItems, zodat een test kan nagaan of CALCULATED_FIELDS volledig is.
 */
export function calculateRows(
  items: CostItem[],
  tarieven?: Record<string, number>,
  priceRounding?: PriceRounding | null,
  measurementDecimals?: number,
): { sources: CostItem[]; rows: CostItem[] } {
  const rounding = normalizePriceRounding(priceRounding);
  // Meetregels met verwijzingen (#45) eerst: die kunnen hoeveelheden veranderen.
  // Daarna de regels die met een verhouding hun post volgen (#233).
  const resolved = applyQuantityPerParent(resolveMeasurementReferences(items, normalizeMeasurementDecimals(measurementDecimals)));
  // Altijd kopieën: de stappen hieronder schrijven in de posten. De volgorde
  // alleen opnieuw opbouwen als die niet al klopt (knownbug 227).
  const copies: WorkingItem[] = resolved.map(item => ({ ...item }));
  const result = isCanonicalItemOrder(copies) ? copies : normalizeItemOrder(copies);

  // Recompute laborPrice from tariefGroep + tarieven when tarieven are provided.
  // Alleen voor regels mét een productienorm: laborPrice = norm ÷ capaciteit ×
  // uurtarief. De productiecapaciteit (normFactor) is een deler, net als in de
  // uren (aantal × norm ÷ capaciteit) en in het UI-1-model; zonder deling
  // rekende een regel met capaciteit 2 het dubbele loon af (knownbug 9).
  // Regels zonder norm hebben een direct ingevuld uurloon — dat moet blijven
  // staan (norm=null → 0 × tarief zou het uurloon stilletjes wissen bij
  // elke willekeurige bewerking elders in de begroting).
  if (tarieven) {
    for (const item of result) {
      const derived = derivedLaborPrice(item, tarieven);
      if (derived !== undefined) item.laborPrice = derived;
    }
  }

  // Build parent->children map
  const childrenMap = new Map<string | null, WorkingItem[]>();
  for (const item of result) {
    const list = childrenMap.get(item.parentId) ?? [];
    list.push(item);
    childrenMap.set(item.parentId, list);
  }

  function calcRegel(item: WorkingItem): void {
    // Twee rekenmodellen (direct en verbruik): zie regelParts.
    item.unitPrice = regelParts(item).total;
    item.total = item.unitPrice;
  }

  // First pass: calculate leaf items (begrotingspost without children, and regel rows)
  for (const item of result) {
    if (item.rowType === 'regel') {
      calcRegel(item);
    } else if (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost') {
      // Kale (bewakings)post zonder kinderen: eigen prijs telt —
      // prijs/middel (normUnitPrice) plus materiaal en loon.
      const children = childrenMap.get(item.id) ?? [];
      if (children.length === 0) {
        const mat = item.materialPrice ?? 0;
        const lab = item.laborPrice ?? 0;
        const nup = item.normUnitPrice ?? 0;
        item.unitPrice = nup + mat + lab;
        item.total = (item.quantity ?? 0) * item.unitPrice;
        if (rounding && item.rowType === 'begrotingspost') roundOwnPrice(item, nup + mat + lab, rounding);
      }
      // If has children, total will be computed bottom-up below
    }
  }

  // Eigen berekening van een (bewakings)post: aantal × (prijs/middel + mat + loon).
  // Gebruikt als de kinderen (nog) niets opleveren — een op de post ingevulde
  // prijs mag niet verdwijnen zodra er een lege bewakingspost of tekstregel
  // onder hangt.
  const ownPrice = (item: CostItem): number =>
    (item.normUnitPrice ?? 0) + (item.materialPrice ?? 0) + (item.laborPrice ?? 0);
  const ownTotal = (item: CostItem): number => (item.quantity ?? 0) * ownPrice(item);

  // Special first pass for bewakingspost: quantity acts as multiplier
  // Must be done before second pass so the bewakingspost subtree total is correct
  // (handled in second pass after child summation)

  // Second pass: bottom-up summation for containers.
  //
  // `rollup` bepaalt totaal en eenheidsprijs van één container (hoofdstuk,
  // begrotingspost of bewakingspost) uit zijn kinderen. Dezelfde functie
  // dient voor geneste containers én voor items op het hoogste niveau: een
  // begrotingspost zonder hoofdstuk erboven (bv. uit een geïmporteerde
  // prijsdatabase) kreeg voorheen wél een totaal maar geen afgeleide
  // eenheidsprijs, omdat alleen de kind-tak die afleiding kende.
  function rollup(item: WorkingItem): void {
    const children = childrenMap.get(item.id) ?? [];
    if (children.length === 0) {
      // Een hoofdstuk zonder kinderen (laatste kind verwijderd of verplaatst)
      // hield anders zijn oude totaal, en dat telde door in de staart.
      if (item.rowType === 'chapter') { item.total = 0; item.unitPrice = 0; }
      return;
    }
    let childSum = calcTotal(item.id);
    if (updatePercentageRows(item, children)) {
      childSum = children.filter(c => !isStagartRowType(c.rowType)).reduce((s, c) => s + c.total, 0);
    }
    const own =(item.rowType !== 'chapter' && childSum === 0) ? ownTotal(item) : 0;
    if (own !== 0) {
      // Kinderen leveren (nog) niets op: de eigen post-prijs telt door.
      item.total = own;
      item.unitPrice = item.quantity ? own / item.quantity : own;
      if (rounding && item.rowType === 'begrotingspost') roundOwnPrice(item, ownPrice(item), rounding);
      return;
    }
    if (rounding && item.rowType === 'begrotingspost' && applyRounding(item, children, rounding)) return;
    // Total is always the bottom-up sum of children
    item.total = childSum;
    const childUnitPrices = () => children
      .filter(c => !isStagartRowType(c.rowType))
      .reduce((s, c) => s + (c.unitPrice ?? 0), 0);
    if (item.rowType === 'bewakingspost') {
      // Bewakingspost: unitPrice = sum of child unitPrices
      item.unitPrice = childUnitPrices();
    } else if (item.rowType === 'begrotingspost') {
      // Begrotingspost: unitPrice = total / quantity (afgeleide waarde voor weergave)
      item.unitPrice = (item.quantity != null && item.quantity !== 0)
        ? childSum / item.quantity
        : childUnitPrices();
    }
  }

  /**
   * Opslagregels (`percentageBase`, zie CostItem): prijs/middel = de som van
   * de voorgaande onderdelen van de post per eenheid van de post, of alleen
   * de arbeid daarin ('subtotal': de som afgerond als eenheidsprijs, de
   * grondslag van de indirecte kosten). Zo beweegt een opslag (medios auxiliares, costes
   * indirectos) mee als een prijs in de post verandert. Een opslag telt zelf
   * mee in de som voor een volgende opslag, zoals in FIEBDC-3.
   *
   * Met een afrondingsregel (alleen een begrotingspost, zie applyRounding)
   * telt elk onderdeel afgerond op `line` decimalen: FIEBDC-3 rekent het
   * percentage over de som van de afgeronde regels (DI). Zonder aantal is er
   * geen bedrag per eenheid; dan blijft prijs/middel staan (het totaal is
   * dan toch 0).
   *
   * Geeft true als er een opslagregel is bijgewerkt.
   */
  function updatePercentageRows(item: WorkingItem, children: WorkingItem[]): boolean {
    const qty = item.quantity ?? 0;
    if (qty === 0 || !children.some(c => c.rowType === 'regel' && c.percentageBase)) return false;
    const r = rounding && item.rowType === 'begrotingspost' ? rounding : null;
    const per = (n: number): number => (r ? roundHalfUp(n, r.line) : n);
    let running = 0;
    let labour = 0;
    for (const c of children) {
      if (isStagartRowType(c.rowType)) continue;
      if (c.rowType === 'regel' && c.percentageBase) {
        const base = c.percentageBase === 'labour' ? per(labour)
          : c.percentageBase === 'subtotal' && r ? roundHalfUp(running, r.unitPrice)
            : per(running);
        // De grondslag geldt per eenheid van de post; de regel rekent met zijn
        // eigen aantal. Wijkt dat af (aantal van de post later gewijzigd, de
        // regels schalen niet mee), dan omrekenen, zodat de opslag altijd het
        // percentage van de voorgaande bedragen blijft. Zonder aantal is het
        // bedrag toch 0 en blijft prijs/middel staan.
        const own = c.quantity ?? 0;
        if (own !== 0) {
          c.normUnitPrice = own === qty ? base : base * qty / own;
          calcRegel(c);
        }
      }
      const amount = per(c.total / qty);
      running += amount;
      if (c.rowType === 'regel' && !c.percentageBase && c.resourceType === 'arbeid') labour += amount;
    }
    return true;
  }

  /**
   * Afronding volgens FIEBDC-3 voor een begrotingspost met regels eronder
   * (#83): elk onderdeel per eenheid van de post afronden (line), de som
   * daarvan afronden (unitPrice), en aantal × eenheidsprijs afronden (total).
   *
   * Onderdelen zijn de regels én eventuele subposten/bewakingsposten: een
   * samengestelde prijs is in FIEBDC gewoon een regel van de bovenliggende
   * partida. Van een subpost telt zijn totaal ÷ het aantal van deze post als
   * bedrag per eenheid. Het totaal van de subpost zelf blijft staan, anders
   * telt die niet meer op tot zijn eigen kinderen. Tekst- en witregels
   * hebben geen bedrag (totaal 0) en tellen dus niet mee.
   *
   * De regels krijgen aantal × hun afgeronde bedrag per eenheid. Wat er dan
   * nog overblijft tot het afgeronde posttotaal (het restje) wordt naar rato
   * van de bedragen over de regels verdeeld; de laatste float-ruis komt op de
   * grootste regel. Zo tellen de kinderen altijd precies op tot de post (en
   * kloppen ook de staartkolommen en de btw-splitsing, die van de regels
   * uitgaan), en slaat geen regel van teken om — ook niet als de regels
   * fijner afronden dan de eenheidsprijs (bv. 3/2/2 bij 1000 stuks).
   *
   * Geeft false terug als de afronding niet toepasbaar is; dan rekent de post
   * onafgerond (som van de kinderen):
   * - geen aantal (bedrag per eenheid bestaat niet);
   * - geen regels om het restje op te vangen (alleen subposten): de som van
   *   de subposten blijft dan staan; die zijn zelf al afgerond;
   * - het restje is groter dan alle regels samen (bv. regels zonder bedrag
   *   naast een subpost): verdelen zou een regel van teken laten omslaan.
   */
  function applyRounding(item: WorkingItem, children: WorkingItem[], r: PriceRounding): boolean {
    const qty = item.quantity ?? 0;
    const lines = children.filter(c => !isStagartRowType(c.rowType));
    const regels = lines.filter(c => c.rowType === 'regel');
    if (qty === 0 || regels.length === 0) return false;
    const perUnit = (c: CostItem) => roundHalfUp(c.total / qty, r.line);
    const unitPrice = roundHalfUp(lines.reduce((s, c) => s + perUnit(c), 0), r.unitPrice);
    const total = roundHalfUp(qty * unitPrice, r.total);
    const vast = lines.filter(c => c.rowType !== 'regel').reduce((s, c) => s + c.total, 0);
    const bedragen = regels.map(c => qty * perUnit(c));
    const rest = total - vast - bedragen.reduce((s, v) => s + v, 0);
    const gewicht = bedragen.reduce((s, v) => s + Math.abs(v), 0);
    // |rest| > som van |bedragen|: naar rato verdelen keert minstens één regel
    // om. (Marge voor float-ruis: rest = −gewicht maakt de regels precies 0.)
    if (Math.abs(rest) > gewicht + 1e-9 * Math.max(1, gewicht)) return false;
    let biggest = 0;
    regels.forEach((c, i) => {
      c.total = gewicht === 0 ? bedragen[i] : bedragen[i] + rest * Math.abs(bedragen[i]) / gewicht;
      if (Math.abs(bedragen[i]) > Math.abs(bedragen[biggest])) biggest = i;
    });
    // Laatste ruis (float) op de grootste regel, zodat de som exact klopt.
    const ruis = total - vast - regels.reduce((s, c) => s + c.total, 0);
    if (ruis !== 0) regels[biggest].total += ruis;
    for (const c of regels) c.unitPrice = c.total;
    item.total = total;
    item.unitPrice = unitPrice;
    return true;
  }

  /**
   * Afronding van een post die op zijn eigen prijs rekent (geen regels, of
   * regels die niets opleveren): eenheidsprijs afronden op `unitPrice`, en
   * aantal × die eenheidsprijs op `total` (#83). In BC3 is dat elke partida
   * zonder ontleding.
   */
  function roundOwnPrice(item: WorkingItem, price: number, r: PriceRounding): void {
    item.unitPrice = roundHalfUp(price, r.unitPrice);
    item.total = roundHalfUp((item.quantity ?? 0) * item.unitPrice, r.total);
  }

  function calcTotal(parentId: string): number {
    const children = childrenMap.get(parentId) ?? [];
    let sum = 0;
    for (const child of children) {
      if (child.rowType === 'chapter' || child.rowType === 'begrotingspost' || child.rowType === 'bewakingspost') {
        rollup(child);
      }
      // Only include non-staart items in parent sums
      if (!isStagartRowType(child.rowType)) {
        sum += child.total;
      }
    }
    return sum;
  }

  // Totals (and derived unit prices) for ALL top-level items that have children
  for (const item of result) {
    if (item.parentId === null && !isStagartRowType(item.rowType)) {
      rollup(item);
    }
  }

  // Third pass: calculate staartkosten (cascading surcharges)
  const totaalKolommen = result
    .filter(item => item.parentId === null && !isStagartRowType(item.rowType))
    .reduce((sum, item) => sum + item.total, 0);

  // Sum of only the onderaanneming portion (regel rows with resourceType === 'onderaannemer')
  const oaPortie = result
    .filter(item => item.rowType === 'regel' && item.resourceType === 'onderaannemer')
    .reduce((sum, item) => sum + item.total, 0);

  // Track running totals for the Bouw 1 cascading staart model
  let kostprijs = totaalKolommen; // will accumulate ak_oa + abk + garanties + wvpm
  let runningTotal = totaalKolommen; // legacy model running total

  for (const item of result) {
    if (!isStagartRowType(item.rowType)) continue;

    const pct = item.staartPercentage ?? 0;

    // ── Legacy staart types (backward compatibility) ──
    if (item.rowType === 'staart_ukk') {
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = totaalKolommen / 100;
      item.total = totaalKolommen * (pct / 100);
      runningTotal = totaalKolommen + item.total;
      kostprijs = runningTotal;
    } else if (item.rowType === 'staart_ak') {
      const base = runningTotal;
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = base / 100;
      item.total = base * (pct / 100);
      runningTotal += item.total;
      kostprijs = runningTotal;
    } else if (item.rowType === 'staart_wr') {
      const base = runningTotal;
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = base / 100;
      item.total = base * (pct / 100);
      runningTotal += item.total;

    // ── Bouw 1 staart model ──
    // Phase 1: over totaal kolommen (raw directe kosten)
    } else if (item.rowType === 'staart_ak_oa') {
      // AK over onderaanneming: percentage over only the OA portion
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = oaPortie / 100;
      item.total = oaPortie * (pct / 100);
      kostprijs = totaalKolommen + item.total;
      runningTotal = kostprijs;
    } else if (item.rowType === 'staart_abk') {
      // Algemene bedrijfskosten: percentage over totaal kolommen
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = totaalKolommen / 100;
      item.total = totaalKolommen * (pct / 100);
      kostprijs += item.total;
      runningTotal = kostprijs;
    } else if (item.rowType === 'staart_garanties') {
      // Garanties: percentage over totaal kolommen
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = totaalKolommen / 100;
      item.total = totaalKolommen * (pct / 100);
      kostprijs += item.total;
      runningTotal = kostprijs;
    } else if (item.rowType === 'staart_wvpm') {
      // Werkvoorbereiding & PM: percentage over totaal kolommen
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = totaalKolommen / 100;
      item.total = totaalKolommen * (pct / 100);
      kostprijs += item.total;
      runningTotal = kostprijs;

    // Phase 2: over kostprijs (= totaal kolommen + phase 1 surcharges)
    } else if (item.rowType === 'staart_risico') {
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = kostprijs / 100;
      item.total = kostprijs * (pct / 100);
      runningTotal += item.total;
    } else if (item.rowType === 'staart_winst') {
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = kostprijs / 100;
      item.total = kostprijs * (pct / 100);
      runningTotal += item.total;
    } else if (item.rowType === 'staart_verzekering') {
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = kostprijs / 100;
      item.total = kostprijs * (pct / 100);
      runningTotal += item.total;

    // Phase 3: BTW over aanneemsom (= kostprijs + risico + winst + verzekering)
    // De definitieve hoog/laag-verdeling komt uit computeStaartItemBreakdowns
    // (die item.total overschrijft); hier alleen de weergavevelden bijwerken.
    } else if (item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag') {
      // runningTotal at this point = aanneemsom excl BTW
      const aanneemsomExcl = runningTotal;
      item.quantity = pct;
      item.unit = '%';
      item.unitPrice = aanneemsomExcl / 100;
      item.total = aanneemsomExcl * (pct / 100);
      runningTotal += item.total;

    // ── Afronding (shared between legacy and Bouw 1) ──
    } else if (item.rowType === 'staart_afronding') {
      const rounded = Math.round(runningTotal / 10) * 10;
      item.total = rounded - runningTotal;
      item.quantity = null;
      item.unitPrice = 0;
      runningTotal = rounded;
    }
  }

  // Fourth pass: compute hierarchical Nr values
  const siblingGroups = new Map<string | null, WorkingItem[]>();
  for (const item of result) {
    const key = item.parentId;
    const list = siblingGroups.get(key) ?? [];
    list.push(item);
    siblingGroups.set(key, list);
  }

  function assignNr(parentId: string | null, parentNr: string) {
    const siblings = siblingGroups.get(parentId) ?? [];
    let counter = 0;
    for (const item of siblings) {
      // Staart, tekstregel, and witregel rows don't get hierarchical numbers
      if (isStagartRowType(item.rowType) || item.rowType === 'tekstregel' || item.rowType === 'witregel') {
        item.nr = '';
        continue;
      }
      counter++;
      // Top-level chapters: use their code as Nr when available (e.g. "60" instead of "19")
      let segment: string;
      if (!parentId && item.rowType === 'chapter' && item.code) {
        segment = item.code;
      } else {
        segment = String(counter).padStart(2, '0');
      }
      item.nr = parentNr ? `${parentNr}.${segment}` : segment;
      // Recurse into children if this is a container
      if (item.rowType === 'chapter' || item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost') {
        assignNr(item.id, item.nr);
      }
    }
  }
  assignNr(null, '');

  // Add live staart breakdowns (replaces stale schedule.staartRows cache)
  // Rij i van de uitkomst hoort bij kopie i, tenzij de volgorde opnieuw is opgebouwd.
  const sourceOf = result === copies ? null : new Map(copies.map((copy, i) => [copy, resolved[i]]));
  return {
    sources: sourceOf ? result.map((copy) => sourceOf.get(copy)!) : resolved,
    rows: computeStaartItemBreakdowns(result),
  };
}

/** Gaf de herberekening elk veld dat zij schrijft dezelfde waarde? */
function sameCalculation(before: CostItem, after: CostItem): boolean {
  for (const same of SAME_VALUES) if (!same(before, after)) return false;
  return true;
}

/**
 * Een post waar de herberekening niets aan veranderde, blijft hetzelfde object.
 * Het grid tekent dan alleen de rijen die echt anders zijn, in plaats van elke
 * zichtbare rij bij elke bewerking. De lijst zelf is altijd nieuw.
 *
 * Gevolg: opeenvolgende versies van de begroting (ook de stappen van Ongedaan
 * maken) delen hun ongewijzigde posten. Wijzig een post dus nooit ter plekke.
 */
function keepUnchangedItems(sources: CostItem[], rows: CostItem[]): CostItem[] {
  return rows.map((row, i) => (sameCalculation(sources[i], row) ? sources[i] : row));
}

export interface KostprijsBreakdown {
  loon: number;
  materiaal: number;
  materieel: number;
  stelpost: number;
  onderaanneming: number;
}

/** Group priced rows by resourceType to produce kostprijs columns
 *  (loon, materiaal, materieel, stelpost, onderaanneming).
 *
 *  Splits a regel with a separate laborPrice into a loon part and a
 *  resource-column part, when the split matches the row's total. */
export function computeKostprijsBreakdown(items: CostItem[]): KostprijsBreakdown {
  const out: KostprijsBreakdown = {
    loon: 0, materiaal: 0, materieel: 0, stelpost: 0, onderaanneming: 0,
  };
  const childTotals = new Map<string, number>();
  for (const item of items) {
    if (item.parentId && !isStagartRowType(item.rowType)) {
      childTotals.set(item.parentId, (childTotals.get(item.parentId) ?? 0) + item.total);
    }
  }
  for (const item of items) {
    const ownPost = (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost')
      && (childTotals.get(item.id) ?? 0) === 0;
    if (item.rowType !== 'regel' && !ownPost) continue;
    const qty = item.quantity ?? 0;
    const lab = item.laborPrice ?? 0;
    const matPrice = (item.normUnitPrice ?? 0) + (ownPost ? item.materialPrice ?? 0 : 0);
    const total = item.total ?? 0;

    if (item.resourceType === 'onderaannemer') {
      out.onderaanneming += total;
      continue;
    }

    const splitLoon = lab * qty;
    const splitMat = matPrice * qty;
    const splitSum = splitLoon + splitMat;
    const usedSplit = Math.abs(splitSum - total) < 0.01 && splitSum > 0;
    let loonAmt = usedSplit ? splitLoon : 0;
    let matAmt = usedSplit ? splitMat : total;
    // Prijsafronding (#83): een post zonder regels of een regel in het
    // WpCalc-model (aantal × (prijs + loon)) is per definitie te splitsen,
    // maar de afronding schuift het totaal weg van aantal × (loon + prijs).
    // Dan de splitsing naar rato op het afgeronde totaal, zodat het loon in
    // de loonkolom blijft en de kolommen optellen tot de kostprijs. Zonder
    // afronding wijkt het totaal hier alleen float-ruis af en blijft alles
    // zoals het was.
    const wpModel = ownPost || isDirectModel(item);
    const ruis = 1e-9 * Math.max(1, Math.abs(splitLoon) + Math.abs(splitMat));
    if (wpModel && splitSum > 0 && Math.abs(splitSum - total) > ruis) {
      loonAmt = total * splitLoon / splitSum;
      matAmt = total - loonAmt;
    }

    out.loon += loonAmt;

    switch (item.resourceType) {
      case 'arbeid':
        // 'arbeid' regel: total goes to loon (in addition to any split-derived loon)
        out.loon += matAmt;
        break;
      case 'materieel':
        out.materieel += matAmt;
        break;
      case 'overig':
        out.stelpost += matAmt;
        break;
      case 'materiaal':
      default:
        out.materiaal += matAmt;
        break;
    }
  }
  return out;
}

/**
 * Directe kosten (excl. staart) die onder het lage btw-tarief vallen, op
 * basis van de per-onderdeel markering (CostItem.btwTarief). Kinderen erven
 * het tarief van hun ouder; alleen bladeren (rijen zonder kinderen) tellen
 * mee, zodat een hoog-override binnen een laag hoofdstuk correct aftrekt.
 */
export function computeBtwLaagDirect(items: CostItem[]): number {
  const childrenOf = new Map<string | null, CostItem[]>();
  for (const it of items) {
    if (isStagartRowType(it.rowType)) continue;
    const list = childrenOf.get(it.parentId) ?? [];
    list.push(it);
    childrenOf.set(it.parentId, list);
  }
  const walk = (node: CostItem, inherited: 'hoog' | 'laag'): number => {
    const eff = node.btwTarief ?? inherited;
    const kids = childrenOf.get(node.id);
    // Een post waarvan de kinderen samen niets opleveren (bv. alleen een
    // tekstregel) telt in rollup met zijn eigen prijs; hier dus ook als blad.
    const ownCounts = node.rowType !== 'chapter' && !!kids && kids.reduce((s, k) => s + k.total, 0) === 0;
    if (!kids || kids.length === 0 || ownCounts) {
      return eff === 'laag' ? node.total : 0;
    }
    return kids.reduce((s, k) => s + walk(k, eff), 0);
  };
  return (childrenOf.get(null) ?? []).reduce((s, top) => s + walk(top, 'hoog'), 0);
}

/** Returns items with staart_* rows updated to have staartItemBreakdown filled in.
 *  Pure: returns new array, leaves input untouched (except non-staart items are passed through). */
export function computeStaartItemBreakdowns(items: CostItem[]): CostItem[] {
  const kostprijs = computeKostprijsBreakdown(items);
  const totaalKolommen =
    kostprijs.loon + kostprijs.materiaal + kostprijs.materieel +
    kostprijs.stelpost + kostprijs.onderaanneming;

  // Track running cumulative — alles EXCLUSIEF btw. De btw wordt in een
  // tweede stap over het eind-excl-bedrag (inclusief afronding) berekend,
  // zodat het doelbedrag altijd "excl. btw, incl. opslagen en afronding"
  // betekent — onafhankelijk van waar de btw-regel in de volgorde staat.
  let cumulative = totaalKolommen;
  // Resource-column running totals also accumulate
  const running = { ...kostprijs };

  type BD = StaartItemBreakdown;
  const bdOf = new Map<string, BD>();
  const staartItems = items.filter(i => i.rowType?.startsWith('staart_'));

  // Pass 1: alle niet-btw-staartregels in arrayvolgorde (cascade, excl. btw)
  for (const item of staartItems) {
    if (item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag') continue;
    const pct = (item.staartPercentage ?? 0) / 100;
    // Vlakke staart (BasCalc): percentage over de directe kosten i.p.v.
    // over het opgehoogde bedrag (cascade). Zie CostItem.staartBasis.
    const vlak = item.staartBasis === 'kostprijs';

    let bd: BD = {
      loon: 0, materiaal: 0, materieel: 0, stelpost: 0, onderaanneming: 0,
      bedrag: 0, subtotaal: 0, totaal: cumulative,
    };

    switch (item.rowType) {
      case 'staart_ak_oa': {
        // Standaard alleen over de onderaanneming. Alleen op uitdrukkelijke keuze
        // ('cumulatief') tellen de bedragen van de opslagen erboven mee.
        const base = item.staartBasis === 'cumulatief'
          ? kostprijs.onderaanneming + (cumulative - totaalKolommen)
          : running.onderaanneming;
        const v = base * pct;
        bd = { ...bd, onderaanneming: v, bedrag: base, subtotaal: v };
        running.onderaanneming += v;
        cumulative += v;
        bd.totaal = cumulative;
        break;
      }
      case 'staart_abk':
      case 'staart_garanties':
      case 'staart_wvpm': {
        // Vlak: over de oorspronkelijke kostprijskolommen; cascade: over de
        // running (door eerdere opslagen opgehoogde) kolommen.
        const bLoon = vlak ? kostprijs.loon : running.loon;
        const bMat = vlak ? kostprijs.materiaal : running.materiaal;
        const bMatrl = vlak ? kostprijs.materieel : running.materieel;
        const base = bLoon + bMat + bMatrl;
        const loon = bLoon * pct;
        const mat = bMat * pct;
        const matrl = bMatrl * pct;
        const v = loon + mat + matrl;
        bd = { ...bd, loon, materiaal: mat, materieel: matrl, bedrag: base, subtotaal: v };
        if (!vlak) {
          running.loon += loon;
          running.materiaal += mat;
          running.materieel += matrl;
        }
        cumulative += v;
        bd.totaal = cumulative;
        break;
      }
      case 'staart_risico':
      case 'staart_winst':
      case 'staart_verzekering': {
        const base = vlak ? totaalKolommen : cumulative;
        const v = base * pct;
        bd = { ...bd, bedrag: base, subtotaal: v };
        cumulative += v;
        bd.totaal = cumulative;
        break;
      }
      case 'staart_afronding': {
        if (item.staartVastBedrag != null) {
          // Handmatig ingevulde afronding: vast bedrag.
          bd = { ...bd, subtotaal: item.staartVastBedrag };
          cumulative += item.staartVastBedrag;
        } else if (item.staartDoelbedrag != null) {
          // Vaste sluitpost: doelbedrag = gewenst totaal excl. btw incl.
          // opslagen; de afronding is het verschil met de berekende som.
          const v = item.staartDoelbedrag - cumulative;
          bd = { ...bd, subtotaal: v };
          cumulative = item.staartDoelbedrag;
        } else {
          // Automatisch afronden op de ingestelde stap; standaard 0 =
          // niet afronden (afronding blijft € 0,00 tot je een stap kiest).
          const stap = item.staartAfrondingStap ?? 0;
          const rounded = stap > 0
            ? Math.round((Math.round(cumulative / stap) * stap) * 100) / 100
            : cumulative;
          const v = rounded - cumulative;
          bd = { ...bd, subtotaal: v };
          cumulative = rounded;
        }
        bd.totaal = cumulative;
        break;
      }
      // Legacy staart_ukk/ak/wr — percentage-of-cumulative (of vlak over kostprijs)
      case 'staart_ukk':
      case 'staart_ak':
      case 'staart_wr': {
        const base = vlak ? totaalKolommen : cumulative;
        const v = base * pct;
        bd = { ...bd, bedrag: base, subtotaal: v };
        cumulative += v;
        bd.totaal = cumulative;
        break;
      }
    }

    bdOf.set(item.id, bd);
  }

  // Pass 2: btw over het volledige excl-eindbedrag (inclusief afronding).
  // Laag tarief (staart_btw_laag) rekent over de grondslag; het hoge tarief
  // (staart_btw) over de rest. De grondslag komt uit de per-onderdeel
  // btw-markering (btwTarief, pro rata over het excl-eindbedrag) en anders
  // uit de handmatig ingevulde staartBtwBasis.
  const exclEind = cumulative;
  const laagDirect = computeBtwLaagDirect(items);
  // Zelfde (hiërarchische) basis voor teller en noemer, zodat de fractie ook
  // klopt wanneer kale posten buiten de regel-kolommen vallen.
  const directTotaal = items
    .filter((i) => i.parentId === null && !isStagartRowType(i.rowType))
    .reduce((s, i) => s + i.total, 0);
  const laagBasisRaw = laagDirect > 0 && directTotaal > 0
    ? (laagDirect / directTotaal) * exclEind
    : staartItems
        .filter((i) => i.rowType === 'staart_btw_laag')
        .reduce((s, i) => s + (i.staartBtwBasis ?? 0), 0);
  const laagGrondslagTotaal = Math.min(
    Math.max(laagBasisRaw, 0),
    Math.max(exclEind, 0),
  );
  const markeringActief = laagDirect > 0;
  let btwCumulative = exclEind;
  let laagResterend = laagGrondslagTotaal;
  for (const item of staartItems) {
    if (item.rowType !== 'staart_btw' && item.rowType !== 'staart_btw_laag') continue;
    const pct = (item.staartPercentage ?? 0) / 100;
    let basis: number;
    if (item.rowType === 'staart_btw_laag') {
      // Bij per-onderdeel markering: de berekende grondslag; anders de eigen
      // ingevulde grondslag, begrensd op wat er (na eerdere laag-regels) over is.
      basis = markeringActief
        ? laagResterend
        : Math.min(Math.max(item.staartBtwBasis ?? 0, 0), laagResterend);
      laagResterend -= basis;
    } else {
      basis = exclEind - laagGrondslagTotaal;
    }
    const v = basis * pct;
    btwCumulative += v;
    bdOf.set(item.id, {
      loon: 0, materiaal: 0, materieel: 0, stelpost: 0, onderaanneming: 0,
      bedrag: basis, subtotaal: v, totaal: btwCumulative,
    });
  }

  return items.map((item) => {
    const bd = bdOf.get(item.id);
    if (!bd) return item;
    // Eenheidsprijs hoort bij dezelfde grondslag als het totaal (percentage ×
    // grondslag / 100); de derde pas rekende met een andere basis.
    const unitPrice = item.rowType === 'staart_afronding' ? 0 : bd.bedrag / 100;
    const calculated: Partial<Pick<CostItem, CalculatedField>> = { staartItemBreakdown: bd, total: bd.subtotaal, unitPrice };
    return { ...item, ...calculated };
  });
}

/** Sum of all top-level items (including staartkosten) = aanneemsom */
export function getGrandTotal(items: CostItem[]): number {
  return getStaartBreakdown(items).aanneemsomAfgerond;
}

/** Sum of only non-staart top-level items = kostprijs (directe kosten) */
export function getKostprijs(items: CostItem[]): number {
  return items
    .filter(item => item.parentId === null && !isStagartRowType(item.rowType))
    .reduce((sum, item) => sum + item.total, 0);
}

/** Get the aanneemsom breakdown for display purposes */
export interface StaartBreakdown {
  // Legacy fields (backward compatible)
  kostprijs: number;
  ukkAmount: number;
  ukkPercentage: number;
  subtotaal1: number;
  akAmount: number;
  akPercentage: number;
  subtotaal2: number;
  wrAmount: number;
  wrPercentage: number;
  aanneemsom: number;
  afronding: number;
  aanneemsomAfgerond: number;
  // Bouw 1 model fields
  totaalKolommen: number;
  akOaAmount: number;
  akOaPercentage: number;
  abkAmount: number;
  abkPercentage: number;
  garantiesAmount: number;
  garantiesPercentage: number;
  wvpmAmount: number;
  wvpmPercentage: number;
  kostprijsBouw1: number;       // totaalKolommen + ak_oa + abk + garanties + wvpm (Bouw 1 staart model)
  risicoAmount: number;
  risicoPercentage: number;
  winstAmount: number;
  winstPercentage: number;
  verzekeringAmount: number;
  verzekeringPercentage: number;
  aanneemsomExcl: number;        // kostprijsBouw1 + risico + winst + verzekering
  btwAmount: number;
  btwPercentage: number;
  /** Grondslag waarover het hoge btw-tarief rekent (excl-eind − lage grondslag). */
  btwGrondslag: number;
  btwLaagAmount: number;
  btwLaagPercentage: number;
  /** Ingevulde grondslag voor het lage tarief (0 = niet in gebruik). */
  btwLaagGrondslag: number;
}

export function getStaartBreakdown(items: CostItem[]): StaartBreakdown {
  const totaalKolommen = getKostprijs(items);
  // Legacy fields
  let ukkAmount = 0, ukkPercentage = 0;
  let akAmount = 0, akPercentage = 0;
  let wrAmount = 0, wrPercentage = 0;
  let afronding = 0;
  // Bouw 1 fields
  let akOaAmount = 0, akOaPercentage = 0;
  let abkAmount = 0, abkPercentage = 0;
  let garantiesAmount = 0, garantiesPercentage = 0;
  let wvpmAmount = 0, wvpmPercentage = 0;
  let risicoAmount = 0, risicoPercentage = 0;
  let winstAmount = 0, winstPercentage = 0;
  let verzekeringAmount = 0, verzekeringPercentage = 0;
  let btwAmount = 0, btwPercentage = 0, btwGrondslag = 0;
  let btwLaagAmount = 0, btwLaagPercentage = 0, btwLaagGrondslag = 0;

  // Amounts add up: an estimate can hold more than one markup of a kind
  // (#189, own markups are staart_ukk and staart_wr rows). The percentage is the last one's.
  for (const item of items) {
    if (item.rowType === 'staart_ukk') { ukkAmount += item.total; ukkPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_ak') { akAmount += item.total; akPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_wr') { wrAmount += item.total; wrPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_ak_oa') { akOaAmount += item.total; akOaPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_abk') { abkAmount += item.total; abkPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_garanties') { garantiesAmount += item.total; garantiesPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_wvpm') { wvpmAmount += item.total; wvpmPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_risico') { risicoAmount += item.total; risicoPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_winst') { winstAmount += item.total; winstPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_verzekering') { verzekeringAmount += item.total; verzekeringPercentage = item.staartPercentage ?? 0; }
    if (item.rowType === 'staart_btw') { btwAmount = item.total; btwPercentage = item.staartPercentage ?? 0; btwGrondslag = item.staartItemBreakdown?.bedrag ?? 0; }
    if (item.rowType === 'staart_btw_laag') { btwLaagAmount = item.total; btwLaagPercentage = item.staartPercentage ?? 0; btwLaagGrondslag = item.staartItemBreakdown?.bedrag ?? 0; }
    if (item.rowType === 'staart_afronding') { afronding = item.total; }
  }

  // Legacy cascade
  const subtotaal1 = totaalKolommen + ukkAmount;
  const subtotaal2 = subtotaal1 + akAmount;

  // Bouw 1 cascade
  const kostprijsBouw1 = totaalKolommen + akOaAmount + abkAmount + garantiesAmount + wvpmAmount;
  const aanneemsomExcl = kostprijsBouw1 + risicoAmount + winstAmount + verzekeringAmount;

  // Combined: use whichever model is active (legacy or Bouw 1)
  // Legacy aanneemsom = subtotaal2 + wrAmount, Bouw 1 = aanneemsomExcl
  const aanneemsom = subtotaal2 + wrAmount + akOaAmount + abkAmount + garantiesAmount + wvpmAmount + risicoAmount + winstAmount + verzekeringAmount;
  const aanneemsomAfgerond = aanneemsom + btwAmount + btwLaagAmount + afronding;

  return {
    kostprijs: totaalKolommen, totaalKolommen,
    ukkAmount, ukkPercentage, subtotaal1, akAmount, akPercentage, subtotaal2,
    wrAmount, wrPercentage,
    aanneemsom, afronding, aanneemsomAfgerond,
    akOaAmount, akOaPercentage, abkAmount, abkPercentage,
    garantiesAmount, garantiesPercentage, wvpmAmount, wvpmPercentage,
    kostprijsBouw1, risicoAmount, risicoPercentage,
    winstAmount, winstPercentage, verzekeringAmount, verzekeringPercentage,
    aanneemsomExcl, btwAmount, btwPercentage, btwGrondslag,
    btwLaagAmount, btwLaagPercentage, btwLaagGrondslag,
  };
}

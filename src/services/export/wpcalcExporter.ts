/**
 * WPCalc (.calc) exporter
 *
 * Exports the app's internal data model to a WPCalc-compatible Access MDB file.
 * This requires the Tauri backend (Windows only) since MDB writing uses ODBC via PowerShell.
 *
 * The Rust Tauri command:
 * 1. Copies an embedded empty .calc MDB template to the target path
 * 2. Populates all tables (calculaties, data, staart, tarieven) via ADO/OLEDB
 */

import type { CostItem, CostSchedule, CompanyInfo, StagartRow, StaartItemBreakdown } from '@/types/costModel';
import { isTauriEnvironment } from '@/services/file/nativeFileService';
import { companyPostalLine } from '@/services/company/companyDetails';
import { currencyNotInFormatWarning } from '@/services/exporters/xmlBuilder';
import { computeKostprijsBreakdown, computeStaartItemBreakdowns, effectiveTarieven } from '@/services/calculation/calculator';
import { markupBlocks } from '@/services/calculation/markupBlocks';
import { regelParts } from '@/services/calculation/regelParts';
import { wrapRootPosts } from '@/services/exporters/xmlBuilder';
import { uiText } from '@/i18n/uiText';
import { writeStaartCode } from '@/services/importers/staartCode';

/**
 * Export the current budget as a WPCalc .calc file.
 * Returns the saved file path with the warnings, or null if cancelled.
 */
export async function exportWpCalcFile(
  schedule: CostSchedule,
  items: CostItem[],
  companyInfo?: CompanyInfo | null,
): Promise<{ path: string; warnings: string[] } | null> {
  if (!isTauriEnvironment()) {
    throw new Error('WPCalc export is only available in the desktop app (requires Access OLEDB driver).');
  }

  // Show save dialog
  const { save } = await import('@tauri-apps/plugin-dialog');
  const outputPath = await save({
    filters: [{ name: 'WPCalc', extensions: ['calc'] }],
    defaultPath: `${schedule.projectName || schedule.name || 'begroting'}.calc`,
  });

  if (!outputPath) return null;

  // Build the export request matching the Rust struct
  const { warnings, ...request } = buildExportRequest(schedule, items, companyInfo);

  // Invoke the Tauri command
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('export_wpcalc', {
    request,
    outputPath,
  });

  return { path: outputPath, warnings };
}

const isPost = (item: CostItem): boolean => item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';

/**
 * De regel voor een post die zelf in het bestand moet: WpCalc bewaart op de
 * post alleen een kop. Een post zonder regels krijgt er een met zijn aantal en
 * prijs; een post met regels alleen als zijn eigen prijs telt omdat de regels
 * niets opleveren (zie `rollup` in de calculator). Anders null.
 */
function ownPriceRow(item: CostItem, children: CostItem[]): CostItem | null {
  if (!isPost(item)) return null;
  const price = (item.normUnitPrice ?? 0) + (item.materialPrice ?? 0);
  const counts = children.length === 0
    ? !!(item.quantity || price || item.laborPrice)
    : item.total !== 0 && children.reduce((sum, child) => sum + child.total, 0) === 0;
  if (!counts) return null;
  return { ...item, id: `${item.id}-own`, rowType: 'regel', normUnitPrice: price, materialPrice: null, normQuantity: null, normFactor: null };
}

/**
 * De rijen in de drie lagen die WpCalc kent: hoofdstuk, post en regel. Een
 * genest hoofdstuk wordt een eigen hoofdstuk na het bovenliggende, losse
 * rijen krijgen een hoofdstuk (`wrapRootPosts`), en van een post onder een
 * post komen de regels bij de bovenste post, met zijn naam erboven. Geen
 * bedrag valt weg en geen bedrag telt dubbel.
 */
function wpcalcRows(items: CostItem[], name: string): { rows: CostItem[]; flattened: boolean } {
  const grouped = wrapRootPosts(items, (it) => it.rowType !== 'chapter' && it.rowType !== 'witregel' && !it.rowType.startsWith('staart_'), name);
  let flattened = grouped !== items;
  const byParent = new Map<string | null, CostItem[]>();
  for (const item of grouped) {
    if (item.rowType.startsWith('staart_')) continue;
    const list = byParent.get(item.parentId ?? null) ?? [];
    list.push(item);
    byParent.set(item.parentId ?? null, list);
  }
  const childrenOf = (id: string | null): CostItem[] => byParent.get(id) ?? [];

  const rows: CostItem[] = [];
  const add = (row: CostItem, parentId: string | null, depth: number) => rows.push({ ...row, parentId, depth, sortOrder: rows.length });

  const addLines = (item: CostItem, postId: string): void => {
    for (const child of childrenOf(item.id)) {
      if (!isPost(child) && child.rowType !== 'chapter') { add(child, postId, 2); continue; }
      flattened = true;
      const heading: CostItem = { ...child, rowType: 'tekstregel', quantity: null, normUnitPrice: null, materialPrice: null, laborPrice: null, normQuantity: null, unitPrice: 0, total: 0 };
      add(ownPriceRow(child, childrenOf(child.id)) ?? heading, postId, 2);
      addLines(child, postId);
    }
  };
  const addChapter = (chapter: CostItem): void => {
    add(chapter, null, 0);
    const nested: CostItem[] = [];
    for (const child of childrenOf(chapter.id)) {
      if (child.rowType === 'chapter') { nested.push(child); continue; }
      add(child, chapter.id, 1);
      if (!isPost(child)) continue;
      const own = ownPriceRow(child, childrenOf(child.id));
      if (own) add(own, child.id, 2);
      addLines(child, child.id);
    }
    if (nested.length > 0) flattened = true;
    nested.forEach(addChapter);
  };
  childrenOf(null).filter((it) => it.rowType === 'chapter').forEach(addChapter);
  return { rows, flattened };
}

/**
 * Prijs, norm en uurloon van een regel, zo dat de Rust-kant (kosteneh = prijs
 * + norm × tarief) op het bedrag van de app uitkomt. WpCalc kent geen
 * verbruiksnorm, opslagregel of productiecapaciteit: die kosten per eenheid
 * gaan mee als prijs, en de norm is loon ÷ uurloon. Zo blijft ook een direct
 * ingevuld loon zonder norm bestaan; zonder uurloon is dat één uur van dat loon.
 */
function wpcalcPrice(item: CostItem, rates: Record<string, number>, rounded: boolean) {
  const quantity = item.quantity ?? 0;
  const { purchaseAmount, labourAmount: labour } = regelParts({ ...item, quantity: 1 });
  // Met een afrondingsregel (#83) is het bedrag van de regel al afgerond; het verschil komt in de prijs.
  const materialPrice = rounded && quantity !== 0 ? item.total / quantity - labour : purchaseAmount;
  const labourRate = item.labourRate ?? null;
  if (labour === 0) return { materialPrice, normQuantity: 0, labourRate };
  // Zonder groep rekent de Rust-kant met het tarief van groep A.
  const rate = labourRate ?? rates[item.tariefGroep ?? 'A'] ?? 0;
  return rate !== 0 ? { materialPrice, normQuantity: labour / rate, labourRate } : { materialPrice, normQuantity: 1, labourRate: labour };
}

/**
 * Transform the app's data model into the WpCalcExportRequest format
 * expected by the Rust backend, with the warnings for the user.
 */
export function buildExportRequest(
  schedule: CostSchedule,
  items: CostItem[],
  companyInfo?: CompanyInfo | null,
) {
  // De tarieven waarmee de app rekent: zonder (of met een lege) tabel de
  // standaardtarieven, anders schrijft de export loon 0 (knownbug 287).
  const tarieven = effectiveTarieven(schedule);
  const { rows, flattened } = wpcalcRows(items, schedule.name || schedule.projectName || 'Begroting');
  return {
    warnings: flattened ? [uiText('export.calcFlattened', 'A .calc file has only chapters, items and lines. Nested chapters became chapters of their own, items without a chapter were put in one, and sub-items became lines of the item above them. The amounts are the same.')] : [],
    schedule: {
      name: schedule.name || '',
      projectName: schedule.projectName || '',
      projectNumber: schedule.projectNumber || '',
      client: schedule.client || '',
      author: schedule.author || '',
      description: schedule.description || '',
      algemeneKosten: schedule.algemeneKosten || 0,
      winstRisico: schedule.winstRisico || 0,
      tarieven,
      // De staart zoals hij nu in de app staat, niet de staartRows van een
      // eerdere WpCalc-import (knownbug 272).
      staartRows: buildStaartRows(items),
      valuta: valutaFieldText(schedule.currency),
    },
    items: rows.map((item) => ({
      id: item.id,
      code: item.code || '',
      description: item.description || '',
      rowType: item.rowType,
      quantity: item.quantity,
      unit: item.unit || 'st',
      unitPrice: item.unitPrice || 0,
      total: item.total || 0,
      laborPrice: item.laborPrice,
      depth: item.depth || 0,
      parentId: item.parentId,
      sortOrder: item.sortOrder || 0,
      resourceType: item.resourceType,
      tariefGroep: item.tariefGroep,
      normUnitPrice: item.normUnitPrice,
      // Alleen een regel heeft in het bestand een prijs; een hoofdstuk of post is er een kop.
      ...(item.rowType === 'regel'
        ? wpcalcPrice(item, tarieven, !!schedule.priceRounding)
        : { materialPrice: null, normQuantity: null, labourRate: null }),
    })),
    companyInfo: companyInfo
      ? {
          name: companyInfo.name || '',
          postalAddress: companyInfo.postalAddress || '',
          postalCity: companyPostalLine(companyInfo),
        }
      : null,
  };
}

/**
 * Tekst voor `calculaties.valuta`. Dat veld is twee tekens breed, dus een
 * ISO-code past er niet in: euro en gulden gaan mee als het teken dat de
 * import terugleest, elke andere valuta blijft leeg (knownbug 273).
 */
function valutaFieldText(currency: string | null | undefined): string {
  const code = (currency ?? '').trim().toUpperCase();
  return code === 'EUR' ? '€' : code === 'NLG' ? 'fl' : '';
}

/** Melding vóór het exporteren als de valuta niet in het bestand past en de ontvanger dus euro's leest (knownbug 273). */
export function wpcalcCurrencyWarning(currency: string | null | undefined): string | null {
  return valutaFieldText(currency) ? null : currencyNotInFormatWarning('WPCalc (.calc)', currency);
}

/** WpCalc-label en itemtype per staartsoort (1 = over de kolommen, 2 = over de kostprijs, 64 = btw, 128 = afronding). */
const STAART_EXPORT: Record<string, { label: string; itemtype: number }> = {
  staart_ak_oa: { label: 'Algemene kosten over onderaanneming:', itemtype: 1 },
  staart_abk: { label: 'Algemene bedrijfskosten:', itemtype: 1 },
  staart_garanties: { label: 'Garanties:', itemtype: 1 },
  staart_wvpm: { label: 'Werkvoorbereiding & projectmanagement', itemtype: 1 },
  staart_ukk: { label: 'Uitvoeringskosten:', itemtype: 1 },
  staart_risico: { label: 'Risico:', itemtype: 2 },
  staart_winst: { label: 'Winst:', itemtype: 2 },
  staart_verzekering: { label: 'Verzekering:', itemtype: 2 },
  staart_ak: { label: 'Algemene kosten:', itemtype: 2 },
  staart_wr: { label: 'Winst & risico:', itemtype: 2 },
  staart_afronding: { label: 'Afronding', itemtype: 128 },
  staart_btw_laag: { label: 'Btw laag:', itemtype: 64 },
  staart_btw: { label: 'Btw hoog:', itemtype: 64 },
};
const BTW = ['staart_btw_laag', 'staart_btw'];

/**
 * Staartregels voor het WpCalc-bestand, gebouwd uit de staart_*-regels zoals
 * de app ze nu rekent (percentage, grondslag, bedrag), in de vaste
 * WpCalc-indeling: eerst de opslagen in het kostprijsblok van Uren & opslagen
 * (markupBlocks), dan "Totaal kostprijs", dan de andere opslagen en de
 * afronding, dan de btw. Binnen elk
 * deel blijft de volgorde van de app. Het lopende totaal wordt in die
 * bestandsvolgorde opgeteld, zodat het aansluit op de totaalregels. Het label
 * is de naam in de app; soort, plek en grondslag staan in `code`, zodat de
 * import elke regel weer herkent (#219). Zonder staartregels `null`: dan
 * schrijft de Rust-kant alleen de standaard totaalregels.
 */
export function buildStaartRows(items: CostItem[]): StagartRow[] | null {
  const live = computeStaartItemBreakdowns(items);
  const staart = live.filter((i) => i.rowType in STAART_EXPORT);
  if (staart.length === 0) return null;

  const kolommen = computeKostprijsBreakdown(live);
  const totaalKolommen = kolommen.loon + kolommen.materiaal + kolommen.materieel + kolommen.stelpost + kolommen.onderaanneming;
  const empty = { loon: null, materiaal: null, materieel: null, stelpost: null, onderaanneming: null, bedrag: null, subtotaal: null };
  const totalRow = (label: string, itemtype: number, totaal: number): StagartRow =>
    ({ label, percentage: null, ...empty, totaal, itemtype });
  const rowOf = (item: CostItem): StagartRow => {
    const { label, itemtype } = STAART_EXPORT[item.rowType];
    const own = (item.description ?? '').trim();
    const bd: StaartItemBreakdown | undefined = item.staartItemBreakdown;
    return {
      // Het veld `omschrijving` is 200 tekens breed.
      label: (own || label).slice(0, 200),
      code: writeStaartCode(item, staart.indexOf(item)),
      percentage: item.rowType === 'staart_afronding' ? null : item.staartPercentage ?? null,
      loon: bd?.loon ?? null,
      materiaal: bd?.materiaal ?? null,
      materieel: bd?.materieel ?? null,
      stelpost: bd?.stelpost ?? null,
      onderaanneming: bd?.onderaanneming ?? null,
      bedrag: bd?.bedrag ?? null,
      subtotaal: bd?.subtotaal ?? item.total,
      totaal: null, // lopend totaal, hieronder in bestandsvolgorde
      itemtype,
    };
  };
  // Regels die hieraan voldoen, in de volgorde waarin ze in de app staan.
  const blocks = markupBlocks(staart);
  const rowsOf = (match: (item: CostItem) => boolean) => staart.filter(match).map(rowOf);
  // Lopend totaal in bestandsvolgorde, vanaf het totaal van de vorige totaalregel.
  let running = totaalKolommen;
  const withRunning = (rows: StagartRow[]) => rows.map((r) => ({ ...r, totaal: (running += r.subtotaal ?? 0) }));

  const phase1 = withRunning(rowsOf(blocks.inCostPrice));
  const kostprijs = running;
  const excl = withRunning(rowsOf((i) => !BTW.includes(i.rowType) && !blocks.inCostPrice(i)));
  const exclBtw = running;
  const btw = withRunning(rowsOf((i) => BTW.includes(i.rowType)));
  return [
    { ...totalRow('Totaal kolommen:', 32, totaalKolommen), ...kolommen },
    ...phase1, totalRow('Totaal kostprijs:', 4, kostprijs),
    ...excl, totalRow('Totaal excl. btw.:', 4, exclBtw),
    ...btw, totalRow('Totaalprijs incl. btw.:', 4, running),
  ];
}

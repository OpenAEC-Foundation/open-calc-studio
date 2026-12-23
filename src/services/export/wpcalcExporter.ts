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
import { writeStaartCode } from '@/services/importers/staartCode';

/**
 * Export the current budget as a WPCalc .calc file.
 * Returns the saved file path, or null if cancelled.
 */
export async function exportWpCalcFile(
  schedule: CostSchedule,
  items: CostItem[],
  companyInfo?: CompanyInfo | null,
): Promise<string | null> {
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
  const request = buildExportRequest(schedule, items, companyInfo);

  // Invoke the Tauri command
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('export_wpcalc', {
    request,
    outputPath,
  });

  return outputPath;
}

/**
 * Transform the app's data model into the WpCalcExportRequest format
 * expected by the Rust backend.
 */
export function buildExportRequest(
  schedule: CostSchedule,
  items: CostItem[],
  companyInfo?: CompanyInfo | null,
) {
  return {
    schedule: {
      name: schedule.name || '',
      projectName: schedule.projectName || '',
      projectNumber: schedule.projectNumber || '',
      client: schedule.client || '',
      author: schedule.author || '',
      description: schedule.description || '',
      algemeneKosten: schedule.algemeneKosten || 0,
      winstRisico: schedule.winstRisico || 0,
      // De tarieven waarmee de app rekent: zonder (of met een lege) tabel de
      // standaardtarieven, anders schrijft de export loon 0 (knownbug 287).
      tarieven: effectiveTarieven(schedule),
      // De staart zoals hij nu in de app staat, niet de staartRows van een
      // eerdere WpCalc-import (knownbug 272).
      staartRows: buildStaartRows(items),
      valuta: valutaFieldText(schedule.currency),
    },
    items: items
      .filter((item) => !item.rowType.startsWith('staart_'))
      .map((item) => ({
        id: item.id,
        code: item.code || '',
        description: item.description || '',
        rowType: item.rowType,
        quantity: item.quantity,
        unit: item.unit || 'st',
        unitPrice: item.unitPrice || 0,
        total: item.total || 0,
        materialPrice: item.materialPrice,
        laborPrice: item.laborPrice,
        depth: item.depth || 0,
        parentId: item.parentId,
        sortOrder: item.sortOrder || 0,
        resourceType: item.resourceType,
        tariefGroep: item.tariefGroep,
        labourRate: item.labourRate ?? null,
        // WpCalc kent geen productiecapaciteit: de norm daar is uren per
        // eenheid. Stuur daarom norm ÷ capaciteit mee, anders rekent de
        // export (kosteneh = prijs + norm × tarief) het loon te hoog.
        normQuantity: item.normQuantity != null ? item.normQuantity / (item.normFactor || 1) : null,
        normUnitPrice: item.normUnitPrice,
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

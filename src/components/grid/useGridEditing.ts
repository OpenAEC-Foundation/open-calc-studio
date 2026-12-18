import { parseTariefInput } from '@/services/calculation/tariefInput';
import { useCallback } from 'react';
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { isHoursColumn, getColumnsForView, columnFieldKey } from './gridConstants';
import { parseNumericInput } from '@/utils/numericInput';
import { measurementDecimalsOf, quantityMatchesLines, sameQuantity } from '@/services/measurement/measurementLines';
import type { CostItem, CostUnit } from '@/types/costModel';
import { fixedUrenForChapter, totalUrenForChapter } from '@/services/calculation/urenProrate';
import { variantItems } from '@/services/grid/variantScope';
import { formatCurrency, formatNumber } from '@/utils/formatting';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { needsRateChoice, needsTariefChoice, tariefChoicePreview } from '@/services/calculation/tariefChoice';
import { formatUnit } from '@/i18n/formatUnit';
import { resourceTypeLabel } from './resourceTypeLabel';
import { askTariefChoice } from './TariefChoiceDialog';
import { formatPerUnitPlain, hasNormDivisor, normDivisor, perUnitNorm } from '@/services/grid/perUnit';
import { priceIsHourlyRate, regelHourlyRate } from '@/services/calculation/regelParts';
import { shouldBeHourLine } from '@/services/calculation/hourLine';

/**
 * Tariefgroep op een verbruiksregel (norm = kg per m²): eerst vragen wat je
 * bedoelt. Een aparte arbeidsregel houdt deze regel zoals hij is; anders
 * wordt de norm hier uren per eenheid (de WP-Calc-manier).
 */
async function chooseTarief(item: CostItem, target: string | number): Promise<void> {
  const start = useAppStore.getState();
  // Een groep (A/B/C) of een getypt eigen uurloon (#173).
  const ownRate = typeof target === 'number';
  const group = ownRate ? '' : target;
  const rate = ownRate ? target : effectiveTarieven(start.schedule)[target] ?? 0;
  const p = tariefChoicePreview(item, rate);
  const money = (v: number) => formatCurrency(v, start.schedule.currency);
  const t = i18next.t.bind(i18next);
  const choice = await askTariefChoice({
    group,
    ownRate,
    unit: formatUnit(item.unit, t),
    type: resourceTypeLabel(item.resourceType ?? 'materiaal', t),
    qty: formatNumber(item.quantity),
    norm: formatNumber(item.normQuantity),
    price: money(item.normUnitPrice ?? 0),
    rate: money(rate),
    before: money(p.before),
    priced: money(p.priced),
    labour: money(p.labour),
    after: money(p.after),
  });
  if (choice === 'cancel') return;

  const s = useAppStore.getState();
  const current = s.items.find((i) => i.id === item.id);
  if (!current) return;
  if (choice === 'hours') {
    s.pushHistory(s.items, i18next.t('grid:undo.editCell', { column: 'tarief' }));
    if (ownRate) s.updateItem(current.id, 'labourRate', rate);
    else s.updateItem(current.id, 'tariefGroep', group);
    return;
  }

  // Aparte arbeidsregel direct onder deze regel, in uren: Aantal is het
  // aantal uren, Bedrag = uren × groepstarief. Uur + Arbeid geeft vanzelf
  // norm 1; de uren vul je zelf in: de cursor staat in Aantal.
  if (!current.parentId) return;
  s.pushHistory(s.items, i18next.t('grid:undo.labourLine'));
  const newId = s.addRegel(current.parentId, current.id);
  if (!newId) return;
  s.updateItem(newId, 'description', i18next.t('grid:tariefChoice.labourLine', { name: current.description }));
  s.updateItem(newId, 'resourceType', 'arbeid');
  s.updateItem(newId, 'unit', 'uur');
  s.updateItem(newId, 'quantity', null);
  if (ownRate) {
    // Eerst het eigen loon, dan de groep die "uur + arbeid" zelf neerzette weg.
    s.updateItem(newId, 'labourRate', rate);
    s.updateItem(newId, 'tariefGroep', null);
  } else {
    s.updateItem(newId, 'tariefGroep', group);
  }

  const after = useAppStore.getState();
  after.revealItem(newId);
  const row = after.getGridRows().findIndex((r) => r.id === newId);
  const qtyCol = getColumnsForView(after.gridView, !!after.schedule.branchesEnabled).findIndex((c) => c.key === 'quantity');
  if (row >= 0 && qtyCol >= 0) after.setActiveCell(row, qtyCol, newId);
}

/**
 * De regel zoals hij na deze Soort-, Eenheid- of Uurloon-keuze wordt, voor de
 * vraag of hij een uurregel wordt. `undefined` = ongeldige invoer.
 */
function withHourLineEdit(item: CostItem, type: string, value: string): CostItem | undefined {
  if (type === 'resource-select') return { ...item, resourceType: (value || null) as CostItem['resourceType'] };
  if (type === 'unit-select') return { ...item, unit: value as CostUnit };
  const choice = parseTariefInput(value);
  if (!choice) return undefined;
  // Een uurloon op een regel zonder soort maakt hem arbeid (updateItem).
  const resourceType = item.resourceType || 'arbeid';
  if (choice.kind === 'rate') return { ...item, resourceType, labourRate: choice.rate, tariefGroep: null };
  return { ...item, resourceType, labourRate: null, tariefGroep: choice.group };
}

export function useGridEditing() {
  const { updateItem, pushHistory, items, gridView, prorateUrenForChapter, schedule } = useAppStore();

  // Mét branchesEnabled: anders schuiven alle kolomindices één op zodra de
  // branch-kolom zichtbaar is en schrijft een commit naar het verkeerde veld.
  const columns = getColumnsForView(gridView, !!schedule.branchesEnabled);

  const commitEdit = useCallback(
    (item: CostItem, colIndex: number, value: string) => {
      const col = columns[colIndex];
      if (!col || !col.editable) return;

      // WPCalc: de uren-som op de hoofdstuk-FOOTERRIJ bewerken herrekent alle
      // regel-normen in dat hoofdstuk naar rato.
      if (item.id.startsWith('footer:') && isHoursColumn(col.key)) {
        const newTotal = parseNumericInput(value);
        if (newTotal != null && !isNaN(newTotal)) {
          const chapterId = item.id.replace('footer:', '');
          // Uren zonder norm schalen niet mee: een lager doel kan niet. Zeg dat,
          // in plaats van het getal stil te laten verdwijnen (en zonder undo-stap).
          const scope = schedule?.branchesEnabled && schedule.activeBranchId
            ? new Set(variantItems(items, schedule).map((it) => it.id)) : undefined;
          const fixed = fixedUrenForChapter(items, chapterId, scope);
          // Alleen vaste uren: dan schaalt er niets, ook niet naar boven.
          const normUren = totalUrenForChapter(scope ? items.filter((it) => scope.has(it.id)) : items, chapterId);
          if (fixed > 0 && normUren === 0) {
            if (Math.abs(newTotal - fixed) > 1e-9) {
              window.alert(i18next.t('grid:staart.hoursAllFixed', { fixed: formatNumber(fixed) }));
            }
            return;
          }
          if (fixed > 0 && newTotal < fixed) {
            window.alert(i18next.t('grid:staart.hoursBelowFixed', { fixed: formatNumber(fixed) }));
            return;
          }
          pushHistory(items, i18next.t('grid:undo.chapterHoursProrate'));
          prorateUrenForChapter(chapterId, newTotal);
        }
        return;
      }
      // Synthetische footerrijen verder nooit als item updaten
      if (item.id.startsWith('footer:')) return;

      // Afronding-staartregel: het ingevulde bedrag wordt een vaste
      // sluitpost; leegmaken schakelt terug naar automatisch afronden.
      if (item.rowType === 'staart_afronding' && col.key === 'total') {
        const parsed = parseNumericInput(value);
        if (parsed === null && value.trim() !== '') return;
        pushHistory(items, i18next.t('grid:undo.fillRounding'));
        updateItem(item.id, 'staartDoelbedrag', null);
        updateItem(item.id, 'staartVastBedrag', parsed);
        return;
      }

      // Hoeveelheid van een post met meetregels: die komt uit de regels. Een
      // ander getal typen haalt ze weg (#96) — eerst vragen.
      if ((col.key === 'quantity' || isHoursColumn(col.key)) && item.measurementLines?.length
        && (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost')) {
        const typed = parseNumericInput(value);
        if (typed === null && value.trim() !== '') return;
        if (sameQuantity(typed, item.quantity)) return;
        // De som van de regels intypen past de hoeveelheid aan en houdt de regels.
        if (!quantityMatchesLines({ quantity: typed, measurementLines: item.measurementLines }, measurementDecimalsOf(schedule))
          && !window.confirm(i18next.t('grid:measurement.replaceConfirm'))) return;
      }

      // Tariefgroep op een verbruiksregel: de norm zou ongemerkt uren worden.
      // (Kleine letter mag: "a" is groep A.)
      const tariefTyped = col.type === 'tarief-select' ? parseTariefInput(value) : undefined;
      if (tariefTyped?.kind === 'group' && tariefTyped.group && needsTariefChoice(item, tariefTyped.group)) {
        void chooseTarief(item, tariefTyped.group);
        return;
      }
      // Een getypt eigen uurloon zet een verbruiksregel net zo goed om: ook dan eerst vragen.
      if (tariefTyped?.kind === 'rate' && needsRateChoice(item)) {
        void chooseTarief(item, tariefTyped.rate);
        return;
      }
      // Ongeldige invoer in Uurloon ("D", "0") verandert niets: geen undo-stap.
      if (col.type === 'tarief-select' && tariefTyped === undefined) return;

      // Ongeldige getalinvoer (bv. "abc") verandert niets: dan ook geen
      // undo-stap, anders wist hij de redo-lijst (knownbug 46).
      if ((col.type === 'number' || col.type === 'currency')
        && parseNumericInput(value) === null && value.trim() !== '') return;

      // UI-2 Per eenheid op een regel met een deler uit UI-1 (capaciteit ≠ 1):
      // de cel toont norm ÷ deler, en wat je typt is de nieuwe waarde per
      // eenheid. Dan vervalt de deler: eerst vragen, nooit stil (#173).
      if (gridView === 'wpcalc' && col.key === 'productienorm' && item.rowType === 'regel' && hasNormDivisor(item)) {
        const typed = parseNumericInput(value);
        const shown = perUnitNorm(item);
        if (typed != null && shown != null && Math.abs(typed - shown) < 1e-9) return;
        // Leegmaken hoeft geen vraag: zonder norm doet de deler niets.
        if (typed != null && item.normQuantity && !window.confirm(i18next.t('grid:perUnit.dropDivisor', {
          norm: formatPerUnitPlain(item.normQuantity),
          cap: formatPerUnitPlain(normDivisor(item)),
          shown: formatPerUnitPlain(shown),
          typed: formatPerUnitPlain(typed),
          unit: formatUnit(item.unit, i18next.t.bind(i18next)),
        }))) return;
        pushHistory(items, i18next.t('grid:undo.editCell', { column: col.key }));
        // Eerst de deler weg, dan de norm: de regels in updateItem zien zo de eindtoestand.
        updateItem(item.id, 'normFactor', null);
        updateItem(item.id, 'normQuantity', typed);
        return;
      }

      // UI-2 Prijs op een regel met uurloon (#173): de cel toont het uurloon.
      // Een bedrag typen is een eigen uurloon, net als in de kolom Uurloon;
      // leegmaken haalt het uurloon weg. Er komt geen tweede prijs bij.
      if (gridView === 'wpcalc' && col.key === 'normUnitPrice' && priceIsHourlyRate(item)) {
        const typed = parseNumericInput(value);
        const rate = regelHourlyRate(item, effectiveTarieven(schedule));
        if (typed === null) {
          pushHistory(items, i18next.t('grid:undo.editCell', { column: col.key }));
          // Eerst het eigen loon, dan de groep: pas als beide weg zijn vervalt het loon.
          if (item.labourRate != null) updateItem(item.id, 'labourRate', null);
          if (item.tariefGroep) updateItem(item.id, 'tariefGroep', null);
          return;
        }
        // Een uurloon van 0 of minder telt niet, zoals in de kolom Uurloon.
        const own = Math.round(typed * 100) / 100;
        if (own <= 0 || (rate != null && Math.abs(own - rate) < 1e-9)) return;
        pushHistory(items, i18next.t('grid:undo.editCell', { column: col.key }));
        updateItem(item.id, 'labourRate', own);
        if (item.tariefGroep) updateItem(item.id, 'tariefGroep', null);
        return;
      }

      // UI-2: wordt de regel arbeid in uren met een uurloon maar zonder Per
      // eenheid, in welke volgorde je ook kiest, dan is dat 1 uur per uur en
      // wordt het uurloon de prijs (#173). Een oude prijs vervalt: eerst vragen.
      let toHourLine = false;
      if (gridView === 'wpcalc' && item.rowType === 'regel'
        && (col.type === 'resource-select' || col.type === 'unit-select' || col.type === 'tarief-select')) {
        const after = withHourLineEdit(item, col.type, value);
        if (after && shouldBeHourLine(after)) {
          const price = item.normUnitPrice || item.materialPrice || 0;
          if (price > 0 && !window.confirm(i18next.t('grid:hourLine.priceBecomesRate', {
            price: formatCurrency(price, schedule.currency),
            rate: formatCurrency(regelHourlyRate(after, effectiveTarieven(schedule)) ?? 0, schedule.currency),
            column: i18next.t('grid:columns.perUnit'),
          }))) return;
          toHourLine = true;
        }
      }

      pushHistory(items, i18next.t('grid:undo.editCell', { column: col.key }));

      const fieldKey = columnFieldKey(col.key);

      switch (col.type) {
        case 'text':
          updateItem(item.id, fieldKey, value);
          break;
        case 'number':
        case 'currency': {
          // Accepteert ook formules: "=12,2*2,22" of "12.2*2.2"
          const ruw = parseNumericInput(value);
          // Ongeldige (niet-lege) invoer wist de waarde niet
          if (ruw === null && value.trim() !== '') break;
          // Bedragen krijgen hoogstens twee decimalen — ook als er een
          // formule is ingevuld die meer oplevert (=10/3). Aantallen en
          // normen houden hun precisie; daar is meer nauwkeurigheid zinvol.
          const parsed = (col.type === 'currency' && ruw !== null)
            ? Math.round(ruw * 100) / 100
            : ruw;
          // Post-prijs: de Prijs-kolom is dé eigen prijs van een
          // (bewakings)post. Een geïmporteerd materiaal-/loonbedrag wissen
          // we mee, anders telt de oude prijs dubbel op bij de nieuwe.
          if (fieldKey === 'normUnitPrice'
            && (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost')) {
            if (item.materialPrice != null) updateItem(item.id, 'materialPrice', null);
            if (item.laborPrice != null) updateItem(item.id, 'laborPrice', null);
          }
          updateItem(item.id, fieldKey, parsed);
          break;
        }
        case 'unit-select':
          updateItem(item.id, fieldKey, value as CostUnit);
          break;
        case 'vn-select':
          updateItem(item.id, fieldKey, value);
          break;
        case 'tarief-select': {
          // Tar. (#173): een groep (A/B/C) óf een eigen uurloon (getal).
          // Leeg = geen van beide (#165): een materieelregel moet zonder loon kunnen.
          const choice = parseTariefInput(value);
          if (choice === undefined) break;
          if (choice.kind === 'rate') {
            // Eerst het eigen loon, dan de groep weg: zo vervalt het loon niet tussendoor.
            updateItem(item.id, 'labourRate', choice.rate);
            if (item.tariefGroep) updateItem(item.id, 'tariefGroep', null);
          } else {
            if (item.labourRate != null) updateItem(item.id, 'labourRate', null);
            updateItem(item.id, 'tariefGroep', choice.group);
          }
          break;
        }
        case 'resource-select':
          updateItem(item.id, 'resourceType', value || null);
          break;
      }

      if (toHourLine) {
        // Prijs weg, dan Per eenheid 1: dan rekent het loon uit norm × uurloon.
        const now = useAppStore.getState().items.find((i) => i.id === item.id);
        if (now && now.normQuantity == null) {
          if (now.normUnitPrice != null) updateItem(item.id, 'normUnitPrice', null);
          if (now.materialPrice != null) updateItem(item.id, 'materialPrice', null);
          if (now.laborPrice != null) updateItem(item.id, 'laborPrice', null);
          updateItem(item.id, 'normQuantity', 1);
        }
      }
    },
    [columns, updateItem, pushHistory, items, gridView, prorateUrenForChapter, schedule]
  );

  return { commitEdit };
}

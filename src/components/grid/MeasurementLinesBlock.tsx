import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { parseNumericInput } from '@/utils/numericInput';
import { decimalSeparator, formatDecimals, formatNumberForEdit } from '@/utils/formatting';
import {
  MEASUREMENT_FIELDS,
  isClipboardBlock,
  lineValue,
  measurementDecimalsOf,
  measurementDisplayDecimals,
  measurementSum,
  newMeasurementLine,
  parseClipboardBlock,
  pasteIntoMeasurementLines,
  quantityMatchesLines,
  subtotalValue,
} from '@/services/measurement/measurementLines';
import { isValidLineExpression, normalizeLineExpression } from '@/services/measurement/lineExpression';
import { applyShape, shapeFitsUnit, shapeForExpression, shapeOfLine, standardLineExcessUnit, standardLineMeasureCount, type MeasurementShape } from '@/services/measurement/measurementShapes';
import { MeasurementShapeMenu } from './MeasurementShapeMenu';
import { releaseEditingMeasurementPost, setEditingMeasurementPost } from './measurementEditing';
import {
  DEFAULT_REFERENCE_CODES,
  displayToFormula,
  formulaParts,
  formulaToDisplay,
  hasReferences,
  lineReferenceLabel,
  postHasReferences,
  postReferenceLabel,
  referenceProblems,
  referencedCellsInText,
  closeOpenBrackets,
  wrapRangeForInsert,
  wouldCreateCycle,
  type ReferenceCodes,
  type ReferenceContext,
} from '@/services/measurement/measurementRefs';
import type { TFunction } from 'i18next';
import type { CostItem, MeasurementField, MeasurementLine } from '@/types/costModel';

/**
 * Meetregels onder een post (#96): een ingesprongen tabelletje met
 * omschrijving, aantal, lengte, breedte, hoogte en subtotaal, zoals de
 * opbouw in Presto. Het tabelletje staat los van de gridnavigatie: het heeft
 * eigen invoervakken, en toetsen en plakken gaan niet door naar het grid.
 * Een blok cellen uit Excel plakken maakt er regels van.
 */

/** Hoogte van één regel in het tabelletje. */
export const MEASUREMENT_LINE_HEIGHT = 22;

/** Weergaven waarin de meetregels onder de post staan: UI-1, UI-2 en Eenvoudig. */
export const MEASUREMENT_VIEWS: ReadonlySet<string> = new Set(['st', 'wpcalc', 'simple']);

/**
 * Hoogte van het tabelletje: kop, regels en voetregel, plus wat lucht.
 * Ingeklapt is het één samenvattingsregel.
 */
export function measurementBlockHeight(item: Pick<CostItem, 'measurementLines' | 'measurementLinesCollapsed'>): number {
  const rows = item.measurementLinesCollapsed ? 1 : (item.measurementLines?.length ?? 0) + 2;
  return rows * MEASUREMENT_LINE_HEIGHT + 6;
}

const DESCRIPTION_MIN = 120;
const FIELD_WIDTH = 64;
const VALUE_WIDTH = 80;
const ACTION_WIDTH = 22;
/** Kolomafstand, binnenrand links/rechts en de accentlijn (zie grid.css). */
const GAP = 4, PAD_LEFT = 8, PAD_RIGHT = 4, BORDER = 2;

/** Smalste breedte waarbij alle kolommen nog passen. */
export const MEASUREMENT_MIN_WIDTH =
  DESCRIPTION_MIN + 4 * FIELD_WIDTH + 2 * VALUE_WIDTH + ACTION_WIDTH + 7 * GAP + PAD_LEFT + PAD_RIGHT + BORDER;
/**
 * Wat er rechts van de kolom Subtotaal nog komt (×-knop, afstand, rand),
 * min de binnenrand van een gridcel. Het tabelletje eindigt zoveel rechts
 * van de kolom Hoeveelheid, zodat het totaal precies onder de hoeveelheid
 * van de post staat.
 */
export const MEASUREMENT_TRAILING = ACTION_WIDTH + GAP + PAD_RIGHT - 6;

/** Sneltoetsen (met Ctrl) die vanuit een meetregel naar de app mogen. */
const APP_SHORTCUTS: ReadonlySet<string> = new Set(['s', 'o', 'n', 'p', '+', '=', '-', '_', '0']);

/** Esc: het vak terugzetten en de grid weer de focus geven, zodat pijltjes werken. */
function leaveToGrid(el: HTMLInputElement): void {
  const grid = el.closest<HTMLElement>('.cost-grid');
  el.blur();
  grid?.focus({ preventScroll: true });
}

/**
 * Getallen: maten op 2 tot 3 decimalen, een aantal zonder decimalen als het
 * heel is. Met een andere instelling van de afmetingenstaat (#139) schuift
 * dat mee; zie `measurementDisplayDecimals`.
 */
function numberFormats(decimals: number) {
  const { min, max } = measurementDisplayDecimals(decimals);
  return {
    fmt: (v: number | null | undefined): string => (v == null ? '' : formatDecimals(v, min, max) || '0'),
    fmtCount: (v: number | null | undefined): string => (v == null ? '' : formatDecimals(v, 0, max) || '0'),
  };
}

/** Uitkomst van een getypte formule met verwijzing. */
type CommitResult = 'none' | 'ok' | 'refused';

const NO_ITEMS: CostItem[] = [];
const EMPTY_SET: ReadonlySet<string> = new Set();
const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((k) => b.has(k));

/** Korte codes voor verwijzingen in de taal van de app (`R1.L`), met de Engelse als die ontbreken. */
function referenceCodes(t: TFunction): ReferenceCodes {
  const raw = t('grid:measurement.refCodes', { returnObjects: true }) as unknown;
  if (!raw || typeof raw !== 'object') return DEFAULT_REFERENCE_CODES;
  const codes = { ...DEFAULT_REFERENCE_CODES };
  for (const key of Object.keys(codes) as (keyof ReferenceCodes)[]) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'string' && v.trim()) codes[key] = v.trim();
  }
  return codes;
}

interface Props {
  item: CostItem;
  left: number;
  width: number;
  /**
   * De post is uit beeld gescrold terwijl er in zijn meetregels getypt wordt
   * (#139): het tabelletje blijft staan, hier (vanaf de bovenkant van de
   * zichtbare rijen), zodat een half getypte formule niet verloren gaat.
   */
  pinnedTop?: number;
}

export const MeasurementLinesBlock: React.FC<Props> = ({ item, left, width, pinnedTop }) => {
  const { t } = useTranslation();
  const setMeasurementLines = useAppStore((s) => s.setMeasurementLines);
  const pushHistory = useAppStore((s) => s.pushHistory);
  const toggleMeasurementLines = useAppStore((s) => s.toggleMeasurementLines);
  const updateItem = useAppStore((s) => s.updateItem);
  const lines = item.measurementLines ?? [];
  // Decimalen van de afmetingenstaat van deze begroting (#139).
  const decimals = useAppStore((s) => measurementDecimalsOf(s.schedule));
  const { fmt, fmtCount } = useMemo(() => numberFormats(decimals), [decimals]);
  // Met verwijzingen (#45) hangt de weergave af van andere posten (nummer, hoeveelheid).
  const hasRefs = postHasReferences(item);
  const allItems = useAppStore((s) => (hasRefs ? s.items : NO_ITEMS));
  // Na een vastlegging (blur) en vóór de volgende render is `lines` verouderd;
  // wijzigingen lezen daarom de actuele regels uit de store.
  const current = (): MeasurementLine[] =>
    useAppStore.getState().items.find((i) => i.id === item.id)?.measurementLines ?? [];

  // Melding na plakken (niet te lezen, eenheid weggelaten, ...): geen popup
  // die het werk onderbreekt. Hij hoort bij de regels die het plakken
  // opleverde; veranderen die op welke manier ook (een volgende wijziging,
  // Ctrl+Z, ongedaan maken in het lint), dan verdwijnt hij. Of met ×.
  // Een melding over de eenheid (#132) vervalt ook als de eenheid daarna weer verandert.
  const [pasteNotice, setPasteNotice] = useState<{ text: string; lines: readonly MeasurementLine[]; unit?: string } | null>(null);
  const notice = pasteNotice && pasteNotice.lines === item.measurementLines
    && (pasteNotice.unit === undefined || pasteNotice.unit === item.unit) ? pasteNotice.text : null;

  const commit = useCallback((next: MeasurementLine[], label: string = t('grid:undo.measurementLines')) => {
    pushHistory(useAppStore.getState().items, label);
    setMeasurementLines(item.id, next);
    setPasteNotice(null);
  }, [item.id, pushHistory, setMeasurementLines, t]);

  // Verdwijnt het tabelletje toch (hoofdstuk ingeklapt, andere weergave), dan houdt het grid het niet meer vast.
  useEffect(() => () => releaseEditingMeasurementPost(item.id), [item.id]);

  const focusCell = (lineId: string, field: string) => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-ml="${item.id}:${lineId}:${field}"]`);
      el?.focus();
      el?.select();
    });
  };

  const updateLine = (index: number, patch: Partial<MeasurementLine>) => {
    const next = current().map((l, i) => (i === index ? { ...l, ...patch } : l));
    commit(next);
  };

  const addLine = (focusField: string = 'description') => {
    // Een regelformule geldt door, zoals in BC3: de nieuwe regel neemt die van de laatste regel over.
    const last = current()[current().length - 1];
    // Bij een vorm (#132) begint het aantal op 1: in een formule telt een leeg vak als 0.
    const inherited = last?.expression && !last.subtotal ? last.expression : undefined;
    const line = newMeasurementLine(inherited
      ? { expression: inherited, ...(shapeForExpression(inherited) ? { count: 1 } : {}) }
      : {});
    commit([...current(), line]);
    focusCell(line.id, focusField);
  };

  /**
   * Regelformule zetten of weghalen (#45), op deze regel en de regels eronder
   * met dezelfde formule (tussentotalen tellen niet mee): een formule geldt
   * tot de volgende, zoals in BC3. `description` vervangt ook de omschrijving
   * van deze regel (de formule werd in dat vak getypt).
   */
  const setExpression = (index: number, expression: string | undefined, description?: string) => {
    const lines = current();
    const old = lines[index]?.expression;
    const next = [...lines];
    for (let i = index; i < lines.length; i++) {
      const l = lines[i];
      if (l.subtotal) continue;
      if (i > index && (old === undefined || l.expression !== old)) break;
      const { expression: _old, ...rest } = l;
      next[i] = {
        ...rest,
        ...(expression ? { expression } : {}),
        ...(i === index && description !== undefined ? { description } : {}),
      };
    }
    commit(next);
  };

  /**
   * Vorm kiezen (#132): net als een regelformule op deze regel en de regels
   * eronder met dezelfde formule. `undefined` maakt er gewone regels van.
   * Een vorm geeft m² of m³; past de eenheid van de post niet, dan gaat die
   * mee (één undo-stap). Heeft de post al andere meetregels of een prijs, dan
   * eerst vragen: de prijs en de normen horen bij de oude eenheid.
   */
  const setShape = (index: number, shape: MeasurementShape | undefined) => {
    const lines = current();
    const old = lines[index]?.expression;
    const next = [...lines];
    const touched = new Set<number>();
    for (let i = index; i < lines.length; i++) {
      const l = lines[i];
      if (l.subtotal) continue;
      if (i > index && (old === undefined || l.expression !== old)) break;
      next[i] = applyShape(l, shape);
      touched.add(i);
    }
    const live = useAppStore.getState().items.find((i) => i.id === item.id);
    const from = live?.unit || '–';
    const to = shape && shape.unit !== live?.unit ? shape.unit : undefined;
    if (to) {
      const otherLines = lines.some((l, i) => !touched.has(i) && !l.subtotal && lineValue(l, decimals) !== 0);
      const priced = (live?.unitPrice ?? 0) !== 0;
      const shapeName = t(`grid:measurement.shapes.${shape!.key}`);
      if ((otherLines || priced) && !window.confirm(t('grid:measurement.shapeUnitConfirm', { from, to, shape: shapeName }))) return;
    }
    commit(next);
    if (to) {
      updateItem(item.id, 'unit', to);
      setPasteNotice({ text: t('grid:measurement.shapeUnitChanged', { from, to }), lines: current(), unit: to });
    }
  };

  const removeLine = (index: number) => {
    const next = current().filter((_, i) => i !== index);
    // Laatste regel weg: de post houdt de hoeveelheid die er stond.
    commit(next);
  };

  /** Enter: naar hetzelfde vak op de volgende regel; op de laatste regel komt er een bij. */
  const nextLine = (index: number, field: string) => {
    const following = current().slice(index + 1).find((l) => !l.subtotal);
    if (following) focusCell(following.id, field);
    else addLine(field);
  };

  /**
   * Een blok cellen uit Excel geplakt in een vak: regels vanaf deze regel en
   * kolommen vanaf dit vak, in één undo-stap. Een gekoppelde hoeveelheid
   * vraagt eerst, zoals bij het maken van meetregels. Getallen die niet te
   * lezen zijn blijven leeg; een melding onder het tabelletje noemt de
   * regels, en ook weggelaten eenheden, kolommen en een gok op het
   * decimaalteken.
   */
  const pasteBlock = (lineId: string, field: 'description' | MeasurementField, text: string) => {
    const lines = current();
    const index = lines.findIndex((l) => l.id === lineId);
    if (index < 0) return;
    const live = useAppStore.getState().items.find((i) => i.id === item.id);
    if ((live?.excelLink || live?.quantityLink) && !window.confirm(t('grid:measurement.dropLinkConfirm'))) {
      focusCell(lineId, field); // geannuleerd: terug naar het vak
      return;
    }
    const result = pasteIntoMeasurementLines(lines, index, field, parseClipboardBlock(text), decimalSeparator());
    commit(result.lines, t('grid:measurement.pasteUndo'));
    // Naar de eerste regel die het plakken vulde (begon het op een tussentotaal, dan is dat de regel erna).
    focusCell(result.firstLineId ?? lineId, field);
    const parts: string[] = [];
    if (result.invalidLines.length > 0) parts.push(t('grid:measurement.pasteInvalid', { lines: result.invalidLines.join(', ') }));
    if (result.unitLines.length > 0) parts.push(t('grid:measurement.pasteUnits', { lines: result.unitLines.join(', ') }));
    if (result.droppedColumns) parts.push(t('grid:measurement.pasteExtraColumns', { height: t('grid:measurement.height') }));
    if (result.decimalGuess) {
      parts.push(t('grid:measurement.pasteDecimalGuess', { text: result.decimalGuess.text, value: fmt(result.decimalGuess.value) }));
    }
    setPasteNotice(parts.length > 0 ? { text: parts.join(' · '), lines: current() } : null);
  };

  /**
   * Toetsen blijven in het tabelletje: de grid mag ze niet zien, ook niet met
   * Ctrl erbij (Ctrl+C kopieerde anders de rij, Ctrl+Delete wiste de
   * hoeveelheid). Alleen app-sneltoetsen (opslaan, openen, nieuw, afdrukken,
   * zoom) gaan door. Ctrl+Z / Ctrl+Y (en Ctrl+Shift+Z) leggen eerst het vak
   * vast en draaien dan terug, zodat ongedaan maken ook hier werkt.
   */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (ctrl && (key === 'z' || key === 'y')) {
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).blur?.();
      const st = useAppStore.getState();
      const restored = key === 'y' || e.shiftKey ? st.redo() : st.undo();
      if (restored) st.setItems(restored);
      return;
    }
    if (ctrl && APP_SHORTCUTS.has(key)) return;
    e.stopPropagation();
  };

  /**
   * Waarschuwing als de regel waarschijnlijk niet bij de eenheid van de post
   * past (#132): een vorm met m³ in een post in m², of een gewone regel met
   * te veel maten. Alleen een oranje icoon; er verandert niets vanzelf.
   */
  const unitWarning = (line: MeasurementLine): string | undefined => {
    const shape = shapeOfLine(line);
    if (shape) {
      return shapeFitsUnit(shape, item.unit) ? undefined : t('grid:measurement.shapeWrongUnit', { unit: shape.unit, postUnit: item.unit || '–' });
    }
    const excess = standardLineExcessUnit(line, item.unit);
    if (!excess) return undefined;
    const count = standardLineMeasureCount(line);
    return t('grid:measurement.standardWrongUnit', { count, unit: excess, postUnit: item.unit || '–' });
  };

  // --- Verwijzingen (#45): `=[R1.L]*2` naar een vak van deze post, `=[21.01.003]` naar een andere post.
  const codes = referenceCodes(t);
  const refContext = (lines: MeasurementLine[] = current()): ReferenceContext => ({
    post: { id: item.id, measurementLines: lines },
    items: useAppStore.getState().items,
    codes,
    decimal: decimalSeparator(),
  });
  const displayContext: ReferenceContext = { post: item, items: allItems, codes, decimal: decimalSeparator() };
  // Alleen opnieuw als de post of de begroting verandert, niet bij elke render (scrollen).
  const problems = useMemo(() => (hasRefs ? referenceProblems(item, allItems) : undefined), [hasRefs, item, allItems]);

  /** Een formule die niet te lezen is: het vak blijft zoals het was, de melding zegt waarom. */
  const refuseInput = (message: string = t('grid:measurement.refInvalid')) => setPasteNotice({ text: message, lines: current() });

  /**
   * Een formule met verwijzing vastleggen. 'none' als er geen verwijzing in
   * staat (dan is het een gewone formule). Klopt hij niet ('refused'), dan
   * blijft het vak zoals het was en zegt een melding onder het tabelletje waarom.
   */
  const commitReference = (index: number, field: MeasurementField, text: string): CommitResult => {
    const lines = current();
    const line = lines[index];
    if (!line) return 'ok';
    const parsed = displayToFormula(text, refContext(lines), { lineId: line.id, field }, line.formulas?.[field]);
    if (!parsed) return 'none';
    if ('error' in parsed) {
      if (parsed.error === 'unknown') refuseInput(t('grid:measurement.refUnknown', { ref: parsed.ref ?? '' }));
      else if (parsed.error === 'self') refuseInput(t('grid:measurement.refSelf'));
      else refuseInput();
      return 'refused';
    }
    if (parsed.formula === line.formulas?.[field]) return 'ok';
    const next = lines.map((l, i) => (i === index ? { ...l, formulas: { ...(l.formulas ?? {}), [field]: parsed.formula } } : l));
    if (wouldCreateCycle(useAppStore.getState().items, item.id, next, line.id, field)) {
      refuseInput(t('grid:measurement.refCycle'));
      return 'refused';
    }
    // De waarde rekent setMeasurementLines uit.
    commit(next);
    return 'ok';
  };

  /** Klik tijdens het typen van een formule: de verwijzing naar wat er aangeklikt is, of niets. */
  const pointTarget = (lineId: string, field: MeasurementField) => (el: HTMLElement): string | undefined => {
    const cell = el.closest<HTMLElement>('[data-ml]');
    if (cell) {
      const parts = (cell.dataset.ml ?? '').split(':');
      const targetField = parts.pop() as MeasurementField;
      const targetLine = parts.pop();
      if (parts.join(':') !== item.id || !targetLine || !MEASUREMENT_FIELDS.includes(targetField)) return undefined;
      if (targetLine === lineId && targetField === field) return undefined;
      const lines = current();
      if (lines.find((l) => l.id === targetLine)?.subtotal) return undefined;
      return lineReferenceLabel(lines, targetLine, targetField, codes);
    }
    // Een andere post: zijn rij in het grid, of het totaal onder zijn meetregels.
    const row = el.closest<HTMLElement>('[data-grid-item-id]');
    const sumOf = el.closest('.measurement-sum') ? el.closest<HTMLElement>('[data-measurement-for]') : null;
    const targetId = row?.dataset.gridItemId ?? sumOf?.dataset.measurementFor;
    if (!targetId || targetId === item.id) return undefined;
    const target = useAppStore.getState().items.find((i) => i.id === targetId);
    if (!target || (target.rowType !== 'begrotingspost' && target.rowType !== 'bewakingspost')) return undefined;
    // Alleen een nummer dat precies één post aanwijst; anders kan de formule hem niet terugvinden.
    const label = postReferenceLabel(target);
    const posts = useAppStore.getState().items.filter((i) => i.rowType === 'begrotingspost' || i.rowType === 'bewakingspost');
    const same = target.nr
      ? posts.filter((p) => p.nr === target.nr)
      : posts.filter((p) => !!target.code && p.code === target.code);
    return same.length === 1 ? label : undefined;
  };

  /**
   * Slepen of shift-klik tijdens een formule (#139): de reeks van het eerst
   * aangeklikte vak tot dit vak, als beide vakken van deze post zijn.
   */
  const pointRange = (lineId: string, field: MeasurementField) => (anchor: HTMLElement, el: HTMLElement): string | undefined => {
    const from = pointTarget(lineId, field)(anchor);
    const to = pointTarget(lineId, field)(el);
    const isCell = (node: HTMLElement) => !!node.closest('[data-ml]');
    if (!from || !to || !isCell(anchor) || !isCell(el)) return undefined;
    return from === to ? from : `${from}:${to}`;
  };

  // Vakken waar de formule die nu getypt wordt naar verwijst: omlijnd, zoals in Excel.
  const [pointed, setPointed] = useState<ReadonlySet<string>>(EMPTY_SET);
  const onDraft = (text: string | null) => {
    const next = text ? referencedCellsInText(text, lines, codes) : EMPTY_SET;
    setPointed((prev) => (sameSet(prev, next) ? prev : next));
  };

  /** Uitleg in woorden bij een vak met verwijzing, en wat er mis is. */
  const referenceHint = (line: MeasurementLine, field: MeasurementField): string | undefined => {
    const formula = line.formulas?.[field];
    if (!hasReferences(formula)) return undefined;
    const parts = formulaParts(formula).map((part) => {
      if (part.kind === 'range') {
        const from = lineReferenceLabel(lines, part.range.from.lineId, part.range.from.field, codes);
        const to = lineReferenceLabel(lines, part.range.to.lineId, part.range.to.field, codes);
        if (!from || !to) return undefined;
        const a = lines.findIndex((l) => l.id === part.range.from.lineId) + 1;
        const b = lines.findIndex((l) => l.id === part.range.to.lineId) + 1;
        return t('grid:measurement.refRangeHint', { range: `${from}:${to}`, first: Math.min(a, b), last: Math.max(a, b) });
      }
      const target = part.target;
      if (target.kind === 'line') {
        const index = lines.findIndex((l) => l.id === target.lineId);
        const label = lineReferenceLabel(lines, target.lineId, target.field, codes);
        if (!label) return undefined;
        const desc = lines[index].description.trim();
        return t('grid:measurement.refLineHint', {
          ref: label,
          line: index + 1,
          field: t(`grid:measurement.${target.field}`),
        }) + (desc ? ` (${desc})` : '');
      }
      const post = allItems.find((i) => i.id === target.itemId);
      if (!post) return undefined;
      return `${postReferenceLabel(post)} ${post.description} = ${fmt(post.quantity ?? 0)} ${post.unit ?? ''}`.trim();
    }).filter((p): p is string => !!p);
    const problem = problems?.get(`${line.id}:${field}`);
    if (problem) parts.push(t(problem === 'missing' ? 'grid:measurement.refMissing' : 'grid:measurement.refLoop'));
    return parts.join('\n');
  };

  /** Uitleg in de kop van de getalkolommen: verwijzen, en reeksen met SUM, MIN en MAX (#139). */
  const refHeaderHint = [
    t('grid:measurement.refHint'),
    t('grid:measurement.refFunctionsHint', { example: `=SUM([${codes.line}1.${codes.length}]:[${codes.line}3.${codes.length}])` }),
  ].join('\n');

  /** Uitleg bij de regelformule, met de kolomnamen in de taal van de app. */
  const expressionHint = t('grid:measurement.expressionHint', {
    units: t('grid:measurement.count'),
    length: t('grid:measurement.length'),
    width: t('grid:measurement.width'),
    height: t('grid:measurement.height'),
  });

  const columnsTemplate = `minmax(${DESCRIPTION_MIN}px, 1fr) repeat(4, ${FIELD_WIDTH}px) ${VALUE_WIDTH}px ${VALUE_WIDTH}px ${ACTION_WIDTH}px`;
  const sum = measurementSum(lines, decimals);
  const collapsed = !!item.measurementLinesCollapsed;
  // Hoeveelheid ≠ som (een bestand van buiten, een oudere versie): niet stil
  // aanpassen, wel laten zien met beide getallen, en één klik neemt de som over.
  const mismatch = !quantityMatchesLines(item, decimals) ? (
    <button
      type="button"
      className="measurement-mismatch"
      title={t('grid:measurement.mismatch', { quantity: fmt(item.quantity ?? 0), sum: fmt(sum) })}
      onClick={() => commit(current())}
    >⚠ {fmt(item.quantity ?? 0)} ≠ {fmt(sum)} · {t('grid:measurement.useSum')}</button>
  ) : null;

  // Eigen chevron: klapt alleen de meetregels in, de middelen blijven staan.
  const toggle = (
    <button
      type="button"
      className="measurement-toggle"
      aria-expanded={!collapsed}
      title={t('grid:measurement.toggle')}
      aria-label={t('grid:measurement.toggle')}
      onClick={() => toggleMeasurementLines(item.id)}
    >{collapsed ? '▸' : '▾'}</button>
  );

  const totalCells = (
    <>
      <span className="measurement-mismatch-cell">{mismatch}</span>
      <span className="num">{t('grid:measurement.sum')}</span>
      <span className="num measurement-value measurement-sum">{fmt(sum)}</span>
      <span />
    </>
  );

  return (
    <div
      className={`measurement-block${collapsed ? ' measurement-collapsed' : ''}`}
      data-help-topic="measurement"
      style={{
        marginLeft: left,
        width,
        height: measurementBlockHeight(item),
        // Buiten beeld maar nog in bewerking (#139): op zijn eigen plek, los van de zichtbare rijen.
        ...(pinnedTop !== undefined ? { position: 'absolute', top: pinnedTop, left: 0 } : {}),
      }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onFocus={() => setEditingMeasurementPost(item.id)}
      onBlur={(e) => {
        const root = e.currentTarget;
        if (e.relatedTarget instanceof Node && root.contains(e.relatedTarget)) return;
        // Twee frames wachten: Enter zet de focus pas in het volgende frame op de regel eronder.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!root.isConnected || !root.contains(document.activeElement)) releaseEditingMeasurementPost(item.id);
        }));
      }}
      data-measurement-for={item.id}
    >
      {collapsed ? (
        <div className="measurement-row measurement-summary" style={{ gridTemplateColumns: columnsTemplate }}>
          <span className="measurement-title">{toggle}{t('grid:measurement.linesCount', { count: lines.length })}</span>
          {totalCells}
        </div>
      ) : (<>
      <div className="measurement-row measurement-head" style={{ gridTemplateColumns: columnsTemplate }}>
        <span className="measurement-title">{toggle}{t('grid:measurement.description')}</span>
        {MEASUREMENT_FIELDS.map((field) => (
          <span key={field} className="num" title={refHeaderHint}>{t(`grid:measurement.${field}`)}</span>
        ))}
        <span className="num">{t('grid:measurement.partial')}</span>
        <span className="num">{t('grid:measurement.subtotal')}</span>
        <span />
      </div>
      {lines.map((line, index) => (
        <div
          key={line.id}
          className={`measurement-row${line.subtotal ? ' measurement-subtotal' : ''}${lineValue(line, decimals) < 0 ? ' measurement-negative' : ''}`}
          style={{ gridTemplateColumns: columnsTemplate }}
        >
          <span className="measurement-desc">
            {/* Vorm (#132) of, bij een eigen formule, de formule als knopje. */}
            {!line.subtotal && (!line.expression || shapeOfLine(line)) && (
              <MeasurementShapeMenu
                dataKey={`${item.id}:${line.id}:shape`}
                shape={shapeOfLine(line)}
                warning={unitWarning(line)}
                showName={previousExpression(lines, index) !== line.expression}
                onPick={(shape) => setShape(index, shape)}
              />
            )}
            {!line.subtotal && line.expression && !shapeOfLine(line) && (
              <ExpressionCell
                dataKey={`${item.id}:${line.id}:expression`}
                expression={line.expression}
                continued={previousExpression(lines, index) === line.expression}
                hint={expressionHint}
                onCommit={(expr) => setExpression(index, expr)}
              />
            )}
            <TextCell
              dataKey={`${item.id}:${line.id}:description`}
              value={line.description}
              placeholder={line.subtotal ? t('grid:measurement.subtotal') : ''}
              title={line.subtotal ? undefined : expressionHint}
              ariaLabel={t('grid:measurement.description')}
              onCommit={(v) => {
                // "=a*b*c/2" in de omschrijving: een regelformule, geen tekst.
                if (!line.subtotal && v.trim().startsWith('=')) {
                  const expr = normalizeLineExpression(v);
                  if (expr) { setExpression(index, expr, ''); return; }
                }
                if (v !== line.description) updateLine(index, { description: v });
              }}
              onEnter={() => nextLine(index, 'description')}
              onPasteBlock={(text) => pasteBlock(line.id, 'description', text)}
            />
          </span>
          {MEASUREMENT_FIELDS.map((field) => {
            if (line.subtotal) return <span key={field} />;
            // Bij een vorm: vakken die niet meetellen zijn vaag, bij ronde vormen is de lengte de diameter.
            const shape = shapeOfLine(line);
            const unused = !!shape && !shape.fields.includes(field);
            const diameter = !!shape?.diameter && field === 'length';
            const stored = line.formulas?.[field];
            const isRef = hasReferences(stored);
            const problem = problems?.get(`${line.id}:${field}`);
            return (
              <NumberCell
                key={field}
                dataKey={`${item.id}:${line.id}:${field}`}
                value={line[field]}
                format={field === 'count' ? fmtCount : fmt}
                formula={stored && isRef ? formulaToDisplay(stored, displayContext) : stored}
                unused={unused}
                placeholder={diameter ? 'ø' : undefined}
                hint={[
                  isRef ? referenceHint(line, field) : undefined,
                  unused
                    ? t('grid:measurement.fieldUnused', { shape: t(`grid:measurement.shapes.${shape!.key}`) })
                    : diameter ? t('grid:measurement.diameter') : undefined,
                ].filter(Boolean).join('\n') || undefined}
                reference={problem ? 'problem' : isRef ? 'ok' : undefined}
                pointed={pointed.has(`${line.id}:${field}`)}
                pointTarget={pointTarget(line.id, field)}
                pointRange={pointRange(line.id, field)}
                onDraft={onDraft}
                onCommitText={(text) => commitReference(index, field, text)}
                onInvalid={() => refuseInput()}
                ariaLabel={diameter ? t('grid:measurement.diameter') : t(`grid:measurement.${field}`)}
                onCommit={(value, formula) => {
                  if (value === line[field] && formula === line.formulas?.[field]) return;
                  const formulas = { ...(line.formulas ?? {}) };
                  if (formula) formulas[field] = formula; else delete formulas[field];
                  updateLine(index, {
                    [field]: value,
                    formulas: Object.keys(formulas).length > 0 ? formulas : undefined,
                  } as Partial<MeasurementLine>);
                }}
                onEnter={() => nextLine(index, field)}
                onPasteBlock={(text) => pasteBlock(line.id, field, text)}
              />
            );
          })}
          {/* Parcial: wat de regel oplevert; Subtotal: alleen op een tussentotaalregel. */}
          <span className="num measurement-value">{line.subtotal ? '' : fmt(lineValue(line, decimals))}</span>
          <span className="num measurement-value">{line.subtotal ? fmt(subtotalValue(lines, index, decimals)) : ''}</span>
          <button
            type="button"
            className="measurement-delete"
            title={t('grid:measurement.deleteLine')}
            aria-label={t('grid:measurement.deleteLine')}
            onClick={() => removeLine(index)}
          >×</button>
        </div>
      ))}
      <div className="measurement-row measurement-foot" style={{ gridTemplateColumns: columnsTemplate }}>
        {/* Een melding na plakken krijgt de breedte tot het totaal, tenzij de
            waarschuwing hoeveelheid ≠ som daar staat. */}
        <span className={`measurement-foot-start${notice && !mismatch ? ' measurement-foot-wide' : ''}`}>
          <button type="button" className="measurement-add" onClick={() => addLine()}>
            {t('grid:measurement.addLine')}
          </button>
          {/* Live-gebied staat er altijd, zodat een schermlezer de melding voorleest zodra hij verschijnt. */}
          <span className="measurement-notice-region" role="status">
            {notice && (
              <span className="measurement-notice" title={notice}>
                <span className="measurement-notice-text">⚠ {notice}</span>
                <button
                  type="button"
                  className="measurement-notice-close"
                  title={t('grid:measurement.noticeDismiss')}
                  aria-label={t('grid:measurement.noticeDismiss')}
                  onClick={() => setPasteNotice(null)}
                >×</button>
              </span>
            )}
          </span>
        </span>
        {notice && !mismatch ? (
          <>
            <span className="num">{t('grid:measurement.sum')}</span>
            <span className="num measurement-value measurement-sum">{fmt(sum)}</span>
            <span />
          </>
        ) : totalCells}
      </div>
      </>)}
    </div>
  );
};

interface CellProps {
  dataKey: string;
  ariaLabel: string;
  onEnter: () => void;
  /** Een geplakt blok cellen (tab of meer regels); één waarde plakt de browser zelf. */
  onPasteBlock: (text: string) => void;
}

/**
 * Plakken in een vak: is het een blok cellen, dan neemt het tabelletje het
 * over. Het vak legt dan niets vast (anders schreef het bij verlaten zijn
 * oude tekst over het geplakte heen) en verliest de focus.
 */
function pasteHandler(cancelled: React.MutableRefObject<boolean>, onPasteBlock: (text: string) => void) {
  return (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!isClipboardBlock(text)) return;
    e.preventDefault();
    cancelled.current = true;
    e.currentTarget.blur();
    onPasteBlock(text);
  };
}

/** Formule van de dichtstbijzijnde gewone regel erboven (tussentotalen overgeslagen). */
function previousExpression(lines: readonly MeasurementLine[], index: number): string | undefined {
  for (let i = index - 1; i >= 0; i--) if (!lines[i].subtotal) return lines[i].expression;
  return undefined;
}

/**
 * Regelformule als knopje vóór de omschrijving (#45). Op de regel waar hij
 * begint staat de formule zelf, op de regels eronder met dezelfde formule
 * alleen ƒ. Klikken maakt er een invoervak van: Enter of verlaten legt
 * vast, leeg haalt de formule weg, Esc zet terug. Een ongeldige formule
 * kleurt het vak rood en wordt niet vastgelegd.
 */
const ExpressionCell: React.FC<{
  dataKey: string;
  expression: string;
  continued: boolean;
  hint: string;
  onCommit: (expression: string | undefined) => void;
}> = ({ dataKey, expression, continued, hint, onCommit }) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const label = t('grid:measurement.expression');
  if (draft === null) {
    return (
      <button
        type="button"
        className={`measurement-expr${continued ? ' measurement-expr-cont' : ''}`}
        data-ml={dataKey}
        title={t(continued ? 'grid:measurement.expressionContinued' : 'grid:measurement.expressionEdit', { expression })}
        aria-label={`${label}: ${expression}`}
        onClick={() => { cancelled.current = false; setDraft(expression); }}
      >ƒ{continued ? '' : ` ${expression}`}</button>
    );
  }
  const text = draft.trim();
  const invalid = text !== '' && !isValidLineExpression(text);
  const finish = () => {
    if (!cancelled.current && !invalid) {
      if (text === '') onCommit(undefined);
      else {
        const normalized = normalizeLineExpression(text);
        if (normalized && normalized !== expression) onCommit(normalized);
      }
    }
    setDraft(null);
  };
  return (
    <input
      className="measurement-input measurement-expr-input"
      data-ml={dataKey}
      aria-label={label}
      aria-invalid={invalid}
      title={hint}
      autoFocus
      value={draft}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (!invalid) e.currentTarget.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); cancelled.current = true; e.currentTarget.blur(); }
      }}
    />
  );
};

/** Tekstvak dat pas bij verlaten of Enter vastlegt; Esc zet terug. */
const TextCell: React.FC<CellProps & { value: string; placeholder?: string; title?: string; onCommit: (v: string) => void }> = ({ dataKey, ariaLabel, value, placeholder, title, onCommit, onEnter, onPasteBlock }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  return (
    <input
      className="measurement-input"
      data-ml={dataKey}
      aria-label={ariaLabel}
      placeholder={placeholder}
      title={title}
      value={draft ?? value}
      onFocus={() => { cancelled.current = false; setDraft(value); }}
      onChange={(e) => setDraft(e.target.value)}
      onPaste={pasteHandler(cancelled, onPasteBlock)}
      onBlur={() => { if (draft !== null && !cancelled.current) onCommit(draft); setDraft(null); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); onEnter(); }
        else if (e.key === 'Escape') { cancelled.current = true; leaveToGrid(e.currentTarget); }
      }}
    />
  );
};

/**
 * Getalvak: toont het getal; tijdens bewerken de formule als die er is.
 * Een invoer met `=` wordt als formule bewaard (#45 bouwt daarop verder),
 * ongeldige invoer laat de oude waarde staan.
 */
const NumberCell: React.FC<CellProps & {
  value: number | null;
  format: (v: number | null | undefined) => string;
  formula?: string;
  /** Telt niet mee voor de vorm van de regel (#132). */
  unused?: boolean;
  placeholder?: string;
  hint?: string;
  /** Het vak heeft een verwijzing (#45): 'ok', of 'problem' als de bron weg is of er een kring is. */
  reference?: 'ok' | 'problem';
  /** De formule die nu getypt wordt verwijst naar dit vak. */
  pointed?: boolean;
  /** Klik tijdens een formule: de verwijzing die erbij hoort, of `undefined` voor een gewone klik. */
  pointTarget?: (el: HTMLElement) => string | undefined;
  /** Slepen of shift-klik tijdens een formule (#139): de reeks van `anchor` tot `el`, of `undefined`. */
  pointRange?: (anchor: HTMLElement, el: HTMLElement) => string | undefined;
  /** De tekst tijdens bewerken (`null` = klaar), voor het omlijnen van de vakken waarnaar verwezen wordt. */
  onDraft?: (text: string | null) => void;
  /** Getypte formule met verwijzing; 'none' = er staat geen verwijzing in. */
  onCommitText?: (text: string) => CommitResult;
  /** Een formule (met `=`) die niet te lezen is: de melding onder het tabelletje. */
  onInvalid?: () => void;
  onCommit: (value: number | null, formula: string | undefined) => void;
}> = ({ dataKey, ariaLabel, value, format, formula, unused, placeholder, hint, reference, pointed, pointTarget, pointRange, onDraft, onCommitText, onInvalid, onCommit, onEnter, onPasteBlock }) => {
  const [draft, setDraftState] = useState<string | null>(null);
  const cancelled = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Via een ref, zodat de vensterluisteraars altijd de actuele versie aanroepen.
  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;
  const setDraft = (text: string | null) => { setDraftState(text); onDraftRef.current?.(text); };
  const editText = formula ?? formatNumberForEdit(value);
  /** Na Enter op een geweigerde formule: terug in het vak met deze tekst. */
  const keepText = useRef<string | null>(null);
  const viaEnter = useRef(false);
  /** Of de laatste keer vastleggen geweigerd werd (verwijzing of formule klopt niet). */
  const refused = useRef(false);
  const finish = () => {
    const enter = viaEnter.current;
    viaEnter.current = false;
    refused.current = false;
    if (draft === null || cancelled.current) { setDraft(null); return; }
    // Alleen nog sluithaakjes te gaan: die vult de app aan, zoals Excel (#139).
    const text = closeOpenBrackets(draft.trim());
    setDraft(null);
    if (text === editText.trim()) return;
    if (text === '') { onCommit(null, undefined); return; }
    const result = text.startsWith('=') ? onCommitText?.(text) ?? 'none' : 'none';
    if (result === 'refused') refused.current = true;
    else if (result === 'none') {
      const parsed = parseNumericInput(text);
      if (parsed !== null && Number.isFinite(parsed)) onCommit(parsed, text.startsWith('=') ? text : undefined);
      else if (text.startsWith('=')) { onInvalid?.(); refused.current = true; }
    }
    // Enter op een geweigerde formule: in het vak blijven, met de getypte tekst, zodat hij te verbeteren is.
    if (refused.current && enter) {
      keepText.current = draft;
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  // Verdwijnt het vak tijdens het typen toch (hoofdstuk ingeklapt, andere
  // weergave; bij scrollen blijft het tabelletje staan), dan geldt het als
  // verlaten: een kloppende formule wordt vastgelegd (#139).
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => () => {
    if (draftRef.current !== null && !cancelled.current) finishRef.current();
  }, []);

  // Klikken tijdens een formule zet een verwijzing in de formule, zoals in
  // Excel: alleen direct na `=`, een rekenteken of een haakje. Anders is het
  // een gewone klik en wordt het vak vastgelegd.
  const pointRef = useRef(pointTarget);
  pointRef.current = pointTarget;
  const rangeRef = useRef(pointRange);
  rangeRef.current = pointRange;
  /**
   * De laatst aangeklikte verwijzing (plek in de tekst); typen of verlaten
   * maakt hem leeg. `anchor` is het vak dat als eerste werd aangeklikt: het
   * begin van een reeks bij slepen of shift-klik.
   */
  const lastInsert = useRef<{ start: number; end: number; label: string; before: string; anchor?: HTMLElement } | null>(null);
  const editing = draft !== null;
  useEffect(() => { if (!editing) lastInsert.current = null; }, [editing]);
  useEffect(() => {
    if (!editing) return;
    /**
     * De verwijzing die net met een klik is ingevoegd, als de cursor er nog
     * direct achter staat: een volgende klik vervangt hem dan, zoals in Excel
     * (lengte aangeklikt, toch de breedte bedoeld).
     */
    const replaceable = (input: HTMLInputElement): { start: number; end: number } | undefined => {
      const last = lastInsert.current;
      const caret = input.selectionStart ?? input.value.length;
      return last && caret === last.end && input.selectionEnd === caret && input.value.slice(last.start, last.end) === last.label
        ? { start: last.start, end: last.end }
        : undefined;
    };
    /** De verwijzing voor deze klik, of `undefined` als het een gewone klik is. Shift-klik: de reeks vanaf het vorige vak. */
    const labelFor = (e: MouseEvent): string | undefined => {
      const input = inputRef.current;
      const target = e.target as HTMLElement | null;
      if (!input || e.button !== 0 || !target || input.contains(target)) return undefined;
      const text = input.value;
      const start = input.selectionStart ?? text.length;
      if (!text.trim().startsWith('=')) return undefined;
      const replace = replaceable(input);
      if (!replace && !/[=+\-*/(^×;:,]\s*$/.test(text.slice(0, start))) return undefined;
      const anchor = lastInsert.current?.anchor;
      if (e.shiftKey && replace && anchor) {
        const range = rangeRef.current?.(anchor, target);
        if (range) return range;
      }
      return pointRef.current?.(target);
    };
    /** Zet `label` op de plek van de vorige verwijzing (of bij de cursor) en onthoud hem. */
    const insert = (input: HTMLInputElement, label: string, keep?: { before: string; anchor?: HTMLElement }, at?: { start: number; end: number }) => {
      const text = input.value;
      const start = at?.start ?? input.selectionStart ?? text.length;
      const end = at?.end ?? input.selectionEnd ?? start;
      // Een reeks buiten een functie komt in SUM(...): = typen en slepen telt op (#139).
      label = wrapRangeForInsert(text.slice(0, start), label);
      const next = text.slice(0, start) + label + text.slice(end);
      setDraft(next);
      const caret = start + label.length;
      lastInsert.current = { start, end: caret, label, before: keep?.before ?? text, anchor: keep?.anchor };
      // Cursor nu al achter de verwijzing (de waarde volgt bij de render), en na de render nog eens.
      input.value = next;
      input.setSelectionRange(caret, caret);
      requestAnimationFrame(() => { if (document.activeElement === input) input.setSelectionRange(caret, caret); });
    };
    /** Slepen na een klik op een vak: de reeks groeit mee met het vak onder de muis. */
    let drag: { anchor: HTMLElement; over: HTMLElement; before: string } | null = null;
    // Het grid mag deze klik niet zien: geen rij slepen, geen cel actief
    // maken of bewerken (dan verloor het vak de focus en was de formule half).
    // Ook een dubbelklik: anders ging het grid de aangeklikte cel bewerken.
    let swallowClick = false;
    let swallowDoubleUntil = 0;
    const onPointerDown = (e: PointerEvent) => { if (labelFor(e)) e.stopPropagation(); };
    const onDown = (e: MouseEvent) => {
      swallowClick = false;
      const label = labelFor(e);
      const input = inputRef.current;
      if (!label || !input) return;
      e.preventDefault();
      e.stopPropagation();
      swallowClick = true;
      swallowDoubleUntil = performance.now() + 800;
      const target = e.target as HTMLElement;
      const cell = target.closest<HTMLElement>('[data-ml]') ?? undefined;
      const previous = lastInsert.current;
      // Shift-klik houdt het begin van de reeks; een gewone klik begint opnieuw.
      const anchor = e.shiftKey && previous?.anchor && label.includes(':') ? previous.anchor : cell;
      insert(input, label, { before: input.value, anchor }, replaceable(input));
      drag = cell && !e.shiftKey ? { anchor: cell, over: cell, before: lastInsert.current!.before } : null;
    };
    const onMove = (e: MouseEvent) => {
      const input = inputRef.current;
      const last = lastInsert.current;
      if (!drag || !input || !last) return;
      if ((e.buttons & 1) === 0) { drag = null; return; }
      e.preventDefault();
      e.stopPropagation();
      const cell = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-ml]');
      if (!cell || cell === drag.over) return;
      const label = rangeRef.current?.(drag.anchor, cell);
      if (!label) return;
      drag.over = cell;
      insert(input, label, { before: drag.before, anchor: drag.anchor }, { start: last.start, end: last.end });
    };
    const onDouble = (e: MouseEvent) => {
      if (performance.now() > swallowDoubleUntil) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onClick = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onUp = () => { drag = null; setTimeout(() => { swallowClick = false; }, 0); };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('dblclick', onDouble, true);
    window.addEventListener('mousemove', onMove, true);
    return () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('dblclick', onDouble, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('mouseup', onUp, true);
    };
    // setDraft is stabiel genoeg: hij zet alleen state en meldt de tekst.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  return (
    <input
      ref={inputRef}
      className={`measurement-input num${unused ? ' measurement-unused' : ''}${reference === 'ok' ? ' measurement-ref' : ''}${reference === 'problem' ? ' measurement-ref-problem' : ''}${pointed ? ' measurement-pointed' : ''}`}
      data-ml={dataKey}
      aria-label={ariaLabel}
      aria-invalid={reference === 'problem' || undefined}
      aria-description={reference === 'problem' ? hint : undefined}
      // Een formule heeft = en letters nodig; het cijfertoetsenbord heeft die niet.
      inputMode={draft?.trimStart().startsWith('=') ? 'text' : 'decimal'}
      dir="ltr"
      placeholder={placeholder}
      title={[formula, hint].filter(Boolean).join('\n') || undefined}
      value={draft ?? (value == null ? '' : format(value))}
      onFocus={() => {
        cancelled.current = false;
        setDraft(keepText.current ?? editText);
        keepText.current = null;
      }}
      onChange={(e) => { lastInsert.current = null; setDraft(e.target.value); }}
      onPaste={pasteHandler(cancelled, onPasteBlock)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          viaEnter.current = true;
          e.currentTarget.blur();
          // Geweigerd: niet naar de volgende regel (dan verdween ook de melding).
          if (!refused.current) onEnter();
        } else if (e.key === 'Escape') { cancelled.current = true; leaveToGrid(e.currentTarget); }
        else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && draft?.trimStart().startsWith('=')) {
          // Ctrl+Z in een formule: alleen de laatst aangeklikte verwijzing terug, of de gewone
          // tekst-undo van het vak; nooit een eerdere wijziging in de begroting.
          e.stopPropagation();
          const last = lastInsert.current;
          if (last) {
            e.preventDefault();
            lastInsert.current = null;
            setDraft(last.before);
            const el = e.currentTarget;
            el.value = last.before;
            el.setSelectionRange(last.start, last.start);
          }
        }
      }}
    />
  );
};

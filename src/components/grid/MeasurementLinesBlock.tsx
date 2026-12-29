import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { redoHere, undoHere } from '@/commands/buttons';
import { QuantityPicker } from '@/components/common/QuantityPicker';
import { canLinkLine, defaultLinkField, linkBadge, linkLine, linkSource, unlinkLine } from '@/services/measurement/measurementLineLinks';
import { copyMeasurementLines, isMeasurementClipText, measurementClip } from '@/services/measurement/measurementClipboard';
import { pasteMeasurementClip } from '@/services/measurement/measurementPaste';
import { resolveQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { createPdfQuantityResolver } from '@/services/pdf/pdfWorkspace';
import { openLinkSource } from '@/services/quantity/quantitySourceActions';
import { useAppStore } from '@/state/appStore';
import { parseNumericInput } from '@/utils/numericInput';
import { decimalSeparator, formatDecimals, formatNumberForEdit } from '@/utils/formatting';
import {
  MAX_MEASUREMENT_COLUMNS,
  DEFAULT_SURCHARGE,
  MEASUREMENT_FIELDS,
  addMeasurementColumn,
  cellValue,
  cleanColumnName,
  columnInUse,
  columnNameProblem,
  isClipboardBlock,
  isMeasurementColumnKey,
  isSurchargeLine,
  lineValue,
  measurementCells,
  removeMeasurementColumn,
  setSurcharge,
  withCellValue,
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
  LINE_RESULT,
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
  type ReferenceField,
} from '@/services/measurement/measurementRefs';
import { confirmThen } from '@/utils/confirmDialog';
import type { TFunction } from 'i18next';
import type { CostItem, MeasurementCell, MeasurementColumn, MeasurementColumnKey, MeasurementField, MeasurementLine, SubSheet } from '@/types/costModel';

/**
 * Meetregels onder een post (#96): een ingesprongen tabelletje met
 * omschrijving, aantal, lengte, breedte, hoogte en subtotaal, zoals de
 * opbouw in Presto. Het tabelletje staat los van de gridnavigatie: het heeft
 * eigen invoervakken, en toetsen en plakken gaan niet door naar het grid.
 * Een blok cellen uit Excel plakken maakt er regels van.
 */

/** Hoeveel tekens het invoervak voor de naam van een eigen kolom toelaat (de naam zelf wordt ingekort). */
const MAX_COLUMN_NAME_INPUT = 40;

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
/** Smalle kolom na de getalvakken voor de + van een eigen kolom (#139). */
const ADD_WIDTH = 18;
/** Kolomafstand, binnenrand links/rechts en de accentlijn (zie grid.css). */
const GAP = 4, PAD_LEFT = 8, PAD_RIGHT = 4, BORDER = 2;

/** Smalste breedte waarbij alle kolommen nog passen, met `columnCount` eigen kolommen (#139). */
export function measurementMinWidth(columnCount: number = 0): number {
  const fields = 4 + columnCount;
  return DESCRIPTION_MIN + fields * FIELD_WIDTH + ADD_WIDTH + 2 * VALUE_WIDTH + ACTION_WIDTH + (fields + 4) * GAP + PAD_LEFT + PAD_RIGHT + BORDER;
}
/** Smalste breedte zonder eigen kolommen. */
export const MEASUREMENT_MIN_WIDTH = measurementMinWidth(0);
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
const NO_SHEETS: SubSheet[] = [];
const NO_QUANTITIES: never[] = [];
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

  // --- Eigen kolommen (#139): na Hoogte, per post; een ingevuld vak telt mee in de vermenigvuldiging.
  const columns = item.measurementColumns ?? [];
  const cells = measurementCells(item);
  /** De eigen kolommen zoals ze nu in de store staan (na een vastlegging is `item` nog oud). */
  const liveColumns = (): MeasurementColumn[] =>
    useAppStore.getState().items.find((i) => i.id === item.id)?.measurementColumns ?? [];
  /** Naam van een vak in de taal van de app, of de naam van de eigen kolom. */
  const cellLabel = (cell: ReferenceField): string =>
    cell === LINE_RESULT ? t('grid:measurement.partial')
      : isMeasurementColumnKey(cell) ? columns.find((c) => c.key === cell)?.name ?? cell : t(`grid:measurement.${cell}`);
  /** Regels en eigen kolommen samen vastleggen: één stap in ongedaan maken. */
  const commitColumns = (next: MeasurementLine[], nextColumns: MeasurementColumn[]) => {
    pushHistory(useAppStore.getState().items, t('grid:measurement.columnUndo'));
    setMeasurementLines(item.id, next, nextColumns);
    setPasteNotice(null);
  };
  /** De eigen kolom die net is toegevoegd: zijn naam staat meteen open om te typen. */
  const [renaming, setRenaming] = useState<MeasurementColumnKey | null>(null);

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
    let question: string | false = false;
    if (to) {
      const otherLines = lines.some((l, i) => !touched.has(i) && !l.subtotal && lineValue(l, decimals) !== 0);
      const priced = (live?.unitPrice ?? 0) !== 0;
      const shapeName = t(`grid:measurement.shapes.${shape!.key}`);
      if (otherLines || priced) question = t('grid:measurement.shapeUnitConfirm', { from, to, shape: shapeName });
    }
    confirmThen(question, () => {
      commit(next);
      if (to) {
        updateItem(item.id, 'unit', to);
        setPasteNotice({ text: t('grid:measurement.shapeUnitChanged', { from, to }), lines: current(), unit: to });
      }
    });
  };

  /**
   * Een regel tot toeslagregel maken (#198): standaard 10 % van de regels
   * erboven. De eenheid van de post blijft; een lege omschrijving wordt "Toeslag".
   */
  const makeSurcharge = (index: number) => {
    const line = current()[index];
    if (!line || line.subtotal) return;
    const description = line.description.trim() ? line.description : t('grid:measurement.surchargeName');
    commit(current().map((l, i) => (i === index ? setSurcharge({ ...applyShape(l, undefined), description }, DEFAULT_SURCHARGE) : l)));
    focusCell(line.id, 'count');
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

  // --- Regels kiezen, kopiëren en plakken (#161): Ctrl+klik kiest een regel erbij, Shift+klik een reeks.
  const rootRef = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const anchor = useRef<string | null>(null);
  const chosenSet = new Set(chosen);
  const chooseLine = (e: React.MouseEvent, lineId: string) => {
    if (e.button !== 0) return;
    if (!(e.ctrlKey || e.metaKey || e.shiftKey)) {
      if (chosen.length > 0) setChosen([]);
      anchor.current = lineId;
      return;
    }
    // Kiezen, geen vak bewerken; de toetsen (Ctrl+C) gaan daarna naar het tabelletje.
    e.preventDefault();
    rootRef.current?.focus({ preventScroll: true });
    const ids = current().map((l) => l.id);
    if (e.shiftKey && anchor.current && ids.includes(anchor.current)) {
      const a = ids.indexOf(anchor.current), b = ids.indexOf(lineId);
      setChosen(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
      return;
    }
    setChosen((prev) => (prev.includes(lineId) ? prev.filter((id) => id !== lineId) : [...prev, lineId]));
    anchor.current = lineId;
  };
  /** De regels waar een opdracht op deze regel voor geldt: de gekozen regels als hij erbij hoort, anders alleen hij. */
  const linesFor = (lineId: string): readonly string[] => (chosenSet.has(lineId) ? chosen : [lineId]);
  const copyLines = (ids: readonly string[]): string | null => {
    const live = useAppStore.getState().items.find((i) => i.id === item.id);
    return live ? copyMeasurementLines(live, ids, decimals) : null;
  };
  /** Regels van het klembord van de app na regel `afterId` (zonder: achteraan); de geplakte regels zijn daarna gekozen. */
  const pasteLines = (afterId?: string) => {
    const live = useAppStore.getState().items.find((i) => i.id === item.id);
    if (!measurementClip() || !live) return;
    confirmThen(!!(live.excelLink || live.quantityLink) && t('grid:measurement.dropLinkConfirm'), () => pasteCopiedLines(afterId));
  };
  const pasteCopiedLines = (afterId?: string) => {
    const result = pasteMeasurementClip(item.id, t('grid:measurement.pasteLinesUndo'), afterId);
    if (!result) return;
    setChosen(result.pastedIds);
    const parts: string[] = [];
    if (result.frozen) parts.push(t('grid:measurement.pasteFrozenRefs'));
    if (result.droppedColumns) parts.push(t('grid:measurement.pasteDroppedColumns'));
    setPasteNotice(parts.length > 0 ? { text: parts.join(' · '), lines: current() } : null);
  };

  // --- Bron per regel (#161): een vak van de regel volgt een PDF-meting, een IFC-hoeveelheid of een cel.
  const hasLinks = lines.some((l) => l.link);
  const linkSheets = useAppStore((s) => (hasLinks ? s.subSheets : NO_SHEETS));
  const linkIfc = useAppStore((s) => (hasLinks ? s.ifcQuantities : NO_QUANTITIES));
  const linkSchedule = useAppStore((s) => (hasLinks ? s.schedule : undefined));
  const pdfResolver = useMemo(() => createPdfQuantityResolver(linkSchedule?.pdfWorkspace), [linkSchedule?.pdfWorkspace]);
  const linkOrigin = (line: MeasurementLine) => (line.link && linkSchedule
    ? resolveQuantityOrigin(linkSource(line.link), { schedule: linkSchedule, subSheets: linkSheets, ifcQuantities: linkIfc, pdfResolver })
    : null);
  const [menu, setMenu] = useState<{ x: number; y: number; lineId: string; field?: MeasurementField } | null>(null);
  const [linkTarget, setLinkTarget] = useState<{ lineId: string; field?: MeasurementField } | null>(null);
  const openMenu = (e: React.MouseEvent, line: MeasurementLine) => {
    // Rechtsklik in geselecteerde tekst: het gewone menu van het vak (kopiëren, plakken).
    const target = e.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.selectionStart !== target.selectionEnd) return;
    e.preventDefault();
    e.stopPropagation();
    const cell = target.closest<HTMLElement>('[data-ml]')?.dataset.ml?.split(':').pop();
    if (!chosenSet.has(line.id)) setChosen([line.id]);
    setMenu({ x: e.clientX, y: e.clientY, lineId: line.id, field: MEASUREMENT_FIELDS.find((f) => f === cell) });
  };
  const applyLink = (lineId: string, field: MeasurementField | undefined, link: import('@/types/costModel').QuantityLink, value: number) => {
    const live = current();
    if (!live.some((l) => l.id === lineId && canLinkLine(l))) return;
    commit(live.map((l) => (l.id === lineId ? linkLine(l, link, value, field ?? defaultLinkField(link)) : l)), t('grid:measurement.linkUndo'));
  };
  const removeLink = (lineId: string) => {
    commit(current().map((l) => (l.id === lineId ? unlinkLine(l) : l)), t('grid:measurement.unlinkUndo'));
  };
  const goToSource = (line: MeasurementLine) => {
    if (!line.link) return;
    openLinkSource(linkSource(line.link)).catch((error: unknown) => refuseInput(error instanceof Error ? error.message : String(error)));
  };

  /**
   * Een blok cellen uit Excel geplakt in een vak: regels vanaf deze regel en
   * kolommen vanaf dit vak, in één undo-stap. Een gekoppelde hoeveelheid
   * vraagt eerst, zoals bij het maken van meetregels. Getallen die niet te
   * lezen zijn blijven leeg; een melding onder het tabelletje noemt de
   * regels, en ook weggelaten eenheden, kolommen en een gok op het
   * decimaalteken.
   */
  const pasteBlock = (lineId: string, field: 'description' | MeasurementCell, text: string) => {
    // Net gekopieerde meetregels (#161): uit de app, met formules en koppelingen, onder deze regel.
    if (isMeasurementClipText(text)) { pasteLines(lineId); return; }
    if (!current().some((l) => l.id === lineId)) return;
    const live = useAppStore.getState().items.find((i) => i.id === item.id);
    confirmThen(!!(live?.excelLink || live?.quantityLink) && t('grid:measurement.dropLinkConfirm'),
      () => pasteCells(lineId, field, text),
      () => focusCell(lineId, field)); // geannuleerd: terug naar het vak
  };

  const pasteCells = (lineId: string, field: 'description' | MeasurementCell, text: string) => {
    const lines = current();
    const index = lines.findIndex((l) => l.id === lineId);
    if (index < 0) return;
    const pasteColumns = liveColumns();
    const result = pasteIntoMeasurementLines(lines, index, field, parseClipboardBlock(text), decimalSeparator(), pasteColumns.map((c) => c.key));
    commit(result.lines, t('grid:measurement.pasteUndo'));
    // Naar de eerste regel die het plakken vulde (begon het op een tussentotaal, dan is dat de regel erna).
    focusCell(result.firstLineId ?? lineId, field);
    const parts: string[] = [];
    if (result.invalidLines.length > 0) parts.push(t('grid:measurement.pasteInvalid', { lines: result.invalidLines.join(', ') }));
    if (result.unitLines.length > 0) parts.push(t('grid:measurement.pasteUnits', { lines: result.unitLines.join(', ') }));
    if (result.droppedColumns) {
      const lastName = pasteColumns.length > 0 ? pasteColumns[pasteColumns.length - 1].name : t('grid:measurement.height');
      parts.push(t('grid:measurement.pasteExtraColumns', { height: lastName }));
    }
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
    // Gekozen regels (#161): Ctrl+C kopieert ze, tenzij er tekst in een vak geselecteerd is.
    const target = e.target;
    const textSelected = target instanceof HTMLInputElement && target.selectionStart !== target.selectionEnd;
    // Menu en koppelvenster staan in een portal: hun toetsen komen hier ook langs, maar horen er niet bij.
    const inBlock = target instanceof Node && !!rootRef.current?.contains(target);
    if (ctrl && !e.altKey && !e.shiftKey && key === 'c' && chosen.length > 0 && !textSelected && inBlock) {
      e.preventDefault();
      e.stopPropagation();
      const text = copyLines(chosen);
      if (text) void navigator.clipboard?.writeText(text).catch(() => undefined);
      return;
    }
    // Ctrl+V op het tabelletje zelf (niet in een vak): onder de laatst gekozen regel.
    if (ctrl && !e.altKey && !e.shiftKey && key === 'v' && target === e.currentTarget && measurementClip()) {
      e.preventDefault();
      e.stopPropagation();
      pasteLines(chosen[chosen.length - 1]);
      return;
    }
    if (key === 'escape' && target === e.currentTarget && chosen.length > 0) {
      e.stopPropagation();
      setChosen([]);
      return;
    }
    if (ctrl && (key === 'z' || key === 'y')) {
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).blur?.();
      if (key === 'y' || e.shiftKey) redoHere(); else undoHere();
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
    post: { id: item.id, measurementLines: lines, measurementColumns: liveColumns() },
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
  const commitReference = (index: number, field: MeasurementCell, text: string): CommitResult => {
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
  const pointTarget = (lineId: string, field: MeasurementCell) => (el: HTMLElement): string | undefined => {
    const cell = el.closest<HTMLElement>('[data-ml]');
    if (cell) {
      const parts = (cell.dataset.ml ?? '').split(':');
      const targetField = parts.pop() as ReferenceField;
      const targetLine = parts.pop();
      const live = liveColumns();
      if (parts.join(':') !== item.id || !targetLine) return undefined;
      // De uitkomst van een regel (#198), behalve die van de eigen regel: die hangt van dit vak af.
      if (targetField === LINE_RESULT ? targetLine === lineId
        : !measurementCells({ measurementColumns: live }).includes(targetField)) return undefined;
      if (targetLine === lineId && targetField === field) return undefined;
      const lines = current();
      if (lines.find((l) => l.id === targetLine)?.subtotal) return undefined;
      return lineReferenceLabel(lines, targetLine, targetField, codes, live);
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
  const pointRange = (lineId: string, field: MeasurementCell) => (anchor: HTMLElement, el: HTMLElement): string | undefined => {
    const from = pointTarget(lineId, field)(anchor);
    const to = pointTarget(lineId, field)(el);
    const isCell = (node: HTMLElement) => !!node.closest('[data-ml]');
    if (!from || !to || !isCell(anchor) || !isCell(el)) return undefined;
    // Van een uitkomst naar een vak (of andersom) is geen reeks (#198): dan alleen dit vak.
    const isResult = (node: HTMLElement) => !!node.closest('[data-ml]')?.getAttribute('data-ml')?.endsWith(`:${LINE_RESULT}`);
    if (isResult(anchor) !== isResult(el)) return to;
    return from === to ? from : `${from}:${to}`;
  };

  // Vakken waar de formule die nu getypt wordt naar verwijst: omlijnd, zoals in Excel.
  const [pointed, setPointed] = useState<ReadonlySet<string>>(EMPTY_SET);
  const onDraft = (text: string | null) => {
    const next = text ? referencedCellsInText(text, lines, codes, columns) : EMPTY_SET;
    setPointed((prev) => (sameSet(prev, next) ? prev : next));
  };

  /** Uitleg in woorden bij een vak met verwijzing, en wat er mis is. */
  const referenceHint = (line: MeasurementLine, field: MeasurementCell): string | undefined => {
    const formula = line.formulas?.[field];
    if (!hasReferences(formula)) return undefined;
    const parts = formulaParts(formula).map((part) => {
      if (part.kind === 'range') {
        const from = lineReferenceLabel(lines, part.range.from.lineId, part.range.from.field, codes, columns);
        const to = lineReferenceLabel(lines, part.range.to.lineId, part.range.to.field, codes, columns);
        if (!from || !to) return undefined;
        const a = lines.findIndex((l) => l.id === part.range.from.lineId) + 1;
        const b = lines.findIndex((l) => l.id === part.range.to.lineId) + 1;
        return t('grid:measurement.refRangeHint', { range: `${from}:${to}`, first: Math.min(a, b), last: Math.max(a, b) });
      }
      const target = part.target;
      if (target.kind === 'line') {
        const index = lines.findIndex((l) => l.id === target.lineId);
        const label = lineReferenceLabel(lines, target.lineId, target.field, codes, columns);
        if (!label) return undefined;
        const desc = lines[index].description.trim();
        return t('grid:measurement.refLineHint', {
          ref: label,
          line: index + 1,
          field: cellLabel(target.field),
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
  }) + (columns.length > 0
    ? `\n${t('grid:measurement.columnLetters', { list: columns.map((c) => `${c.key} = ${c.name}`).join(', ') })}`
    : '');

  /** Reservecodes: een eigen kolom mag niet zo heten als de code van een vaste maat (`[R1.L]`). */
  const reservedNames = MEASUREMENT_FIELDS.map((f) => codes[f]);

  /** Een eigen kolom erbij, met een vrije naam ("Factor", "Factor 2"); de naam staat meteen open om te typen. */
  const addColumn = () => {
    const live = liveColumns();
    const base = t('grid:measurement.newColumnName');
    let name = base;
    for (let n = 2; columnNameProblem(name, live, reservedNames) && n < 20; n++) name = `${base} ${n}`;
    const added = addMeasurementColumn(live, current(), name);
    if (!added) return;
    commitColumns(current(), added.columns);
    setRenaming(added.key);
  };

  /** Een eigen kolom hernoemen; een naam die niet kan geeft een melding en laat de oude staan. */
  const renameColumn = (key: MeasurementColumnKey, name: string) => {
    const live = liveColumns();
    const old = live.find((c) => c.key === key);
    const clean = cleanColumnName(name);
    if (!old || !clean || clean === old.name) return;
    const problem = columnNameProblem(clean, live, reservedNames, key);
    if (problem === 'duplicate') { refuseInput(t('grid:measurement.columnNameDuplicate', { name: clean })); return; }
    if (problem === 'reserved') { refuseInput(t('grid:measurement.columnNameReserved', { name: clean })); return; }
    commitColumns(current(), live.map((c) => (c.key === key ? { ...c, name: clean } : c)));
  };

  /** Een eigen kolom weg, met de getallen erin; staat er iets in, dan eerst vragen. */
  const removeColumn = (key: MeasurementColumnKey) => {
    const live = liveColumns();
    const column = live.find((c) => c.key === key);
    if (!column) return;
    // Ook als een regelformule of verwijzing de kolom gebruikt: dan verandert de uitkomst.
    confirmThen(columnInUse(current(), key) && t('grid:measurement.columnRemoveConfirm', { name: column.name }), () => {
      const removed = removeMeasurementColumn(liveColumns(), current(), key);
      commitColumns(removed.lines, removed.columns);
    });
  };

  const columnsTemplate = `minmax(${DESCRIPTION_MIN}px, 1fr) repeat(${cells.length}, ${FIELD_WIDTH}px) ${ADD_WIDTH}px ${VALUE_WIDTH}px ${VALUE_WIDTH}px ${ACTION_WIDTH}px`;
  /** Getalvakken plus de kolom met de +: zoveel kolommen beslaat de waarschuwing hoeveelheid ≠ som. */
  const fieldSpan = cells.length + 1;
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
      <span className="measurement-mismatch-cell" style={{ gridColumn: `span ${fieldSpan}` }}>{mismatch}</span>
      <span className="num">{t('grid:measurement.sum')}</span>
      <span className="num measurement-value measurement-sum">{fmt(sum)}</span>
      <span />
    </>
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className={`measurement-block${collapsed ? ' measurement-collapsed' : ''}`}
      data-help-topic="measurement"
      data-measurement-post={item.id}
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
        {columns.map((column) => (
          <ColumnHeader
            key={column.key}
            dataKey={`${item.id}:column:${column.key}`}
            column={column}
            editing={renaming === column.key}
            hint={[t('grid:measurement.columnHint', { name: column.name, key: column.key }), refHeaderHint].join('\n')}
            onStartEdit={() => setRenaming(column.key)}
            onCommit={(name) => { setRenaming(null); renameColumn(column.key, name); }}
            onCancel={() => setRenaming(null)}
            onRemove={() => removeColumn(column.key)}
          />
        ))}
        <span className="measurement-add-column-cell">
          <button
            type="button"
            className="measurement-add-column"
            disabled={columns.length >= MAX_MEASUREMENT_COLUMNS}
            title={columns.length >= MAX_MEASUREMENT_COLUMNS
              ? t('grid:measurement.columnMax', { max: MAX_MEASUREMENT_COLUMNS })
              : t('grid:measurement.addColumn')}
            aria-label={t('grid:measurement.addColumn')}
            onClick={addColumn}
          >+</button>
        </span>
        <span className="num">{t('grid:measurement.partial')}</span>
        <span className="num">{t('grid:measurement.subtotal')}</span>
        <span />
      </div>
      {lines.map((line, index) => (
        <div
          key={line.id}
          className={`measurement-row${line.subtotal ? ' measurement-subtotal' : ''}${lineValue(line, decimals) < 0 ? ' measurement-negative' : ''}${chosenSet.has(line.id) ? ' measurement-row-chosen' : ''}`}
          style={{ gridTemplateColumns: columnsTemplate }}
          aria-selected={chosenSet.has(line.id) || undefined}
          onMouseDown={(e) => chooseLine(e, line.id)}
          onContextMenu={(e) => openMenu(e, line)}
        >
          <span className="measurement-desc">
            {line.link && (() => {
              // Bron van de regel (#161): klikken opent hem; is hij weg, dan staat het laatste getal er nog.
              const origin = linkOrigin(line);
              const source = origin ? [origin.sources[0]?.name, origin.label].filter(Boolean).join(' · ') : '';
              const title = origin
                ? t('grid:measurement.linkedHint', { field: cellLabel(line.link.field), source })
                : t('grid:measurement.sourceMissing');
              return (
                <button
                  type="button"
                  className={`measurement-source${origin ? '' : ' measurement-source-missing'}`}
                  title={title}
                  aria-label={title}
                  onClick={() => goToSource(line)}
                >{origin ? '' : '⚠ '}{linkBadge(line.link)}</button>
              );
            })()}
            {/* Vorm (#132) of, bij een eigen formule, de formule als knopje. */}
            {!line.subtotal && (!line.expression || shapeOfLine(line)) && (
              <MeasurementShapeMenu
                dataKey={`${item.id}:${line.id}:shape`}
                shape={shapeOfLine(line)}
                warning={unitWarning(line)}
                onPick={(shape) => setShape(index, shape)}
                surcharge={isSurchargeLine(line)}
                onPickSurcharge={() => makeSurcharge(index)}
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
          {cells.map((field) => {
            if (line.subtotal) return <span key={field} className={isMeasurementColumnKey(field) ? 'measurement-column-cell' : undefined} />;
            // Toeslagregel (#198): het percentage bij Aant., de som erboven bij Lengte, verder niets.
            if (isSurchargeLine(line)) {
              if (field === 'count') {
                return (
                  <label key={field} className="measurement-percent" dir="ltr">
                    <NumberCell
                      percentage
                      dataKey={`${item.id}:${line.id}:${field}`}
                      value={line.surcharge ?? null}
                      format={fmtCount}
                      hint={t('grid:measurement.surcharge')}
                      ariaLabel={t('grid:measurement.surcharge')}
                      onCommit={(value) => {
                        const live = current()[index];
                        if (!live || value === live.surcharge) return;
                        commit(current().map((l, i) => (i === index ? setSurcharge(l, value ?? 0) : l)));
                      }}
                      onEnter={() => nextLine(index, field)}
                      onPasteBlock={(text) => pasteBlock(line.id, field, text)}
                    />
                    <span aria-hidden="true">%</span>
                  </label>
                );
              }
              if (field === 'length') {
                return (
                  <span key={field} className="measurement-surcharge-base" title={t('grid:measurement.surchargeBase')}>
                    {line.length
                      ? t('grid:measurement.surchargeOf', { base: `${fmt(line.length)} ${item.unit ?? ''}`.trim() })
                      : t('grid:measurement.surchargeZero')}
                  </span>
                );
              }
              if (field === 'width' || field === 'height') return null;
              return <span key={field} className={isMeasurementColumnKey(field) ? 'measurement-column-cell' : undefined} />;
            }
            // Bij een vorm: vakken die niet meetellen zijn vaag, bij ronde vormen is de lengte de diameter.
            // Een eigen kolom telt bij een vorm altijd mee (hij vermenigvuldigt de uitkomst).
            // Het vak met de bron (#161): het getal komt uit de tekening of het werkblad.
            if (line.link?.field === field) {
              return (
                <span
                  key={field}
                  className="num measurement-linked"
                  data-ml={`${item.id}:${line.id}:${field}`}
                  title={t('grid:measurement.linkedCellHint', { badge: linkBadge(line.link) })}
                >{field === 'count' ? fmtCount(line[field]) : fmt(line[field])}</span>
              );
            }
            const shape = shapeOfLine(line);
            const unused = !!shape && !isMeasurementColumnKey(field) && !shape.fields.includes(field);
            const diameter = !!shape?.diameter && field === 'length';
            const stored = line.formulas?.[field];
            const isRef = hasReferences(stored);
            const problem = problems?.get(`${line.id}:${field}`);
            const cell = (
              <NumberCell
                key={field}
                dataKey={`${item.id}:${line.id}:${field}`}
                value={cellValue(line, field)}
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
                ariaLabel={diameter ? t('grid:measurement.diameter') : cellLabel(field)}
                onCommit={(value, formula) => {
                  if (value === cellValue(line, field) && formula === line.formulas?.[field]) return;
                  const live = current()[index];
                  if (!live) return;
                  const formulas = { ...(live.formulas ?? {}) };
                  if (formula) formulas[field] = formula; else delete formulas[field];
                  const { formulas: _old, ...rest } = withCellValue(live, field, value);
                  commit(current().map((l, i) => (i === index
                    ? (Object.keys(formulas).length > 0 ? { ...rest, formulas } : rest)
                    : l)));
                }}
                onEnter={() => nextLine(index, field)}
                onPasteBlock={(text) => pasteBlock(line.id, field, text)}
              />
            );
            // Een eigen kolom (#139) staat los van de kolom ervoor, met hetzelfde lijntje als zijn kop.
            return isMeasurementColumnKey(field) ? <span key={field} className="measurement-column-cell">{cell}</span> : cell;
          })}
          {/* Onder de + van de kopregel. */}
          <span />
          {/* Parcial: wat de regel oplevert; Subtotal: alleen op een tussentotaalregel.
              Tijdens een formule aan te klikken als verwijzing naar de hele regel, `[R3]` (#198). */}
          <span
            className={`num measurement-value${pointed.has(`${line.id}:${LINE_RESULT}`) ? ' measurement-pointed' : ''}`}
            data-ml={line.subtotal ? undefined : `${item.id}:${line.id}:${LINE_RESULT}`}
          >{line.subtotal ? '' : fmt(lineValue(line, decimals))}</span>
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
      {menu && (() => {
        const line = lines.find((l) => l.id === menu.lineId);
        if (!line) return null;
        const ids = linesFor(line.id);
        const field = menu.field ?? (line.link ? line.link.field : undefined);
        return (
          <LineMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            entries={[
              { label: t('grid:measurement.copyLines', { count: ids.length }), action: () => {
                const text = copyLines(ids);
                if (text) void navigator.clipboard?.writeText(text).catch(() => undefined);
              } },
              { label: t('grid:measurement.pasteLinesBelow'), disabled: !measurementClip(), action: () => pasteLines(line.id) },
              ...(canLinkLine(line) ? [
                null,
                { label: field ? t('grid:measurement.linkSource', { field: cellLabel(field) }) : t('grid:measurement.linkSourceAny'), action: () => setLinkTarget({ lineId: line.id, field }) },
              ] : []),
              ...(line.link ? [
                { label: t('grid:measurement.openSource'), action: () => goToSource(line) },
                { label: t('grid:measurement.unlinkSource'), action: () => removeLink(line.id) },
              ] : []),
            ]}
          />
        );
      })()}
      {linkTarget && createPortal(
        <QuantityPicker
          onClose={() => setLinkTarget(null)}
          onPick={(link, value) => applyLink(linkTarget.lineId, linkTarget.field, link, value)}
        />,
        document.body,
      )}
      <div className="measurement-row measurement-foot" style={{ gridTemplateColumns: columnsTemplate }}>
        {/* Een melding na plakken krijgt de breedte tot het totaal, tenzij de
            waarschuwing hoeveelheid ≠ som daar staat. */}
        <span
          className={`measurement-foot-start${notice && !mismatch ? ' measurement-foot-wide' : ''}`}
          style={notice && !mismatch ? { gridColumn: `span ${fieldSpan + 1}` } : undefined}
        >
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

/**
 * Kop van een eigen kolom (#139): de naam. Klikken maakt er een invoervak
 * van, met een × om de kolom weg te halen; Enter of verlaten legt de naam
 * vast, Esc zet terug. Rechtsklik haalt de kolom ook weg.
 */
const ColumnHeader: React.FC<{
  dataKey: string;
  column: MeasurementColumn;
  editing: boolean;
  hint: string;
  onStartEdit: () => void;
  onCommit: (name: string) => void;
  onCancel: () => void;
  onRemove: () => void;
}> = ({ dataKey, column, editing, hint, onStartEdit, onCommit, onCancel, onRemove }) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(column.name);
  const cancelled = useRef(false);
  useEffect(() => { if (editing) { setDraft(column.name); cancelled.current = false; } }, [editing, column.name]);
  if (!editing) {
    return (
      <button
        type="button"
        className="num measurement-column-head"
        data-ml={dataKey}
        title={hint}
        onClick={onStartEdit}
        onContextMenu={(e) => { e.preventDefault(); onRemove(); }}
      >{column.name}</button>
    );
  }
  return (
    <span className="measurement-column-edit">
      <input
        className="measurement-input num"
        data-ml={dataKey}
        aria-label={t('grid:measurement.columnName')}
        title={hint}
        autoFocus
        value={draft}
        maxLength={MAX_COLUMN_NAME_INPUT}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (cancelled.current) onCancel(); else onCommit(draft); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { e.preventDefault(); cancelled.current = true; e.currentTarget.blur(); }
        }}
      />
      <button
        type="button"
        className="measurement-column-remove"
        title={t('grid:measurement.columnRemove')}
        aria-label={t('grid:measurement.columnRemove')}
        // Niet eerst het invoervak laten verlaten: dan zou de naam nog vastgelegd worden.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { cancelled.current = true; onCancel(); onRemove(); }}
      >×</button>
    </span>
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
  percentage?: boolean;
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
}> = ({ dataKey, ariaLabel, value, format, formula, unused, percentage, placeholder, hint, reference, pointed, pointTarget, pointRange, onDraft, onCommitText, onInvalid, onCommit, onEnter, onPasteBlock }) => {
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
      onChange={(e) => {
        lastInsert.current = null;
        setDraft(percentage ? e.target.value.replace(/\s*%\s*$/, '') : e.target.value);
      }}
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

/**
 * Menu bij een meetregel (#161): kopiëren, plakken en de bron. Zelfde opmaak
 * als het menu van het grid; Esc of een klik ernaast sluit het.
 */
const LineMenu: React.FC<{
  x: number;
  y: number;
  /** `null` is een scheidingslijn. */
  entries: ({ label: string; action: () => void; disabled?: boolean } | null)[];
  onClose: () => void;
}> = ({ x, y, entries, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const close = () => closeRef.current();
    const el = ref.current;
    if (el) {
      const r = el.getBoundingClientRect();
      setPos({ left: Math.max(0, Math.min(x, window.innerWidth - r.width - 8)), top: Math.max(0, Math.min(y, window.innerHeight - r.height - 8)) });
      el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }
    const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', outside, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', close);
    };
  }, [x, y]);
  return createPortal(
    <div
      ref={ref}
      className="grid-context-menu"
      role="menu"
      style={{ position: 'fixed', left: pos.left, top: pos.top }}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {entries.map((entry, i) => (entry === null
        ? <div key={i} className="grid-context-menu-separator" role="separator" />
        : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className="grid-context-menu-item"
            disabled={entry.disabled}
            onClick={() => { onClose(); entry.action(); }}
          >{entry.label}</button>
        )))}
    </div>,
    document.body,
  );
};

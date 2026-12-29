import React, { useRef, useEffect, useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RESOURCE_TYPE_OPTIONS, resourceTypeLabel } from './resourceTypeLabel';
import { COST_UNITS, columnFieldKey, getColumnsForView, hiddenByQuantityToggle, isCellEditable, isColumnHidden } from './gridConstants';
import { formatUnit } from '@/i18n/formatUnit';
import { formatMoneyKeepZero, formatNumberForEdit } from '@/utils/formatting';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { hasNormDivisor, perUnitNorm } from '@/services/grid/perUnit';
import { priceIsHourlyRate, regelHourlyRate } from '@/services/calculation/regelParts';
import { isContainerRowType } from '@/types/costModel';
import type { CostItem } from '@/types/costModel';
import { invalidEntry } from './invalidEntry';

/** Hoogte van de uitleg onder een cel met een fout getal; het uurloonmenu schuift zoveel op. */
const PROBLEM_HEIGHT = 20;

interface Props {
  item: CostItem;
  colIndex: number;
  style: React.CSSProperties;
  onCommit: (item: CostItem, colIndex: number, value: string) => void;
}

export const GridCellEditor: React.FC<Props> = ({ item, colIndex, style, onCommit }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  // Uurloon: een keuze uit het menu is al vastgelegd; de blur daarna niet meer.
  const pickedRef = useRef(false);
  // Een getal dat niet klopt houdt de cel open, met deze uitleg (#276).
  const [problem, setProblem] = useState<string | null>(null);
  const problemRef = useRef<HTMLDivElement>(null);
  const problemId = useId();
  const { t } = useTranslation('grid');
  const { editValue, selectOnFocus, stopEditing, startEditing, setActiveCell, activeRow, gridView, schedule, showHoeveelheid, showSoort, hiddenColumns } = useAppStoreFields(
    'editValue', 'selectOnFocus', 'stopEditing', 'startEditing', 'setActiveCell', 'activeRow',
    'gridView', 'schedule', 'showHoeveelheid', 'showSoort', 'hiddenColumns',
  );
  // Mét branchesEnabled: kolomindices moeten gelijk lopen met het gerenderde grid.
  const columns = getColumnsForView(gridView, !!schedule.branchesEnabled);
  const col = columns[colIndex];

  // Only consider columns that are actually editable for THIS item's rowType,
  // en niet verborgen zijn: Tab opende anders een editor van 0 px (knownbug 20).
  const editableCols = columns.map((c, i) => ({ ...c, index: i })).filter(c =>
    isCellEditable(c.key, item.rowType, gridView)
    && !hiddenByQuantityToggle(c.key, gridView, showHoeveelheid, showSoort)
    && !isColumnHidden(hiddenColumns, gridView, c.key, schedule.country));

  const isWitregelDesc = item.rowType === 'witregel' && col.key === 'description';
  // Tekstregels bewerken met terugloop (textarea): een enkelregel-input
  // toont van een lange toelichting alleen het staartje.
  const isTekstregelDesc = item.rowType === 'tekstregel' && col.key === 'description';
  const isTextareaDesc = isWitregelDesc || isTekstregelDesc;

  // Tar. is een invoerveld (#173): een groep (A/B/C, als suggestie) of een
  // eigen uurloon als getal.
  const isTarief = col.type === 'tarief-select';
  const isSelect = col.type === 'unit-select' || col.type === 'vn-select' || col.type === 'resource-select';

  useEffect(() => {
    if (isSelect) {
      const el = selectRef.current;
      if (el) {
        el.focus();
        // Auto-open dropdown
        try { el.showPicker(); } catch { /* not supported in all browsers */ }
      }
    } else if (isTextareaDesc) {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        if (selectOnFocus) ta.select();
        else ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    } else {
      const input = inputRef.current;
      if (input) {
        input.focus();
        if (selectOnFocus) {
          input.select();
        } else {
          input.setSelectionRange(input.value.length, input.value.length);
        }
      }
    }
  }, [col.type, selectOnFocus, isTextareaDesc, isSelect]);

  // De opgeslagen celwaarde zoals de editor hem toont. Hiermee vergelijkt
  // commitIfChanged; niet met de getypte begintoets (editValue), anders telt
  // "7 -> 5 typen, Enter" niet als wijziging en gaat de invoer verloren.
  const storedValue = (() => {
    const fieldKey = columnFieldKey(col.key);
    const raw = item[fieldKey as keyof CostItem];
    // Post-prijs: als de eigen prijs in materiaal/loon zit (BasCalc-import),
    // start de editor met die effectieve prijs zodat je hem kunt aanpassen.
    if (col.key === 'normUnitPrice'
      && (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost')
      && (raw === null || raw === undefined)) {
      const eigen = (item.materialPrice ?? 0) + (item.laborPrice ?? 0);
      if (eigen !== 0) return formatNumberForEdit(eigen);
    }
    if (isTarief && item.labourRate != null) return formatNumberForEdit(item.labourRate);
    // UI-2 Prijs op een regel met uurloon: de editor start met het uurloon (#173).
    if (gridView === 'wpcalc' && col.key === 'normUnitPrice' && priceIsHourlyRate(item)) {
      return formatNumberForEdit(regelHourlyRate(item, effectiveTarieven(schedule)) ?? null);
    }
    // UI-2 Per eenheid: de editor start met wat de cel toont (norm ÷ capaciteit).
    if (gridView === 'wpcalc' && col.key === 'productienorm' && hasNormDivisor(item)) {
      return formatNumberForEdit(perUnitNorm(item));
    }
    if (raw === null || raw === undefined) return '';
    if (col.type === 'currency' || col.type === 'number' || col.type === 'computed') {
      // NL-notatie (komma), zodat een ongewijzigde commit exact round-tript;
      // "6.66" zou door de NL-parser als 666 gelezen worden.
      return formatNumberForEdit(raw as number);
    }
    return String(raw);
  })();
  /** Mag de cel dicht met deze tekst? Zo niet, dan blijft hij open en zegt hij waarom (#276). */
  const accepts = (value: string): boolean => {
    const reason = value === storedValue ? null : invalidEntry(item, col, value, gridView);
    setProblem(reason);
    return reason === null;
  };

  // De uitleg in beeld halen als de cel onderaan staat.
  useEffect(() => {
    if (problem) problemRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [problem]);

  // Begintekst van de editor: de getypte toets als je met typen begon.
  const startsEmpty = useAppStore((s) => s.editStartsEmpty);
  const initialValue = startsEmpty ? '' : editValue || storedValue;

  // Zelfde inspringing als GridCell (padding per diepte + chevron op
  // containerrijen), zodat de tekst tijdens het bewerken op zijn plek
  // blijft staan in plaats van naar de linkerrand te springen.
  const descPaddingLeft = (() => {
    if (col.key !== 'description') return undefined;
    const base = gridView === 'wpcalc'
      ? (item.rowType === 'chapter' && item.depth === 0 ? 4 : 4 + item.depth * 16)
      : item.depth * 16 + 4;
    return base + (isContainerRowType(item.rowType) ? 16 : 0);
  })();
  const editorStyle = descPaddingLeft !== undefined ? { ...style, paddingLeft: descPaddingLeft } : style;

  // Alleen committen als de tekst echt afwijkt van de opgeslagen waarde: klik-in/klik-uit of
  // Tab-en door cellen mag waarden nooit herschrijven (en vult de
  // geschiedenis niet met lege bewerkingen).
  const commitIfChanged = useCallback((value: string) => {
    if (value !== storedValue) onCommit(item, colIndex, value);
  }, [storedValue, onCommit, item, colIndex]);

  /** Laatste rij-index van het gerenderde grid (dezelfde lijst als CostGrid). */
  const lastRow = () => Math.max(0, useAppStore.getState().getGridRows().length - 1);

  /**
   * Na het afsluiten van een bewerking met het toetsenbord de focus terug
   * naar het grid (knownbugs 44). stopEditing() haalt de editor weg; dan valt
   * de focus naar <body> en werken pijltjes, Ctrl+C/X/V en Delete niet meer.
   * Pas ná het weghalen van de editor focussen (anders vuurt onBlur en commit
   * hij nog eens), en alleen als de focus nergens anders heen ging: een nieuwe
   * editor (Tab/pijltje) of een ander veld/dialoog houdt hem.
   */
  const focusGridAfterEdit = () => {
    const el = inputRef.current ?? textareaRef.current ?? selectRef.current;
    const grid = el?.closest<HTMLElement>('.cost-grid');
    if (!grid) return;
    requestAnimationFrame(() => {
      if (!grid.isConnected) return;
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) grid.focus({ preventScroll: true });
    });
  };

  /** Naar de volgende/vorige bewerkbare cel. Geeft false als er geen is
   *  (eerste cel van de eerste rij, laatste cel van de laatste rij): dan
   *  blijft de cel staan (knownbugs 21). */
  const moveToNextCell = useCallback((shift: boolean): boolean => {
    const currentEditIdx = editableCols.findIndex(c => c.index === colIndex);
    if (shift) {
      if (currentEditIdx > 0) {
        setActiveCell(activeRow, editableCols[currentEditIdx - 1].index, item.id);
        return true;
      }
      if (activeRow > 0) {
        // Moving to previous row — setActiveCell resolves that row's item id
        setActiveCell(activeRow - 1, editableCols[editableCols.length - 1].index);
        return true;
      }
      return false;
    }
    if (currentEditIdx < editableCols.length - 1) {
      setActiveCell(activeRow, editableCols[currentEditIdx + 1].index, item.id);
      return true;
    }
    if (activeRow < lastRow()) {
      // Moving to next row — setActiveCell resolves that row's item id
      setActiveCell(activeRow + 1, editableCols[0].index);
      return true;
    }
    return false;
  }, [colIndex, activeRow, editableCols, setActiveCell, item.id]);

  /**
   * Pijl omhoog/omlaag verspringt altijd naar de vorige/volgende rij — ongeacht
   * het rijtype en ongeacht welke editor er openstaat.
   *
   * Eerder gold dat alleen voor de gewone invoervelden: in een keuzelijst
   * (eenheid, S, tarief) liep de pijl door de opties en in de tekstregel-editor
   * door de tekstregels, waardoor je in zo'n cel niet verder kwam. Waarden kies
   * je in een keuzelijst nog steeds door de letter te typen.
   */
  const gaNaarRij = useCallback((delta: -1 | 1, waarde?: string) => {
    const doel = activeRow + delta;
    // Eerste/laatste rij: niets doen, de editor blijft open (knownbugs 21:
    // voorbij het einde bleef het grid in bewerkmodus hangen zonder editor).
    if (doel < 0 || doel > lastRow()) return;
    if (waarde !== undefined) commitIfChanged(waarde);
    focusGridAfterEdit();
    stopEditing();
    setActiveCell(doel, colIndex);
    requestAnimationFrame(() => startEditing());
  }, [activeRow, colIndex, commitIfChanged, stopEditing, setActiveCell, startEditing]);

  // Block editing for cells not editable on this rowType
  if (!isCellEditable(col.key, item.rowType, gridView)) {
    stopEditing();
    return null;
  }

  if (isSelect) {
    const isUnit = col.type === 'unit-select';
    const isSoort = col.type === 'resource-select';
    const options: string[] = isSoort ? [...RESOURCE_TYPE_OPTIONS] : col.type === 'tarief-select' ? ['A', 'B', 'C', ''] : col.type === 'vn-select' ? ['V', 'A', 'N', 'F'] : [...COST_UNITS];
    const defaultVal = isSoort ? (item.resourceType ?? '') : col.type === 'tarief-select' ? (item.tariefGroep ?? '') : col.type === 'vn-select' ? (item.verrekenbaar ?? 'V') : String(item.unit);
    // Een afwijkende eenheid (bv. uit een oudere import) als optie behouden,
    // anders toont de keuzelijst ongemerkt de eerste eenheid.
    if (isUnit && defaultVal && !options.includes(defaultVal)) options.push(defaultVal);
    return (
      <select
        ref={selectRef}
        defaultValue={defaultVal}
        style={style}
        className="grid-cell-editor"
        aria-label={col.label}
        onChange={(e) => {
          onCommit(item, colIndex, e.target.value);
          focusGridAfterEdit();
          stopEditing();
          moveToNextCell(false);
        }}
        onBlur={() => stopEditing()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            focusGridAfterEdit();
            stopEditing();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            // Rij verspringen gaat vóór het doorlopen van de keuzelijst.
            e.preventDefault();
            const val = (e.target as HTMLSelectElement).value;
            if (val !== defaultVal) onCommit(item, colIndex, val);
            gaNaarRij(e.key === 'ArrowDown' ? 1 : -1);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const val = (e.target as HTMLSelectElement).value;
            if (val !== defaultVal) onCommit(item, colIndex, val);
            focusGridAfterEdit();
            stopEditing();
            if (moveToNextCell(e.shiftKey)) requestAnimationFrame(() => startEditing());
          } else if (col.type === 'vn-select' || col.type === 'tarief-select') {
            // Direct keyboard selection for V/A/N/F or A/B/C
            const key = e.key.toUpperCase();
            if (options.includes(key)) {
              e.preventDefault();
              onCommit(item, colIndex, key);
              focusGridAfterEdit();
              stopEditing();
              moveToNextCell(false);
            }
          }
        }}
      >
        {/* Eenheden: vertaald label, maar de CODE is de waarde die opgeslagen wordt. */}
        {options.map((u) => (
          <option key={u} value={u}>{isUnit ? formatUnit(u, t) : isSoort ? resourceTypeLabel(u, t) : u === '' && col.type === 'tarief-select' ? t('common:wpcalc.noGroup') : u}</option>
        ))}
      </select>
    );
  }

  // Wit- en tekstregels bewerken in een textarea met terugloop
  if (isTextareaDesc) {
    const lineCount = Math.max(3, (initialValue.match(/\n/g) || []).length + 2);
    // Tekstregel: minimaal de (meegegroeide) rijhoogte, zodat de hele
    // toelichting tijdens het bewerken zichtbaar blijft.
    const rowH = typeof style.height === 'number' ? style.height : 24;
    const taHeight = isTekstregelDesc ? Math.max(rowH + 2, 64) : lineCount * 24;
    return (
      <textarea
        ref={textareaRef}
        defaultValue={initialValue}
        style={{ ...editorStyle, height: taHeight, resize: 'vertical', whiteSpace: 'pre-wrap', lineHeight: '13px' }}
        className="grid-cell-editor grid-cell-editor-textarea"
        aria-label={col.label}
        onBlur={(e) => {
          commitIfChanged(e.target.value);
          stopEditing();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            focusGridAfterEdit();
            stopEditing();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            // Ook hier gaat rij verspringen vóór; binnen de tekst navigeer je
            // met Home/End of de muis.
            e.preventDefault();
            gaNaarRij(e.key === 'ArrowDown' ? 1 : -1, (e.target as HTMLTextAreaElement).value);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            commitIfChanged((e.target as HTMLTextAreaElement).value);
            focusGridAfterEdit();
            stopEditing();
            if (moveToNextCell(e.shiftKey)) requestAnimationFrame(() => startEditing());
          } else if (isTekstregelDesc && e.key === 'Enter' && !e.shiftKey) {
            // Tekstregel: Enter = bevestigen (Shift+Enter voor een nieuwe regel)
            e.preventDefault();
            commitIfChanged((e.target as HTMLTextAreaElement).value);
            focusGridAfterEdit();
            stopEditing();
            setActiveCell(Math.min(activeRow + 1, lastRow()), colIndex);
          }
          // Witregel: Enter voegt een nieuwe regel toe (textarea-default)
        }}
      />
    );
  }

  // Uurloon (#173): een klein menu onder de cel met A, B, C en hun bedrag,
  // plus "geen groep". Klikken kiest meteen; een bedrag typen blijft een
  // eigen uurloon. Geen <datalist>: die zocht "82" op in "C · 82" en koos C.
  const rates = isTarief ? effectiveTarieven(schedule) : null;
  const currentGroup = item.labourRate == null ? (item.tariefGroep ?? '') : null;
  const pickTarief = (group: string) => {
    pickedRef.current = true;
    if (group !== currentGroup) onCommit(item, colIndex, group);
    focusGridAfterEdit();
    stopEditing();
  };
  const menuTop = typeof style.top === 'number' && typeof style.height === 'number' ? style.top + style.height : undefined;
  return (
    <>
    {isTarief && rates && menuTop !== undefined && (
      <div className="grid-tarief-menu" role="listbox" style={{ top: problem ? menuTop + PROBLEM_HEIGHT : menuTop, left: style.left, minWidth: Math.max(Number(style.width) || 0, 150) }}>
        {(['A', 'B', 'C', ''] as const).map((g) => (
          <button
            key={g || 'none'}
            type="button"
            role="option"
            aria-selected={g === currentGroup}
            className={`grid-tarief-option${g === currentGroup ? ' is-current' : ''}`}
            // mousedown: vóór de blur van de invoer, zodat die niet eerst iets anders vastlegt.
            onMouseDown={(e) => { e.preventDefault(); pickTarief(g); }}
          >
            {g
              ? <><span>{g}</span><span className="grid-tarief-rate">{formatMoneyKeepZero(rates[g] ?? 0, schedule.currency)}</span></>
              : <span className="grid-tarief-none">{t('common:wpcalc.noGroup')}</span>}
          </button>
        ))}
      </div>
    )}
    {problem && menuTop !== undefined && (
      <div ref={problemRef} id={problemId} className="grid-cell-problem" role="alert" style={{ top: menuTop, left: style.left, height: PROBLEM_HEIGHT }}>
        {t(problem)}
      </div>
    )}
    <input
      ref={inputRef}
      defaultValue={initialValue}
      style={editorStyle}
      className="grid-cell-editor"
      aria-label={col.label}
      aria-invalid={problem ? true : undefined}
      aria-describedby={problem ? problemId : undefined}
      title={problem ? t(problem) : undefined}
      // Pas na Enter, Tab of een pijltje rood; daarna verdwijnt het zodra het getal klopt.
      onChange={(e) => { if (problem) accepts(e.target.value); }}
      onBlur={(e) => {
        if (pickedRef.current) return;
        commitIfChanged(e.target.value);
        stopEditing();
      }}
      onKeyDown={(e) => {
        const leaves = e.key === 'Enter' || e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp';
        if (leaves && !accepts((e.target as HTMLInputElement).value)) {
          e.preventDefault();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          commitIfChanged((e.target as HTMLInputElement).value);
          focusGridAfterEdit();
          stopEditing();
          // Op de laatste rij blijven (knownbugs 21).
          setActiveCell(Math.min(activeRow + 1, lastRow()), colIndex);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          // Doorlopen van een kolom: bevestigen en meteen de volgende cel
          // bewerken, zonder tussendoor te hoeven klikken of Enter te drukken.
          e.preventDefault();
          gaNaarRij(e.key === 'ArrowDown' ? 1 : -1, (e.target as HTMLInputElement).value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          focusGridAfterEdit();
          stopEditing();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          commitIfChanged((e.target as HTMLInputElement).value);
          focusGridAfterEdit();
          stopEditing();
          // Re-enter edit mode in the next cell; after the last cell of the
          // last row there is none: stay there and leave edit mode.
          if (moveToNextCell(e.shiftKey)) requestAnimationFrame(() => startEditing());
        }
      }}
    />
    </>
  );
};

import type { CostItem } from "@/types/costModel";
import type { NewRowKind } from "@/commands/rowFields";
import { selectedGridItems } from '@/services/grid/selectedItems';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { copyCellRange, pasteCells } from '@/components/grid/gridCellActions';
import { freeVariantName } from '@/services/grid/variantNames';
import { copyItemsToExcel } from '@/services/clipboard/excelClipboard';
import { MEASUREMENT_VIEWS } from '@/components/grid/MeasurementLinesBlock';
import { canHaveMeasurementLines } from '@/services/measurement/measurementLines';
import { uiText } from '@/i18n/uiText';
import { getPortalTarget } from '@/lib/hostRoot';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';
import { useState, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import Modal from "../common/Modal";
import { ProjectInfoSettings } from "../report/ProjectInfoSettings";
import RibbonButton, { RibbonCaret } from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import RibbonButtonStack from "./RibbonButtonStack";
import { helpProps } from "./ribbonCommands";
import { clipboardIcon, cutIcon, copyIcon, undoIcon, redoIcon, addChapterIcon, addBegrotingspostIcon, addBewakingspostIcon, addRegelIcon, addTekstregelIcon, addWitregelIcon, addMeasurementLineIcon, deleteIcon, companyIcon, percentIcon, libraryIcon, quantityIcon, resourceTypeIcon, collapseIcon, viewSimpleIcon, viewStIcon, viewWpCalcIcon, exportIcon, trackChangesIcon, clearMarksIcon, rowHighlightIcon, cellHighlightIcon, branchIcon, optionSetIcon, costRecipeIcon, tutorialsIcon, reportInschrijfstaatIcon } from "./icons";
import { requestHelp, TUTORIALS_TOPIC } from "@/help/helpNavigation";
import { useAppStore, useAppStoreFields } from "../../state/appStore";
import { addRowAtCursor, placeAtCursor, runCommand } from "@/commands/buttons";
import { confirmThen } from "@/utils/confirmDialog";
import { updateAllExcelLinks } from "../../services/excel/excelLinkService";
import { effectiveTarieven, recalculateItems } from "@/services/calculation/calculator";

export default function HomeTab() {
  const { t } = useTranslation("ribbon");
  const { t: tCommon } = useTranslation("common");
  const { t: tGrid } = useTranslation("grid");
  const {
    canUndo, canRedo, setItems, undoStack,
    activeItemId, clipboardItems, clipboardCells, items, pushHistory,
    showHoeveelheid, toggleHoeveelheid, showSoort, toggleSoort,
    gridView, schedule,
  } = useAppStoreFields(
    'canUndo', 'canRedo', 'setItems', 'undoStack', 'activeItemId', 'clipboardItems', 'clipboardCells', 'items', 'pushHistory',
    'showHoeveelheid', 'toggleHoeveelheid', 'showSoort', 'toggleSoort', 'gridView', 'schedule',
    // Voor canRedo() en de geselecteerde rijen hieronder.
    'redoStack', 'activeRow', 'selectionStart', 'selectionEnd',
  );

  const trackingOn = !!schedule.changeTrackingSince;
  const changeDisplayMode = schedule.changeDisplayMode ?? 'row';
  const branchesOn = !!schedule.branchesEnabled;
  // De knop Hoeveelheid heeft alleen zin als de weergave die kolom heeft (UI-2 toont Uren in plaats daarvan).
  const hasQuantityColumn = getColumnsForView(gridView, branchesOn).some(c => c.key === 'hoeveelheid');
  const [showProject, setShowProject] = useState(false);

  // Maak in één klik een optieset (variant-groep) met twee opties aan.
  const handleCreateOptieSet = () => {
    // Names follow the UI language (they used to be Dutch in every language).
    void runCommand('variant.addOptionSet', {
      name: freeVariantName(schedule.branches ?? [], (n) => t('home.optionSetName', { n })),
      options: ['A', 'B'].map((letter) => t('home.optionName', { letter })),
    }, t('home.optionSet'));
  };

  // Inklappen-tot-niveau dropdown + prijzen-schalen dialoog
  // Dropdowns renderen via een portal naar body: het lint heeft
  // overflow:hidden en transform-animaties, waardoor ze anders achter
  // het grid wegvallen (zelfde kwaal als eerder de dialogen).
  const [showCollapseList, setShowCollapseList] = useState(false);
  const [collapsePos, setCollapsePos] = useState<{ top: number; left: number } | null>(null);
  const collapseWrapRef = useRef<HTMLDivElement>(null);
  const [showPriceDialog, setShowPriceDialog] = useState(false);
  const [pricePct, setPricePct] = useState('10');
  const pricePctId = useId();

  const posBelow = (el: HTMLElement | null) => {
    if (!el) return { top: 130, left: 200 };
    const r = el.getBoundingClientRect();
    return { top: r.bottom + 2, left: Math.max(4, Math.min(r.left, window.innerWidth - 250)) };
  };

  const handleScalePrices = () => {
    const pct = Number(pricePct.trim().replace(',', '.'));
    if (!Number.isFinite(pct) || pct === 0 || pct <= -100) return;
    void runCommand('project.scalePrices', { factor: 1 + pct / 100 }, t('home.pricesHistory', { pct: `${pct > 0 ? '+' : ''}${pct}` }));
    setShowPriceDialog(false);
  };

  useEffect(() => {
    if (!showCollapseList) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.ribbon-undo-dropdown-wrap, .ribbon-undo-dropdown')) setShowCollapseList(false);
    };
    const closeOnRibbonScroll = (e: Event) => {
      if ((e.target as HTMLElement).classList?.contains('ribbon-content-panel')) setShowCollapseList(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', closeOnRibbonScroll, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', closeOnRibbonScroll, true);
    };
  }, [showCollapseList]);

  // Meerstaps ongedaan maken via het dropdowntje naast de Ongedaan-knop:
  // n keer poppen en de laatst herstelde staat toepassen (elke stap apart
  // toepassen houdt de redo-stack correct).
  // Eén van beide lijsten tegelijk: ze delen de klasse van de wrapper, dus de
  // klik-buiten-sluiter van de ene ziet de knop van de andere als binnen (knownbug 41).
  const [showUndoList, setShowUndoList] = useState(false);
  const [undoPos, setUndoPos] = useState<{ top: number; left: number } | null>(null);
  // Toetsenbord: de focus gaat de lijst in, pijltjes lopen erdoor, Escape sluit
  // en geeft de focus terug aan de knop (de lijsten staan in een portal).
  const undoMenuRef = useRef<HTMLDivElement>(null);
  const collapseMenuRef = useRef<HTMLDivElement>(null);
  const onUndoMenuKeyDown = useMenuKeyboard(undoMenuRef, () => setShowUndoList(false), showUndoList && !!undoPos);
  const onCollapseMenuKeyDown = useMenuKeyboard(collapseMenuRef, () => setShowCollapseList(false), showCollapseList && !!collapsePos);
  const handleUndoSteps = (n: number) => {
    for (let i = 0; i < n && canUndo(); i++) void runCommand('edit.undo');
    setShowUndoList(false);
  };

  useEffect(() => {
    if (!showUndoList) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.ribbon-undo-dropdown-wrap, .ribbon-undo-dropdown')) setShowUndoList(false);
    };
    // Het menu staat vast op het scherm; schuift het lint, dan zou het blijven zweven.
    const closeOnRibbonScroll = (e: Event) => {
      if ((e.target as HTMLElement).classList?.contains('ribbon-content-panel')) setShowUndoList(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', closeOnRibbonScroll, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', closeOnRibbonScroll, true);
    };
  }, [showUndoList]);

  const activeItem = activeItemId ? items.find(i => i.id === activeItemId) : null;
  const state = useAppStore.getState();
  const selectedItems = activeItem || state.selectionStart != null ? selectedGridItems(state.getGridRows(), state.getSelectedRowIndices()) : [];
  const selectedIds = selectedItems.map((item) => item.id);
  /** Zoals Ctrl+C (#278): een gekozen blok cellen, anders de rijen; ook als tekst voor een ander programma. */
  const handleCopy = () => {
    if (copyCellRange()) return;
    void runCommand('edit.copy', { ids: selectedIds });
    void copyItemsToExcel(selectedItems);
  };
  const canAddMonitor = !!placeAtCursor('controlItem', activeItemId);
  const percentage = Number(pricePct.trim().replace(',', '.'));
  const validPercentage = !!pricePct.trim() && Number.isFinite(percentage) && percentage !== 0 && percentage > -100;

  /** Een nieuwe rij waar de cursor staat; waar precies staat bij placeAtCursor. */
  const addRow = (kind: NewRowKind, label: string) => addRowAtCursor(kind, activeItemId, tCommon(label));

  // Meetregel (#96): bij de post waar je staat, of de post boven het middel
  // waar je staat. Nog geen regels: het tabelletje verschijnt met de huidige
  // hoeveelheid als eerste regel. Wel regels: er komt er een onderaan bij.
  const measurementPost = (() => {
    let current = activeItem ?? undefined;
    while (current) {
      if (canHaveMeasurementLines(current)) return current;
      if (current.rowType !== 'regel' && current.rowType !== 'tekstregel') return undefined;
      current = items.find((i) => i.id === current!.parentId);
    }
    return undefined;
  })();
  const canAddMeasurementLine = !!measurementPost && MEASUREMENT_VIEWS.has(gridView);

  const handleAddMeasurementLine = () => {
    const post = measurementPost;
    if (!post || !canAddMeasurementLine) return;
    // Een gekoppelde hoeveelheid (Excel, PDF, IFC) verliest de koppeling: eerst vragen.
    confirmThen(!post.measurementLines?.length && !!(post.excelLink || post.quantityLink)
      && tGrid('measurement.dropLinkConfirm'), () => addMeasurementLine(post));
  };

  const addMeasurementLine = (post: CostItem) => {
    const existing = post.measurementLines ?? [];
    const qty = post.quantity ?? 0;
    void runCommand('row.setMeasurementLines', {
      id: post.id,
      lines: existing.length > 0 ? [...existing.map(({ id }) => ({ id })), {}] : [qty !== 0 ? { count: qty } : {}],
    }, tGrid('undo.measurementLines'));
    const line = useAppStore.getState().items.find((i) => i.id === post.id)?.measurementLines?.slice(-1)[0];
    if (!line) return;
    if (post.isCollapsed) void runCommand('row.setCollapsed', { id: post.id, on: false });
    if (post.measurementLinesCollapsed) void runCommand('row.setMeasurementLinesCollapsed', { id: post.id, on: false });
    // Cursor in de nieuwe regel, zodra die getekend is.
    const focus = (tries: number) => requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-ml="${post.id}:${line.id}:description"]`);
      if (el) { el.focus(); el.select(); } else if (tries > 0) focus(tries - 1);
    });
    focus(5);
  };

  const handleDelete = () => {
    if (!selectedItems.length) return;
    void runCommand('row.remove', { ids: selectedIds }, tCommon('delete'));
  };

  const hasExcelLinks = items.some(i => !!i.excelLink);

  const handleUpdateExcel = async () => {
    const documentId = useAppStore.getState().activeDocumentId;
    const { updatedItems, updateCount, errors } = await updateAllExcelLinks(items);
    // Alleen de nieuwe hoeveelheden toepassen op de huidige stand: wat tijdens
    // een trage verversing is gewijzigd, blijft staan (knownbug 84).
    const quantities = new Map(updatedItems.filter((u, i) => u !== items[i]).map((u) => [u.id, u.quantity]));
    const withQuantities = (list: CostItem[]) => list.map((i) => (quantities.has(i.id) ? { ...i, quantity: quantities.get(i.id)! } : i));
    const changes = (list: CostItem[]) => list.some((i) => quantities.has(i.id) && i.quantity !== quantities.get(i.id));
    const now = useAppStore.getState();
    const doc = now.documents.find((d) => d.id === documentId);
    // Pas hier een stap in Ongedaan maken: met de stand van nu, en alleen als er echt iets verandert.
    if (now.activeDocumentId === documentId) {
      if (changes(now.items)) {
        pushHistory(now.items, t('home.updateExcel'));
        setItems(withQuantities(now.items));
        now.updateDocument(documentId, { isModified: true });
      }
    } else if (doc && changes(doc.items)) {
      // Intussen naar een ander tabblad gegaan: het eigen document bijwerken, met de stap in zijn eigen lijst.
      const step = { items: doc.items, description: t('home.updateExcel'), tarieven: effectiveTarieven(doc.schedule) };
      const context = doc.context && { ...doc.context, undoStack: [...doc.context.undoStack.slice(-49), step], redoStack: [] };
      now.updateDocument(documentId, { isModified: true, ...(context ? { context } : {}), items: recalculateItems(withQuantities(doc.items), effectiveTarieven(doc.schedule), doc.schedule.priceRounding, doc.schedule.measurementDecimals) });
    }
    const msg = t('home.excelUpdated', { count: updateCount });
    if (errors.length > 0) {
      alert(`${msg}\n\n${t('home.excelWarnings')}\n${errors.join('\n')}`);
    } else if (updateCount > 0) {
      alert(msg);
    } else {
      alert(t('home.excelUpToDate'));
    }
  };

  return (
    <div className="ribbon-content">
      <div className="ribbon-groups">
        <RibbonGroup label={t("home.rows")}>
          <RibbonButtonStack>
            <RibbonButton helpId="home.chapter" icon={addChapterIcon} label={t('home.chapter')} size="small" onClick={() => addRow('chapter', 'newChapter')} />
            <RibbonButton helpId="home.budgetPost" icon={addBegrotingspostIcon} label={t('home.budgetPost')} size="small" onClick={() => addRow('item', 'newBudgetPost')} />
            <RibbonButton helpId="home.monitorPost" icon={addBewakingspostIcon} label={t('home.monitorPost')} size="small" onClick={() => addRow('controlItem', 'newMonitorPost')} disabled={!canAddMonitor} />
          </RibbonButtonStack>
          <RibbonButtonStack>
            <RibbonButton helpId="home.calculationRule" icon={addRegelIcon} label={t('home.calculationRule')} size="small" onClick={() => addRow('resource', 'newCalculationRule')} />
            <RibbonButton helpId="home.textLine" icon={addTekstregelIcon} label={t('home.textLine')} size="small" onClick={() => addRow('text', 'newTextLine')} disabled={!activeItem} />
            <RibbonButton helpId="home.blankLine" icon={addWitregelIcon} label={t('home.blankLine')} size="small" onClick={() => addRow('blankLine', 'newBlankLine')} disabled={!activeItem} />
          </RibbonButtonStack>
          <RibbonButtonStack>
            <RibbonButton helpId="home.addRegelDirect"
              icon={addRegelIcon}
              label={t('home.addRegelDirect')}
              title={t('home.addRegelDirectTitle')}
              size="small"
              onClick={() => addRow('resource', 'newCalculationRule')}
            />
            <RibbonButton helpId="home.measurementLine"
              icon={addMeasurementLineIcon}
              label={t('home.measurementLine')}
              title={t('home.measurementLineTitle')}
              size="small"
              onClick={handleAddMeasurementLine}
              disabled={!canAddMeasurementLine}
            />
            <RibbonButton helpId="home.deleteRow" icon={deleteIcon} label={t("budget.deleteRow")} size="small" onClick={handleDelete} disabled={!selectedItems.length} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t("home.clipboard")}>
          <RibbonButton helpId="home.paste" icon={clipboardIcon} label={t("home.paste")} onClick={() => { if (clipboardCells) pasteCells(); else void runCommand('edit.paste'); }} disabled={clipboardItems.length === 0 && !clipboardCells} />
          <RibbonButtonStack>
            <RibbonButton helpId="home.cut" icon={cutIcon} label={t("home.cut")} size="small" disabled={!selectedItems.length} onClick={() => void runCommand('edit.cut', { ids: selectedIds })} />
            <RibbonButton helpId="home.copy" icon={copyIcon} label={t("home.copy")} size="small" disabled={!selectedItems.length} onClick={handleCopy} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={uiText("pricing.title", "Prices")}>
          <RibbonButton helpId="home.priceLibrary" icon={libraryIcon} label={uiText("pricing.library", "Price library")} onClick={() => {
            const parent = activeItem && ['chapter', 'begrotingspost', 'bewakingspost'].includes(activeItem.rowType) ? activeItem.id : activeItem?.parentId ?? null;
            useAppStore.getState().openResourcePicker(parent);
          }} />
          <RibbonButton helpId="home.costRecipe" icon={costRecipeIcon} label={t('home.costRecipe')} title={t('home.costRecipeTitle')}
            onClick={() => void runCommand('view.openDialog', { dialog: 'costRecipe' })} />
          <RibbonButton helpId="home.pricesPct"
            icon={percentIcon}
            label={t('home.pricesPct')}
            title={t('home.pricesPctTitle')}
            onClick={() => { setPricePct('10'); setShowPriceDialog(true); }}
          />
          <RibbonButton helpId="home.resourcePrices" icon={reportInschrijfstaatIcon} label={t('home.resourcePrices')} title={t('home.resourcePricesTitle')}
            onClick={() => void runCommand('view.openDialog', { dialog: 'resourcePrices' })} />
        </RibbonGroup>
        <RibbonGroup label={t("home.history")}>
          <RibbonButtonStack>
            <div className="ribbon-undo-dropdown-wrap">
              <RibbonButton helpId="home.undo" icon={undoIcon} label={t("home.undo")} size="small" onClick={() => void runCommand('edit.undo')} disabled={!canUndo()} />
              <button
                className="ribbon-undo-dropdown-toggle"
                {...helpProps('home.undoList')}
                title={t('home.undoMultipleTitle')}
                aria-label={t('home.undoMultipleTitle')}
                aria-haspopup="menu"
                aria-expanded={showUndoList}
                disabled={!canUndo()}
                onClick={(e) => { setUndoPos(posBelow(e.currentTarget as HTMLElement)); setShowUndoList((v) => !v); setShowCollapseList(false); }}
              ><RibbonCaret /></button>
              {showUndoList && undoPos && createPortal(
                <div className="ribbon-undo-dropdown" ref={undoMenuRef} role="menu" tabIndex={-1} aria-label={t('home.undoUpTo')} onKeyDown={onUndoMenuKeyDown} style={{ position: 'fixed', top: undoPos.top, left: undoPos.left }}>
                  <div className="ribbon-undo-dropdown-header" aria-hidden="true">{t('home.undoUpTo')}</div>
                  {[...undoStack].reverse().slice(0, 15).map((entry, i) => (
                    <button
                      key={`${undoStack.length - i}-${entry.description}`}
                      className="ribbon-undo-dropdown-item"
                      role="menuitem"
                      onClick={() => handleUndoSteps(i + 1)}
                    >
                      <span className="ribbon-undo-step">{i + 1}</span>
                      {entry.description || t('home.changeFallback')}
                    </button>
                  ))}
                </div>,
                getPortalTarget()
              )}
            </div>
            <RibbonButton helpId="home.redo" icon={redoIcon} label={t("home.redo")} size="small" onClick={() => void runCommand('edit.redo')} disabled={!canRedo()} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('home.display')}>
          <RibbonButtonStack>
            <RibbonButton helpId="home.viewUi1"
              icon={viewStIcon}
              label={t('home.viewUi1')}
              size="small"
              onClick={() => void runCommand('view.setGrid', { grid: 'ui1' })}
              active={gridView === 'st'}
            />
            <RibbonButton helpId="home.viewUi2"
              icon={viewWpCalcIcon}
              label={t('home.viewUi2')}
              size="small"
              onClick={() => void runCommand('view.setGrid', { grid: 'ui2' })}
              active={gridView === 'wpcalc'}
            />
            <RibbonButton helpId="home.viewUi3"
              icon={viewSimpleIcon}
              label={t('home.viewUi3', 'UI-3')}
              size="small"
              onClick={() => void runCommand('view.setGrid', { grid: 'simple' })}
              active={gridView === 'simple'}
            />
          </RibbonButtonStack>
          <RibbonButtonStack>
            <RibbonButton helpId="home.quantity"
              icon={quantityIcon}
              label={t('home.quantity')}
              title={hasQuantityColumn ? t('home.quantityTitle') : t('home.quantityUi2Title')}
              size="small"
              onClick={toggleHoeveelheid}
              active={showHoeveelheid && hasQuantityColumn}
              disabled={!hasQuantityColumn}
            />
            <RibbonButton helpId="home.resourceType"
              icon={resourceTypeIcon}
              label={t('home.resourceType', 'Cost type')}
              title={t('home.resourceTypeTitle', 'Show or hide the Cost type column')}
              size="small"
              onClick={toggleSoort}
              active={showSoort}
            />
            <div className="ribbon-undo-dropdown-wrap" ref={collapseWrapRef}>
              <RibbonButton helpId="home.collapse"
                icon={collapseIcon}
                label={t('home.collapse')}
                title={t('home.collapseTitle')}
                size="small"
                menuOpen={showCollapseList}
                onClick={() => { setCollapsePos(posBelow(collapseWrapRef.current)); setShowCollapseList((v) => !v); setShowUndoList(false); }}
              />
              {showCollapseList && collapsePos && createPortal(
                <div className="ribbon-undo-dropdown" ref={collapseMenuRef} role="menu" tabIndex={-1} aria-label={t('home.collapseTo')} onKeyDown={onCollapseMenuKeyDown} style={{ position: 'fixed', top: collapsePos.top, left: collapsePos.left }}>
                  <div className="ribbon-undo-dropdown-header" aria-hidden="true">{t('home.collapseTo')}</div>
                  {([
                    ['chapter', t('home.collapseChapters')],
                    ['paragraph', t('home.collapseParagraphs')],
                    ['item', t('home.collapseBudgetPosts')],
                    ['controlItem', t('home.collapseMonitorPosts')],
                    ['all', t('home.expandAll')],
                  ] as const).map(([level, label]) => (
                    <button
                      key={level}
                      className="ribbon-undo-dropdown-item"
                      role="menuitem"
                      onClick={() => { void runCommand('row.collapseTo', { level }); setShowCollapseList(false); }}
                    >
                      {label}
                    </button>
                  ))}
                  {/* Meetregels (#96): apart van de rijen, de middelen blijven staan. */}
                  {([
                    [true, t('home.collapseMeasurementLines')],
                    [false, t('home.expandMeasurementLines')],
                  ] as const).map(([fold, label]) => (
                    <button
                      key={String(fold)}
                      className="ribbon-undo-dropdown-item"
                      role="menuitem"
                      onClick={() => { void runCommand('row.setMeasurementLinesCollapsed', { on: fold }); setShowCollapseList(false); }}
                    >
                      {label}
                    </button>
                  ))}
                </div>,
                getPortalTarget()
              )}
            </div>
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('home.changesGroup')}>
          <RibbonButton helpId="home.trackChanges"
            icon={trackChangesIcon}
            label={t('home.trackChanges')}
            title={trackingOn
              ? t('home.trackChangesOnTitle')
              : t('home.trackChangesOffTitle')}
            active={trackingOn}
            onClick={() => void runCommand('changes.setTracking', { on: !trackingOn })}
          />
          <RibbonButtonStack>
            <RibbonButton helpId="home.clearMarks"
              icon={clearMarksIcon}
              label={t('home.clearMarks')}
              size="small"
              title={t('home.clearMarksTitle')}
              disabled={!trackingOn}
              onClick={() => void runCommand('changes.clear')}
            />
            <RibbonButton helpId="home.wholeRow"
              icon={rowHighlightIcon}
              label={t('home.wholeRow')}
              size="small"
              title={t('home.wholeRowTitle')}
              active={changeDisplayMode === 'row'}
              onClick={() => void runCommand('changes.setDisplay', { mode: 'row' })}
            />
            <RibbonButton helpId="home.cellOnly"
              icon={cellHighlightIcon}
              label={t('home.cellOnly')}
              size="small"
              title={t('home.cellOnlyTitle')}
              active={changeDisplayMode === 'cell'}
              onClick={() => void runCommand('changes.setDisplay', { mode: 'cell' })}
            />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('home.projectGroup')}>
          <RibbonButton helpId="home.projectData"
            icon={companyIcon}
            label={t('home.projectData')}
            title={t('home.projectDataTitle')}
            onClick={() => setShowProject(true)}
          />
          <RibbonButton helpId="home.variants"
            icon={branchIcon}
            label={t('home.variants')}
            title={branchesOn ? t('home.variantsOnTitle') : t('home.variantsOffTitle')}
            active={branchesOn}
            onClick={() => void runCommand('variant.setEnabled', { on: !branchesOn }, t('home.variants'))}
          />
          <RibbonButton helpId="home.optionSet"
            icon={optionSetIcon}
            label={t('home.optionSet')}
            title={t('home.optionSetTitle')}
            onClick={handleCreateOptieSet}
          />
        </RibbonGroup>

        <RibbonGroup label={t('home.helpGroup')}>
          <RibbonButton helpId="home.tutorials"
            icon={tutorialsIcon}
            label={t('home.tutorials')}
            title={t('home.tutorialsTitle')}
            onClick={() => requestHelp(TUTORIALS_TOPIC)}
          />
        </RibbonGroup>

        {hasExcelLinks && (
          <RibbonGroup label={t('home.excelGroup')}>
            <RibbonButton helpId="home.updateExcel" icon={exportIcon} label={t('home.updateExcel')} onClick={handleUpdateExcel} />
          </RibbonGroup>
        )}

      </div>

      <Modal open={showProject} onClose={() => setShowProject(false)} title={t('home.projectData')} className="project-data-dialog" helpTopic="settings">
        <ProjectInfoSettings />
      </Modal>

      <Modal open={showPriceDialog} onClose={() => setShowPriceDialog(false)} title={t('home.priceDialogTitle')} className="rapport-props-dialog">
        <div className="rapport-props">
          <label className="rapport-props-row" htmlFor={pricePctId} title={t('home.percentageHelp')}>
            <span>
              <strong>{t('home.percentage')}</strong>
            </span>
          </label>
          <div className="price-scale-row">
            <input
              type="number"
              id={pricePctId}
              title={t('home.percentageHelp')}
              step="0.1"
              value={pricePct}
              autoFocus
              onChange={(e) => setPricePct(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleScalePrices(); }}
              className="price-scale-input"
            />
            <span className="price-scale-pct">%</span>
            <button className="cmd-btn cmd-btn-primary" title={t('home.percentageHelp')} disabled={!validPercentage} onClick={handleScalePrices}>{t('home.apply')}</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

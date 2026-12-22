import type { CostItem } from "@/types/costModel";
import { selectedGridItems } from '@/services/grid/selectedItems';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { MEASUREMENT_VIEWS } from '@/components/grid/MeasurementLinesBlock';
import { canHaveMeasurementLines, newMeasurementLine } from '@/services/measurement/measurementLines';
import { uiText } from '@/i18n/uiText';
import { getPortalTarget } from '@/lib/hostRoot';
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard';
import { useState, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import Modal from "../common/Modal";
import { ProjectInfoSettings } from "../report/ProjectInfoSettings";
import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import RibbonButtonStack from "./RibbonButtonStack";
import { helpProps } from "./ribbonCommands";
import { clipboardIcon, cutIcon, copyIcon, undoIcon, redoIcon, addChapterIcon, addBegrotingspostIcon, addBewakingspostIcon, addRegelIcon, addTekstregelIcon, addWitregelIcon, addMeasurementLineIcon, deleteIcon, companyIcon, percentIcon, libraryIcon, quantityIcon, resourceTypeIcon, collapseIcon, viewSimpleIcon, viewStIcon, viewWpCalcIcon, exportIcon, trackChangesIcon, clearMarksIcon, rowHighlightIcon, cellHighlightIcon, branchIcon, optionSetIcon, tutorialsIcon } from "./icons";
import { requestHelp, TUTORIALS_TOPIC } from "@/help/helpNavigation";
import { useAppStore, useAppStoreFields } from "../../state/appStore";
import { updateAllExcelLinks } from "../../services/excel/excelLinkService";
import { effectiveTarieven, recalculateItems } from "@/services/calculation/calculator";

export default function HomeTab() {
  const { t } = useTranslation("ribbon");
  const { t: tCommon } = useTranslation("common");
  const { t: tGrid } = useTranslation("grid");
  const {
    canUndo, canRedo, undo, redo, setItems, undoStack,
    activeItemId, copyItems, cutItems, pasteItems, clipboardItems,
    addItem, addChapter, moveItems, addBewakingspost, addTekstregel, addWitregel, insertRegelBelow, deleteItems, items, pushHistory,
    collapseToLevel, scaleAllPrices,
    showHoeveelheid, toggleHoeveelheid, showSoort, toggleSoort,
    gridView, setGridView,
    schedule, toggleChangeTracking, clearChangeMarks, setChangeDisplayMode,
    toggleBranchesEnabled,
    setMeasurementLines, toggleCollapse, toggleMeasurementLines, setAllMeasurementLinesCollapsed,
  } = useAppStoreFields(
    'canUndo', 'canRedo', 'undo', 'redo', 'setItems', 'undoStack', 'activeItemId', 'copyItems',
    'cutItems', 'pasteItems', 'clipboardItems', 'addItem', 'addChapter', 'moveItems', 'addBewakingspost',
    'addTekstregel', 'addWitregel', 'insertRegelBelow', 'deleteItems', 'items', 'pushHistory',
    'collapseToLevel', 'scaleAllPrices', 'showHoeveelheid', 'toggleHoeveelheid', 'showSoort',
    'toggleSoort', 'gridView', 'setGridView', 'schedule', 'toggleChangeTracking', 'clearChangeMarks',
    'setChangeDisplayMode', 'toggleBranchesEnabled', 'setMeasurementLines', 'toggleCollapse',
    'toggleMeasurementLines', 'setAllMeasurementLinesCollapsed',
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
    const st = useAppStore.getState();
    if (!st.schedule.branchesEnabled) st.toggleBranchesEnabled(); // schakelt in + maakt 'main'
    const branches = useAppStore.getState().schedule.branches ?? [];
    const n = branches.filter(b => b.parentId === 'main').length + 1;
    // Names follow the UI language (they used to be Dutch in every language).
    const setId = st.addBranch(t('home.optionSetName', { n }), 'main');
    st.addBranch(t('home.optionName', { letter: 'A' }), setId);
    st.addBranch(t('home.optionName', { letter: 'B' }), setId);
  };

  const handleUndo = () => {
    const restored = undo();
    if (restored) setItems(restored);
  };

  const handleRedo = () => {
    const restored = redo();
    if (restored) setItems(restored);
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
    pushHistory(items, t('home.pricesHistory', { pct: `${pct > 0 ? '+' : ''}${pct}` }));
    scaleAllPrices(1 + pct / 100);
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
    for (let i = 0; i < n; i++) {
      const restored = undo();
      if (!restored) break;
      setItems(restored);
    }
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
  const canAddMonitor = (() => {
    let current = activeItem ?? undefined; const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id); if (current.rowType === 'begrotingspost') return true;
      current = items.find(item => item.id === current?.parentId);
    }
    return false;
  })();
  const percentage = Number(pricePct.trim().replace(',', '.'));
  const validPercentage = !!pricePct.trim() && Number.isFinite(percentage) && percentage !== 0 && percentage > -100;

  /** Het item zelf of de dichtstbijzijnde voorouder die aan `stop` voldoet;
   *  anders de bovenste voorouder (op het hoogste niveau). */
  const ancestorWhere = (start: CostItem, stop: (it: CostItem) => boolean): { match?: CostItem; root: CostItem } => {
    let current: CostItem | undefined = start; let root = start; const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      if (stop(current)) return { match: current, root: current };
      root = current;
      current = items.find(i => i.id === current?.parentId);
    }
    return { root };
  };

  const handleAddChapter = () => {
    pushHistory(items, tCommon('newChapter'));
    // Naast het hoofdstuk waar de cursor in staat, direct na dat hoofdstuk. Op
    // een regel of post maakte dit eerder een hoofdstuk bínnen die post (knownbug 33).
    if (!activeItem) { addChapter(null); return; }
    const { match, root } = ancestorWhere(activeItem, it => it.rowType === 'chapter');
    const anchor = match ?? root;
    addChapter(anchor.parentId ?? null, anchor.id);
  };

  const handleAddBegrotingspost = () => {
    pushHistory(items, tCommon('newBudgetPost'));
    // Op een hoofdstuk: achteraan in dat hoofdstuk. Anders direct na de post
    // (of het item) waar de cursor in staat, onder hetzelfde hoofdstuk. Eerder
    // ging de rijnummer van de tabel door als positie onder de zusters (knownbug 32).
    if (!activeItem) { addItem(null); return; }
    if (activeItem.rowType === 'chapter') {
      const lastChild = items
        .filter(i => i.parentId === activeItem.id)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .pop();
      const newId = addItem(activeItem.id);
      moveItems([newId], lastChild?.id ?? activeItem.id, lastChild ? 'after' : 'inside');
      return;
    }
    // Omhoog tot het item direct onder een hoofdstuk (of op het hoogste niveau).
    const { match } = ancestorWhere(activeItem, it => {
      const parent = items.find(p => p.id === it.parentId);
      return !parent || parent.rowType === 'chapter';
    });
    const anchor = match ?? activeItem;
    const newId = addItem(anchor.parentId ?? null);
    moveItems([newId], anchor.id, 'after');
  };

  const handleAddBewakingspost = () => {
    if (!activeItem) return;
    // Find the nearest begrotingspost: either the active item itself, or walk up
    let parentId = '';
    if (activeItem.rowType === 'begrotingspost') {
      parentId = activeItem.id;
    } else {
      let current = activeItem;
      while (current) {
        if (current.rowType === 'begrotingspost') { parentId = current.id; break; }
        const parent = items.find((i) => i.id === current.parentId);
        if (!parent) break;
        current = parent;
      }
    }
    if (!parentId) return;
    pushHistory(items, tCommon('newMonitorPost'));
    addBewakingspost(parentId, activeItem.id);
  };

  // Gedeelde actie met de +-knop bij de rij (insertRegelBelow in de store):
  // voegt een rekenregel toe direct onder het actieve item.
  const handleAddRegel = () => {
    pushHistory(items, tCommon('newCalculationRule'));
    insertRegelBelow(activeItemId ?? null);
  };

  const handleAddTekstregel = () => {
    if (!activeItem) return;
    // Tekstregel can go under bewakingspost, begrotingspost, or chapter
    let parentId = '';
    if (activeItem.rowType === 'bewakingspost' || activeItem.rowType === 'begrotingspost' || activeItem.rowType === 'chapter') {
      parentId = activeItem.id;
    } else {
      // Walk up to find nearest container
      let current = activeItem;
      while (current) {
        if (current.rowType === 'bewakingspost' || current.rowType === 'begrotingspost' || current.rowType === 'chapter') {
          parentId = current.id;
          break;
        }
        const parent = items.find((i) => i.id === current.parentId);
        if (!parent) break;
        current = parent;
      }
    }
    if (!parentId) return;
    pushHistory(items, tCommon('newTextLine'));
    addTekstregel(parentId, activeItem.id);
  };

  const handleAddWitregel = () => {
    if (!activeItem) return;
    // Witregel can go anywhere in the hierarchy
    const parentId = activeItem.parentId;
    pushHistory(items, tCommon('newBlankLine'));
    addWitregel(parentId, activeItem.id);
  };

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
    if (!post.measurementLines?.length && (post.excelLink || post.quantityLink)
      && !window.confirm(tGrid('measurement.dropLinkConfirm'))) return;
    pushHistory(items, tGrid('undo.measurementLines'));
    const existing = post.measurementLines ?? [];
    const qty = post.quantity ?? 0;
    const line = existing.length > 0
      ? newMeasurementLine()
      : newMeasurementLine(qty !== 0 ? { count: qty } : {});
    setMeasurementLines(post.id, [...existing, line]);
    if (post.isCollapsed) toggleCollapse(post.id);
    if (post.measurementLinesCollapsed) toggleMeasurementLines(post.id);
    // Cursor in de nieuwe regel, zodra die getekend is.
    const focus = (tries: number) => requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-ml="${post.id}:${line.id}:description"]`);
      if (el) { el.focus(); el.select(); } else if (tries > 0) focus(tries - 1);
    });
    focus(5);
  };

  const handleDelete = () => {
    if (!selectedItems.length) return;
    pushHistory(items, tCommon('delete'));
    deleteItems(selectedItems.map((item) => item.id));
  };

  const hasExcelLinks = items.some(i => !!i.excelLink);

  const handleUpdateExcel = async () => {
    pushHistory(items, t('home.updateExcel'));
    const documentId = useAppStore.getState().activeDocumentId;
    const { updatedItems, updateCount, errors } = await updateAllExcelLinks(items);
    // Alleen de nieuwe hoeveelheden toepassen op de huidige stand: wat tijdens
    // een trage verversing is gewijzigd, blijft staan (knownbug 84).
    const quantities = new Map(updatedItems.filter((u, i) => u !== items[i]).map((u) => [u.id, u.quantity]));
    const withQuantities = (list: CostItem[]) => list.map((i) => (quantities.has(i.id) ? { ...i, quantity: quantities.get(i.id)! } : i));
    const now = useAppStore.getState();
    const doc = now.documents.find((d) => d.id === documentId);
    if (quantities.size > 0 && now.activeDocumentId === documentId) {
      setItems(withQuantities(now.items));
    } else if (quantities.size > 0 && doc) {
      // Intussen naar een ander tabblad gegaan: het eigen document bijwerken.
      now.updateDocument(documentId, { isModified: true, items: recalculateItems(withQuantities(doc.items), effectiveTarieven(doc.schedule), doc.schedule.priceRounding, doc.schedule.measurementDecimals) });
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
            <RibbonButton helpId="home.chapter" icon={addChapterIcon} label={t('home.chapter')} size="small" onClick={handleAddChapter} />
            <RibbonButton helpId="home.budgetPost" icon={addBegrotingspostIcon} label={t('home.budgetPost')} size="small" onClick={handleAddBegrotingspost} />
            <RibbonButton helpId="home.monitorPost" icon={addBewakingspostIcon} label={t('home.monitorPost')} size="small" onClick={handleAddBewakingspost} disabled={!canAddMonitor} />
          </RibbonButtonStack>
          <RibbonButtonStack>
            <RibbonButton helpId="home.calculationRule" icon={addRegelIcon} label={t('home.calculationRule')} size="small" onClick={handleAddRegel} />
            <RibbonButton helpId="home.textLine" icon={addTekstregelIcon} label={t('home.textLine')} size="small" onClick={handleAddTekstregel} disabled={!activeItem} />
            <RibbonButton helpId="home.blankLine" icon={addWitregelIcon} label={t('home.blankLine')} size="small" onClick={handleAddWitregel} disabled={!activeItem} />
          </RibbonButtonStack>
          <RibbonButtonStack>
            <RibbonButton helpId="home.addRegelDirect"
              icon={addRegelIcon}
              label={t('home.addRegelDirect')}
              title={t('home.addRegelDirectTitle')}
              size="small"
              onClick={handleAddRegel}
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
          <RibbonButton helpId="home.paste" icon={clipboardIcon} label={t("home.paste")} onClick={() => pasteItems()} disabled={clipboardItems.length === 0} />
          <RibbonButtonStack>
            <RibbonButton helpId="home.cut" icon={cutIcon} label={t("home.cut")} size="small" disabled={!selectedItems.length} onClick={() => cutItems(selectedItems)} />
            <RibbonButton helpId="home.copy" icon={copyIcon} label={t("home.copy")} size="small" disabled={!selectedItems.length} onClick={() => copyItems(selectedItems)} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={uiText("pricing.title", "Prices")}>
          <RibbonButton helpId="home.priceLibrary" icon={libraryIcon} label={uiText("pricing.library", "Price library")} onClick={() => {
            const parent = activeItem && ['chapter', 'begrotingspost', 'bewakingspost'].includes(activeItem.rowType) ? activeItem.id : activeItem?.parentId ?? null;
            useAppStore.getState().openResourcePicker(parent);
          }} />
          <RibbonButton helpId="home.costRecipe" icon={optionSetIcon} label={t('home.costRecipe')} title={t('home.costRecipeTitle')}
            onClick={() => useAppStore.getState().openDialog('costRecipe')} />
          <RibbonButton helpId="home.pricesPct"
            icon={percentIcon}
            label={t('home.pricesPct')}
            title={t('home.pricesPctTitle')}
            onClick={() => { setPricePct('10'); setShowPriceDialog(true); }}
          />
        </RibbonGroup>
        <RibbonGroup label={t("home.history")}>
          <RibbonButtonStack>
            <div className="ribbon-undo-dropdown-wrap">
              <RibbonButton helpId="home.undo" icon={undoIcon} label={t("home.undo")} size="small" onClick={handleUndo} disabled={!canUndo()} />
              <button
                className="ribbon-undo-dropdown-toggle"
                {...helpProps('home.undoList')}
                title={t('home.undoMultipleTitle')}
                aria-label={t('home.undoMultipleTitle')}
                aria-haspopup="menu"
                aria-expanded={showUndoList}
                disabled={!canUndo()}
                onClick={(e) => { setUndoPos(posBelow(e.currentTarget as HTMLElement)); setShowUndoList((v) => !v); setShowCollapseList(false); }}
              >▾</button>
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
            <RibbonButton helpId="home.redo" icon={redoIcon} label={t("home.redo")} size="small" onClick={handleRedo} disabled={!canRedo()} />
          </RibbonButtonStack>
        </RibbonGroup>

        <RibbonGroup label={t('home.display')}>
          <RibbonButtonStack>
            <RibbonButton helpId="home.viewUi1"
              icon={viewStIcon}
              label={t('home.viewUi1')}
              size="small"
              onClick={() => setGridView('st')}
              active={gridView === 'st'}
            />
            <RibbonButton helpId="home.viewUi2"
              icon={viewWpCalcIcon}
              label={t('home.viewUi2')}
              size="small"
              onClick={() => setGridView('wpcalc')}
              active={gridView === 'wpcalc'}
            />
            <RibbonButton helpId="home.viewUi3"
              icon={viewSimpleIcon}
              label={t('home.viewUi3', 'UI-3')}
              size="small"
              onClick={() => setGridView('simple')}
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
                    ['hoofdstuk', t('home.collapseChapters')],
                    ['paragraaf', t('home.collapseParagraphs')],
                    ['begrotingspost', t('home.collapseBudgetPosts')],
                    ['bewakingspost', t('home.collapseMonitorPosts')],
                    ['alles', t('home.expandAll')],
                  ] as const).map(([niveau, label]) => (
                    <button
                      key={niveau}
                      className="ribbon-undo-dropdown-item"
                      role="menuitem"
                      onClick={() => { collapseToLevel(niveau); setShowCollapseList(false); }}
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
                      onClick={() => { setAllMeasurementLinesCollapsed(fold); setShowCollapseList(false); }}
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
            onClick={toggleChangeTracking}
          />
          <RibbonButtonStack>
            <RibbonButton helpId="home.clearMarks"
              icon={clearMarksIcon}
              label={t('home.clearMarks')}
              size="small"
              title={t('home.clearMarksTitle')}
              disabled={!trackingOn}
              onClick={clearChangeMarks}
            />
            <RibbonButton helpId="home.wholeRow"
              icon={rowHighlightIcon}
              label={t('home.wholeRow')}
              size="small"
              title={t('home.wholeRowTitle')}
              active={changeDisplayMode === 'row'}
              onClick={() => setChangeDisplayMode('row')}
            />
            <RibbonButton helpId="home.cellOnly"
              icon={cellHighlightIcon}
              label={t('home.cellOnly')}
              size="small"
              title={t('home.cellOnlyTitle')}
              active={changeDisplayMode === 'cell'}
              onClick={() => setChangeDisplayMode('cell')}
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
            onClick={toggleBranchesEnabled}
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

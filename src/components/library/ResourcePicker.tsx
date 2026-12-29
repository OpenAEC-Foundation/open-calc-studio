import { uiText } from '@/i18n/uiText';
import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import type { ResourceLibraryItem, ResourceType } from '@/types/costModel';
import { formatCurrency, formatCurrencyKeepZero, formatMoneyKeepZero } from '@/utils/formatting';
import { confirmDialog } from '@/utils/confirmDialog';
import { formatUnit } from '@/i18n/formatUnit';
import { capturePriceOrigin } from '@/services/pricing/priceUpdates';
import { activeLibrariesOf, assignedCountryLibrary, COUNTRY_LIBRARY, ENGLISH_LIBRARY, hasPriceLibrary, isBuiltInLibraryItem, libraryOfCountry, priceCountryOf } from '@/services/pricing/priceLibraries';
import { activateOwnLibrary } from '@/services/pricing/choosePriceCountry';
import { clearOwnPrice, isOwnArticle, loadOwnPrices, OWN_ARTICLES_ID, ownPricesLoadError, removeOwnArticle, setOwnPrice } from '@/services/pricing/ownPrices';
import { OwnArticleDialog } from './OwnArticleDialog';
import { OwnPriceField, type OwnPriceChange } from './OwnPriceField';
import { libraryChoiceName, PriceLibraryPanel, useOwnLibraries, type PanelMessage } from './PriceLibraryPanel';
import { Banner } from './Banner';
import { useDescriptionWidth } from './useDescriptionWidth';
import { resourceTarget } from '@/services/pricing/resourceTarget';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { HelpLink } from '@/components/common/HelpLink';
import '../panels/panels.css';

/** From this many resources on, only the rows in view are drawn: an own library can have tens of thousands. */
const LONG_LIST = 300;
/** Height of a row in a long list, and how many rows to draw above and below what is in view. */
const ROW_HEIGHT = 34;
const EXTRA_ROWS = 15;

const RESOURCE_TYPE_COLORS: Record<ResourceType, string> = {
  arbeid: '#3b82f6',
  materieel: '#f59e0b',
  materiaal: '#10b981',
  onderaannemer: '#8b5cf6',
  overig: '#6b7280',
};

/** Place, size and sidebar width of the window, kept while the app runs (#161). */
let lastOffset = { x: 0, y: 0 };
let lastSize: { width: number; height: number } | null = null;
const DEFAULT_SIDE_WIDTH = 260;
let lastSideWidth = DEFAULT_SIDE_WIDTH;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Hover text of a price: what a click does, or for an own price what the library says. */
function priceTitle(item: ResourceLibraryItem): string | undefined {
  if (item.unitSupported === false) return undefined;
  if (!item.libraryPrice) return uiText('pricing.ownPriceHint', 'Click to enter your own price. Leave it empty to go back to the library price.');
  const { price, currency } = item.libraryPrice;
  if (price === null) return uiText('pricing.ownPriceNoLibrary', 'The library has no price for this resource.');
  return uiText('pricing.ownPriceLibrary', 'Library price: {{price}}', { price: currency ? formatMoneyKeepZero(price, currency) : formatCurrencyKeepZero(price) });
}

export const ResourcePicker: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    resourceLibrary,
    resourcePickerOpen,
    resourcePickerParentId,
    closeResourcePicker,
    addRegel,
    items,
    pushHistory,
  } = useAppStoreFields(
    'resourceLibrary', 'resourcePickerOpen', 'resourcePickerParentId', 'closeResourcePicker', 'addRegel',
    'items', 'pushHistory',
  );

  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState<PanelMessage>(null);
  /** Country whose library note was closed; it comes back for another country or when the dialog opens again. */
  const [closedNote, setClosedNote] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  // Price libraries of the active estimate (issues #93, #104).
  const country = useAppStore(s => priceCountryOf(s.schedule));
  const countryOn = useAppStore(s => activeLibrariesOf(s.schedule).includes(COUNTRY_LIBRARY));
  const ownLibraries = useOwnLibraries();
  /** Library name of an article, shown on each row when the list mixes libraries. */
  const libraryOf = useMemo(() => {
    const names = new Map(ownLibraries.map(l => [l.id, l.name]));
    const countryLabel = libraryChoiceName(libraryOfCountry(country), i18n.language);
    return (item: ResourceLibraryItem): string | undefined =>
      item.catalogueId === undefined ? undefined : isBuiltInLibraryItem(item) ? countryLabel : names.get(item.catalogueId);
  }, [ownLibraries, country, i18n.language]);
  const showLibrary = useMemo(
    () => resourcePickerOpen && new Set(resourceLibrary.map(i => libraryOf(i) ?? '')).size > 1,
    [resourcePickerOpen, resourceLibrary, libraryOf],
  );
  const resetList = useCallback(() => { setSelectedCategory(null); setSelectedIndex(0); }, []);
  const listRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  /** The rows in view, for a long list. */
  const [inView, setInView] = useState({ first: 0, count: 30 });
  const measureView = useCallback(() => {
    const list = listRef.current, rows = rowsRef.current;
    if (!list || !rows) return;
    // In steps of five rows, so not every scroll event draws again.
    const first = Math.max(0, Math.floor((list.scrollTop - rows.offsetTop + list.offsetTop) / ROW_HEIGHT / 5) * 5);
    const count = Math.ceil((list.clientHeight || 900) / ROW_HEIGHT) + 5;
    setInView(old => (old.first === first && old.count === count ? old : { first, count }));
  }, []);
  const dialogRef = useRef<HTMLDivElement>(null);
  const estimateCurrency = useAppStore(s => s.schedule.currency);
  /** Article whose price is a text field now. The ref is ahead of the state: leaving a field that is already gone must save nothing. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = useRef<{ id: string; invalid: boolean } | null>(null);
  /** The price being stored; false when that failed. Adding the resource waits for it. */
  const saving = useRef<Promise<boolean> | null>(null);
  const [addingArticle, setAddingArticle] = useState(false);
  /** A new own article, to select as soon as it is in the list. */
  const [selectId, setSelectId] = useState<string | null>(null);
  const editPrice = (item: ResourceLibraryItem) => {
    if (item.unitSupported === false || editing.current?.id === item.id) return;
    editing.current = { id: item.id, invalid: false };
    setEditingId(item.id);
  };
  const stopEditing = () => { editing.current = null; setEditingId(null); };
  // Tab stays in the dialog, Escape closes it, focus returns to where it came from.
  // With a price field open, Escape only closes that field.
  useDialogFocus(dialogRef, resourcePickerOpen, () => {
    if (!editing.current) return closeResourcePicker();
    stopEditing();
    searchRef.current?.focus();
  });

  // Move the window by dragging its title bar (#161). The title bar never
  // leaves the screen, so the window can always be caught again.
  const downInside = useRef(false);
  const [offset, setOffset] = useState(lastOffset);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input, select, a')) return;
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const maxX = window.innerWidth / 2, maxY = window.innerHeight / 2 - 30;
    const next = { x: Math.max(-maxX, Math.min(maxX, d.ox + e.clientX - d.x)), y: Math.max(-maxY, Math.min(maxY, d.oy + e.clientY - d.y)) };
    lastOffset = next;
    setOffset(next);
  };
  const endDrag = () => { drag.current = null; };

  // Width of the left column (libraries and categories), set with the divider.
  const [sideWidth, setSideWidth] = useState(lastSideWidth);
  const sideDrag = useRef<{ x: number; w: number } | null>(null);
  const [sideDragging, setSideDragging] = useState(false);
  const setSide = (w: number) => { lastSideWidth = w; setSideWidth(w); };
  const startSide = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    sideDrag.current = { x: e.clientX, w: sideWidth };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setSideDragging(true);
    e.preventDefault();
  };
  const moveSide = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = sideDrag.current;
    if (!d) return;
    const max = Math.max(200, (dialogRef.current?.offsetWidth || 980) - 320);
    setSide(Math.round(Math.max(180, Math.min(max, d.w + e.clientX - d.x))));
  };
  const endSide = () => { sideDrag.current = null; setSideDragging(false); };
  /** Arrow keys on the divider, for keyboard users. */
  const sideKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const max = Math.max(200, (dialogRef.current?.offsetWidth || 980) - 320);
    setSide(Math.max(180, Math.min(max, sideWidth + (e.key === 'ArrowLeft' ? -20 : 20))));
  };
  // The size the user dragged the window to (CSS resize), for the next time it opens.
  useEffect(() => {
    const el = dialogRef.current;
    if (!resourcePickerOpen || !el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (el.style.width || el.style.height) lastSize = { width: el.offsetWidth, height: el.offsetHeight };
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [resourcePickerOpen]);

  // Focus search input on open; a notice from where it was opened (an
  // imported price library) shows as the panel message.
  useEffect(() => {
    if (resourcePickerOpen) {
      const notice = useAppStore.getState().resourcePickerNotice;
      setMessage(notice ? { text: notice, kind: 'info' } : null);
      setError('');
      setClosedNote(null);
      setSearch('');
      setSelectedCategory(null);
      setSelectedIndex(0);
      stopEditing();
      setAddingArticle(false);
      setSelectId(null);
      if (ownPricesLoadError() !== null) void loadOwnPrices();
      setTimeout(() => searchRef.current?.focus(), 50);
    }
  }, [resourcePickerOpen]);

  // Unique categories with their counts
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of resourceLibrary) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    return Array.from(counts).sort(([a], [b]) => a.localeCompare(b));
  }, [resourceLibrary]);

  // Filter items
  const filtered = useMemo(() => {
    let list = resourceLibrary;
    if (selectedCategory !== null) {
      list = list.filter(i => i.category === selectedCategory);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase(); // spaties eromheen tellen niet (knownbug 195)
      list = list.filter(i =>
        i.description.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
      );
    }
    return list;
  }, [resourceLibrary, selectedCategory, search]);

  // Clamp selected index
  useEffect(() => {
    if (selectedIndex >= filtered.length) {
      setSelectedIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIndex]);

  // Scroll selected item into view. It is always drawn, also in a long list.
  useEffect(() => {
    if (listRef.current) {
      const row = listRef.current.querySelector(`[data-index="${selectedIndex}"]`);
      row?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  // Select the article that was just added, once the list has it.
  useEffect(() => {
    if (selectId === null) return;
    const index = filtered.findIndex(i => i.id === selectId);
    if (index === -1) return;
    setSelectId(null);
    setSelectedIndex(index);
    // Same place as the row that was selected: the effect above does not run then.
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectId, filtered]);

  // An open price field ends with its row: it must not take the focus back when a search shows the row again.
  useEffect(() => {
    if (editingId !== null && !filtered.some(i => i.id === editingId)) stopEditing();
  }, [editingId, filtered]);

  // Another list, or a list of another height: other rows are in view.
  const longList = filtered.length > LONG_LIST;
  useLayoutEffect(() => {
    if (!resourcePickerOpen || !longList) return;
    measureView();
    if (!listRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureView);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [resourcePickerOpen, longList, filtered, measureView]);
  const drawnRows = useMemo(() => {
    if (!longList) return filtered.map((_, idx) => idx);
    const end = Math.min(filtered.length, inView.first + inView.count + EXTRA_ROWS);
    // A shorter list than before: the browser has not scrolled back yet.
    const start = Math.max(0, Math.min(inView.first - EXTRA_ROWS, filtered.length - inView.count - EXTRA_ROWS));
    const rows = Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
    // The selected row stays, also out of view: the search field points to it (aria-activedescendant).
    if (selectedIndex < start) rows.unshift(selectedIndex);
    else if (selectedIndex >= end && selectedIndex < filtered.length) rows.push(selectedIndex);
    return rows;
  }, [longList, filtered, inView, selectedIndex]);

  // Where a resource goes: the post of the selected row, else the last post.
  const target = useMemo(() => resourceTarget(items, resourcePickerParentId), [items, resourcePickerParentId]);

  const handleSelect = useCallback((item: ResourceLibraryItem) => {
    if (item.unitSupported === false) return;
    let priceOrigin;
    try { priceOrigin = item.defaultUnitPrice === null ? undefined : capturePriceOrigin(item, useAppStore.getState().schedule.currency); }
    catch (e) { setError(String(e)); return; }

    pushHistory(items, t('dialogs:undo.addResource'));
    // No post yet: make one in the selected chapter, or a chapter with a post.
    const store0 = useAppStore.getState();
    const postId = target.post?.id ?? store0.addItem(target.chapterId ?? store0.addChapter(null));
    const newId = addRegel(postId);
    if (newId) {
      // Update the new regel with the library item's data
      const store = useAppStore.getState();
      store.updateItem(newId, 'code', item.code);
      store.updateItem(newId, 'description', item.description);
      store.updateItem(newId, 'unit', item.unit);
      store.updateItem(newId, 'resourceType', item.resourceType);
      store.updateItem(newId, 'resourceLibraryId', item.id);
      // Unit 'uur' makes updateItem pick tariff A with norm 1 on an empty row,
      // which fills laborPrice with the hourly rate. A library article costs
      // exactly its library price: no tariff and no hidden labour on top of
      // it, also when the library has no price (knownbug 190).
      store.updateItem(newId, 'tariefGroep', null);
      store.updateItem(newId, 'laborPrice', null);
      if (item.defaultUnitPrice === null) {
        store.updateItem(newId, 'normUnitPrice', null);
        store.updateItem(newId, 'notes', uiText("pricing.missing", "Price missing: enter a verified price and source."));
      }
      if (item.defaultUnitPrice !== null) {
        store.updateItem(newId, 'normUnitPrice', item.defaultUnitPrice);
        store.updateItem(newId, 'normQuantity', 1);
        store.updateItem(newId, 'normFactor', 1);
        store.updateItem(newId, 'normDivisor', 1);
      }
      useAppStore.setState(s => ({ items: s.items.map(row => row.id === newId ? { ...row, priceOrigin } : row) }));
    }
    closeResourcePicker();
  }, [target, pushHistory, items, addRegel, closeResourcePicker, t]);

  /** Finish the price field: store what was typed, or nothing when it did not change. */
  const finishPrice = (item: ResourceLibraryItem, change: OwnPriceChange, byEnter: boolean) => {
    if (editing.current?.id !== item.id) return;
    stopEditing();
    if (byEnter) searchRef.current?.focus();
    if (change.kind === 'none') return;
    setError('');
    const run = (async () => {
      try {
        if (change.kind === 'set') await setOwnPrice(item.id, estimateCurrency, change.price);
        else await clearOwnPrice(item.id, estimateCurrency);
        return true;
      } catch (e) {
        setError(uiText('pricing.ownPriceFailed', 'The price could not be saved on this computer: {{error}}', { error: messageOf(e) }));
        return false;
      }
    })();
    saving.current = run;
    void run.then(() => { if (saving.current === run) saving.current = null; });
  };

  /** Add the resource with the price that was typed last: not the old one while that is still being stored. */
  const insert = useCallback((item: ResourceLibraryItem) => {
    if (editing.current?.invalid && editing.current.id === item.id) {
      dialogRef.current?.querySelector<HTMLElement>('.rp-price-input')?.focus();
      return;
    }
    if (!saving.current) return handleSelect(item);
    void saving.current.then(ok => {
      const state = useAppStore.getState();
      const current = state.resourceLibrary.find(i => i.id === item.id);
      if (ok && current && state.resourcePickerOpen) handleSelect(current);
    });
  }, [handleSelect]);

  const removeArticle = async (item: ResourceLibraryItem) => {
    if (!await confirmDialog(uiText('pricing.ownArticleRemoveConfirm', 'Remove “{{name}}” from this computer? Rows in estimates keep their price.', { name: item.description || item.code }))) return;
    try {
      await removeOwnArticle(item.id);
      setError('');
    } catch (e) { setError(messageOf(e)); }
    // The button can be gone with the article.
    searchRef.current?.focus();
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // A price field has its own keys.
    if ((e.target as HTMLElement).classList.contains('rp-price-input')) return;
    // Arrows, Enter and Space in the library controls belong to those controls.
    const tag = (e.target as HTMLElement).tagName;
    if ((tag === 'SELECT' || tag === 'BUTTON' || (tag === 'INPUT' && (e.target as HTMLInputElement).type !== 'text')) && e.key !== 'Escape') return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(i => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'F2') {
      e.preventDefault();
      if (filtered[selectedIndex]) editPrice(filtered[selectedIndex]);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        insert(filtered[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      closeResourcePicker();
    }
  }, [filtered, selectedIndex, insert, closeResourcePicker]);

  const { descriptionWidth, resizeHandle } = useDescriptionWidth(listRef);

  if (!resourcePickerOpen) return null;

  const selected = filtered[selectedIndex];
  const countryLabel = libraryChoiceName(country, i18n.language);
  const englishNote = uiText('pricing.englishNote', 'You see the English library: common resources with English names and no prices. Enter your own prices or import a price list.');
  // An own library as the country library (#161) has nothing to warn about.
  const showCountryNote = countryOn && closedNote !== country && assignedCountryLibrary(country) === null;
  const dismissCountryNote = () => setClosedNote(country);

  return (
    <>
    {/* A click on the backdrop closes, but not the one that ends moving or
        resizing the window with the pointer outside it. */}
    <div className="resource-picker-overlay"
      onPointerDown={e => { downInside.current = e.target !== e.currentTarget; }}
      onClick={e => { if (e.target === e.currentTarget && !downInside.current) closeResourcePicker(); downInside.current = false; }}>
      <div ref={dialogRef} tabIndex={-1} className="resource-picker" data-help-topic="price-libraries" role="dialog" aria-modal="true" aria-labelledby="resource-picker-title" onClick={e => e.stopPropagation()} onKeyDown={handleKeyDown}
        style={{ transform: offset.x || offset.y ? `translate(${offset.x}px, ${offset.y}px)` : undefined, ...(lastSize ? { width: lastSize.width, height: lastSize.height } : {}) }}>
        <div className="resource-picker-header" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} title={uiText('pricing.dragToMove', 'Drag to move')}>
          <h2 id="resource-picker-title">{t('chooseResource')}</h2>
          <div className="resource-picker-header-actions">
            <button type="button" className="rp-ghost-btn" onClick={() => { closeResourcePicker(); useAppStore.getState().openDialog('priceUpdates'); }}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v2.8h-2.8" /></svg>
              {uiText('pricing.updates', 'Review price updates')}
            </button>
            <HelpLink topicId="price-libraries" />
            <button type="button" className="resource-picker-close" aria-label={t('close', { defaultValue: 'Close' })} onClick={closeResourcePicker}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M12.78 4.28a.75.75 0 00-1.06-1.06L8 6.94 4.28 3.22a.75.75 0 00-1.06 1.06L6.94 8l-3.72 3.72a.75.75 0 101.06 1.06L8 9.06l3.72 3.72a.75.75 0 101.06-1.06L9.06 8l3.72-3.72z" />
              </svg>
            </button>
          </div>
        </div>

        <div className="resource-picker-body">
          <aside className="resource-picker-side" style={sideWidth !== DEFAULT_SIDE_WIDTH ? { width: sideWidth, minWidth: sideWidth } : undefined}>
            <PriceLibraryPanel onChange={resetList} onMessage={setMessage} />
            <div className="resource-picker-categories">
              <button
                type="button"
                className={`resource-picker-cat${selectedCategory === null ? ' active' : ''}`}
                onClick={resetList}
              >
                <span>{t('allResources', { count: resourceLibrary.length })}</span>
              </button>
              {categories.map(([cat, count]) => (
                <button
                  type="button"
                  key={cat}
                  className={`resource-picker-cat${selectedCategory === cat ? ' active' : ''}`}
                  onClick={() => { setSelectedCategory(cat); setSelectedIndex(0); }}
                  title={cat}
                >
                  <span>{cat || '—'}</span><span className="rp-cat-count">{count}</span>
                </button>
              ))}
            </div>
          </aside>
          <div
            className={`resource-picker-splitter${sideDragging ? ' dragging' : ''}`}
            role="separator" aria-orientation="vertical" tabIndex={0}
            aria-label={uiText('pricing.resizeSide', 'Drag to change the width')}
            aria-valuenow={sideWidth} aria-valuemin={180}
            title={uiText('pricing.resizeSide', 'Drag to change the width')}
            onPointerDown={startSide} onPointerMove={moveSide} onPointerUp={endSide} onPointerCancel={endSide}
            onKeyDown={sideKey}
            onDoubleClick={() => setSide(DEFAULT_SIDE_WIDTH)}
          />

          <div className="resource-picker-main" style={descriptionWidth === null ? undefined : { '--rp-desc-width': `${descriptionWidth}px` } as React.CSSProperties}>
            <div className="resource-picker-search">
              <svg className="rp-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-label={t('searchResource')}
                aria-controls="resource-picker-listbox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-activedescendant={filtered[selectedIndex] ? `resource-picker-option-${selectedIndex}` : undefined}
                placeholder={t('searchResource')}
                value={search}
                onChange={e => { setSearch(e.target.value); setSelectedIndex(0); }}
              />
            </div>
            {(error || message || showCountryNote) && (
              <div className="rp-banners">
                {error && <Banner kind="error" role="alert" onClose={() => setError('')}>{error}</Banner>}
                {message && <Banner kind={message.kind} role={message.kind === 'error' ? 'alert' : 'status'} onClose={() => setMessage(null)}>{message.text}</Banner>}
                {showCountryNote && (country === ENGLISH_LIBRARY
                  ? <Banner kind="note" onClose={dismissCountryNote}>{englishNote}</Banner>
                  : hasPriceLibrary(country)
                  ? <Banner kind="note" onClose={dismissCountryNote}>{uiText('pricing.notice', 'Starter library: {{country}}. Check prices and reference dates before estimating. A missing price is not treated as verified.', { country: countryLabel })}</Banner>
                  : <Banner kind="warn" role="status" className="resource-picker-no-library" onClose={dismissCountryNote}>{uiText('pricing.noLibrary', 'There is no price library for this country yet ({{country}}). Resources you imported or added stay available.', { country: countryLabel })}{' '}{englishNote}</Banner>)}
              </div>
            )}

            <div className="resource-picker-list" ref={listRef} onScroll={longList ? measureView : undefined} id="resource-picker-listbox" role="listbox" aria-label={t('chooseResource')}>
              <div className="resource-picker-list-header" aria-hidden="true">
                <span className="rp-col-code">{t('code')}</span>
                <span className="rp-col-desc">
                  {t('description')}
                  <span className="rp-col-resize" {...resizeHandle} />
                </span>
                <span className="rp-col-type">{t('type')}</span>
                <span className="rp-col-unit">{t('unit')}</span>
                <span className="rp-col-price">{t('price')}</span>
              </div>
              {filtered.length === 0 && (
                <div className="resource-picker-empty">{t('noResourcesFound')}</div>
              )}
              <div ref={rowsRef} role="presentation" style={longList ? { position: 'relative', height: filtered.length * ROW_HEIGHT } : undefined}>
              {drawnRows.map(idx => {
                const item = filtered[idx];
                const library = showLibrary ? libraryOf(item) : undefined;
                return (
                  <div
                    key={item.id}
                    id={`resource-picker-option-${idx}`}
                    role="option"
                    aria-selected={idx === selectedIndex}
                    aria-setsize={longList ? filtered.length : undefined}
                    aria-posinset={longList ? idx + 1 : undefined}
                    style={longList ? { position: 'absolute', top: idx * ROW_HEIGHT, insetInline: 0, height: ROW_HEIGHT, boxSizing: 'border-box' } : undefined}
                    aria-disabled={item.unitSupported === false || undefined}
                    data-index={idx}
                    data-resource-id={item.id}
                    className={`resource-picker-row${idx === selectedIndex ? ' selected' : ''}${item.unitSupported === false ? ' blocked' : ''}`}
                    onClick={() => setSelectedIndex(idx)}
                    onDoubleClick={() => insert(item)}
                  >
                    <span className="rp-col-code" title={item.code}>{item.code}</span>
                    <span className="rp-col-desc" title={library ? `${item.description} · ${library}` : item.description}>
                      <span className="rp-desc-text">{item.description}</span>
                      {library && <span className="rp-lib-badge">{library}</span>}
                    </span>
                    <span className="rp-col-type">
                      <span
                        className="rp-type-badge"
                        title={t(`dialogs:resourceTypes.${item.resourceType}`)}
                        style={{ backgroundColor: RESOURCE_TYPE_COLORS[item.resourceType] + '22', color: RESOURCE_TYPE_COLORS[item.resourceType], borderColor: RESOURCE_TYPE_COLORS[item.resourceType] + '44' }}
                      >
                        {t(`dialogs:resourceTypes.${item.resourceType}`)}
                      </span>
                    </span>
                    <span className="rp-col-unit">{item.unitSupported === false ? item.originalUnit : formatUnit(item.unit, t)}</span>
                    <span
                      className={`rp-col-price${editingId === item.id ? ' editing' : item.libraryPrice ? ' own' : item.defaultUnitPrice === null ? ' empty' : ''}${item.unitSupported === false ? '' : ' editable'}`}
                      title={editingId === item.id ? undefined : priceTitle(item)}
                      onClick={() => editPrice(item)}
                      onDoubleClick={item.unitSupported === false ? undefined : e => e.stopPropagation()}
                    >
                      {editingId === item.id
                        ? <OwnPriceField
                            item={item}
                            currency={estimateCurrency}
                            onDone={(change, byEnter) => finishPrice(item, change, byEnter)}
                            onInvalid={() => { if (editing.current?.id === item.id) editing.current.invalid = true; }}
                          />
                        : item.defaultUnitPrice === null ? uiText("pricing.enter", "Enter price")
                        // An own price of 0 is a choice, so it shows; an empty cell would hide it.
                        : item.libraryPrice || isOwnArticle(item) ? formatCurrencyKeepZero(item.defaultUnitPrice) : formatCurrency(item.defaultUnitPrice)}
                      {editingId !== item.id && item.libraryPrice && <span className="rp-own-price">{uiText('pricing.ownPrice', 'own price')}</span>}
                    </span>
                  </div>
                );
              })}
              </div>
            </div>
            <div className="rp-list-actions">
              <button type="button" className="rp-link-btn rp-own-article-add" title={uiText('pricing.ownArticleAdd', 'Add own resource')} onClick={() => setAddingArticle(true)}>
                <span aria-hidden="true">+ </span>{uiText('pricing.ownArticle', 'Own resource')}
              </button>
            </div>
          </div>
        </div>

        <div className="resource-picker-footer">
          <div className="rp-footer-info">
            {selected?.source && <div>{uiText("pricing.source", "Source:")} {selected.source}</div>}
            {selected?.unitSupported === false && <div>{uiText("pricing.conversion", "This source unit requires manual conversion; adding it is disabled.")}</div>}
            <div className="rp-add-target">{target.post
              ? uiText('pricing.addTo', 'Adds to: {{name}}', { name: [target.post.code, target.post.description].filter(Boolean).join(' ') || '—' })
              : uiText('pricing.addToNew', 'Adds to a new estimate item')}</div>
          </div>
          {selected && isOwnArticle(selected) && (
            <button type="button" className="rp-link-btn rp-own-article-remove" onClick={() => void removeArticle(selected)}>
              {uiText('pricing.ownArticleRemove', 'Remove own resource')}
            </button>
          )}
          <span className="resource-picker-hint">
            {t('resourceHint', { count: filtered.length })}
          </span>
          <button
            type="button"
            className="resource-picker-add-btn"
            disabled={filtered.length === 0 || selected?.unitSupported === false}
            onClick={() => selected && insert(selected)}
          >
            {t('add')}
          </button>
        </div>
      </div>
    </div>
    {/* Beside the window, not in it: its keys and clicks must not reach the list. */}
    {addingArticle && (
      <OwnArticleDialog
        currency={estimateCurrency}
        onClose={() => setAddingArticle(false)}
        onAdded={id => {
          activateOwnLibrary(OWN_ARTICLES_ID);
          setAddingArticle(false);
          setSearch('');
          setSelectedCategory(null);
          setSelectId(id);
          setTimeout(() => searchRef.current?.focus());
        }}
      />
    )}
    </>
  );
};

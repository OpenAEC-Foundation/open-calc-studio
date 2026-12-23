import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { useVariantItems } from '@/hooks/useVariantItems';
import './FindReplaceDialog.css';

/**
 * Zoeken & vervangen in het begrotingsgrid (Ctrl+F).
 *
 * Zoekt in omschrijving, code en nr van alle regels (ook ingeklapte); bij
 * springen worden ingeklapte ouders opengeklapt zodat de treffer zichtbaar
 * en actief wordt. Vervangen werkt op omschrijving en code. Met een gekozen
 * variant tellen alleen de rijen van die variant, zoals in het raster (#277).
 */
interface Props {
  open: boolean;
  onClose: () => void;
}

export default function FindReplaceDialog({ open, onClose }: Props) {
  const { t } = useTranslation('grid');
  const items = useAppStore((s) => s.items);
  const scopedItems = useVariantItems();
  const updateItem = useAppStore((s) => s.updateItem);
  const updateItems = useAppStore((s) => s.updateItems);
  const toggleCollapse = useAppStore(s => s.toggleCollapse);
  const pushHistory = useAppStore((s) => s.pushHistory);
  const setActiveCell = useAppStore((s) => s.setActiveCell);
  const getGridRows = useAppStore((s) => s.getGridRows);

  const [query, setQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setCursor(0);
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [open]);

  // Alle treffers: item + veld waarin de zoekterm voorkomt.
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as { id: string; field: 'description' | 'code' | 'nr'; text: string }[];
    const out: { id: string; field: 'description' | 'code' | 'nr'; text: string }[] = [];
    for (const item of scopedItems) {
      if (item.rowType === 'witregel') continue;
      // Eén treffer per VELD: met code "BET" en omschrijving "Beton" moeten
      // beide vervangen worden (knownbug 23).
      if (item.description?.toLowerCase().includes(q)) out.push({ id: item.id, field: 'description', text: item.description });
      if (item.code?.toLowerCase().includes(q)) out.push({ id: item.id, field: 'code', text: item.code });
      if (item.nr?.toLowerCase().includes(q)) out.push({ id: item.id, field: 'nr', text: item.nr });
    }
    return out;
  }, [scopedItems, query]);

  const current = matches.length > 0 ? matches[Math.min(cursor, matches.length - 1)] : null;

  /** Spring naar de treffer: ouders openklappen en de rij activeren. */
  const jumpTo = useCallback((match: { id: string } | null) => {
    if (!match) return;
    const item = items.find((i) => i.id === match.id);
    if (!item) return;
    // Ingeklapte ouders openen zodat de rij zichtbaar is
    let parent = items.find((i) => i.id === item.parentId);
    const seen = new Set<string>();
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);
      if (parent.isCollapsed) toggleCollapse(parent.id);
      parent = items.find((i) => i.id === parent!.parentId);
    }
    requestAnimationFrame(() => {
      // Rij-index in de gerenderde rijenlijst — met getVisibleItems() zou de
      // sprong in de WPCalc-weergave (footerrijen) op de verkeerde rij landen.
      const visible = getGridRows();
      const row = visible.findIndex((i) => i.id === match.id);
      if (row >= 0) setActiveCell(row, 2, match.id);
    });
  }, [items, toggleCollapse, getGridRows, setActiveCell]);

  const findNext = useCallback((dir: 1 | -1 = 1) => {
    if (matches.length === 0) return;
    const next = (cursor + dir + matches.length) % matches.length;
    setCursor(next);
    jumpTo(matches[next]);
  }, [matches, cursor, jumpTo]);

  const replaceOne = useCallback(() => {
    if (!current || !query.trim()) return;
    if (current.field === 'nr') { findNext(1); return; } // nr is berekend — overslaan
    pushHistory(items, t('undo.replace'));
    const re = new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    // Functie als vervanging: "$'" en "$&" in de tekst blijven letterlijk (knownbug 23).
    updateItem(current.id, current.field, current.text.replace(re, () => replaceWith));
    // cursor blijft — de lijst herrekent en schuift vanzelf op
  }, [current, query, replaceWith, items, pushHistory, updateItem, findNext, t]);

  const replaceAll = useCallback(() => {
    const q = query.trim();
    if (!q) return;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const targets = matches.filter((m) => m.field !== 'nr');
    if (targets.length === 0) return;
    pushHistory(items, t('undo.replaceAll', { count: targets.length }));
    // Alle treffers in één keer: één herberekening (knownbug 224).
    updateItems(targets.map((m) => ({ id: m.id, field: m.field, value: m.text.replace(re, () => replaceWith) })));
  }, [matches, query, replaceWith, items, pushHistory, updateItems, t]);

  if (!open) return null;

  return (
    <div className="find-replace" data-help-topic="editing" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="find-replace-row">
        <input
          ref={inputRef}
          className="find-replace-input"
          placeholder={t('findReplace.searchPlaceholder')}
          aria-label={t('findReplace.searchPlaceholder')}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); }
          }}
        />
        <span className="find-replace-count" role="status">
          {query.trim() ? (matches.length === 0 ? t('findReplace.none') : `${Math.min(cursor + 1, matches.length)}/${matches.length}`) : ''}
        </span>
        <button className="find-replace-btn" title={t('findReplace.previous')} aria-label={t('findReplace.previous')} onClick={() => findNext(-1)} disabled={matches.length === 0}>↑</button>
        <button className="find-replace-btn" title={t('findReplace.next')} aria-label={t('findReplace.next')} onClick={() => findNext(1)} disabled={matches.length === 0}>↓</button>
        <button className="find-replace-btn find-replace-close" title={t('findReplace.close')} aria-label={t('findReplace.close')} onClick={onClose}>×</button>
      </div>
      <div className="find-replace-row">
        <input
          className="find-replace-input"
          placeholder={t('findReplace.replacePlaceholder')}
          aria-label={t('findReplace.replacePlaceholder')}
          value={replaceWith}
          onChange={(e) => setReplaceWith(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(); } }}
        />
        <button className="find-replace-btn find-replace-wide" onClick={replaceOne} disabled={!current || current.field === 'nr'}>{t('findReplace.replace')}</button>
        <button className="find-replace-btn find-replace-wide" onClick={replaceAll} disabled={matches.filter(m => m.field !== 'nr').length === 0}>{t('findReplace.all')}</button>
      </div>
    </div>
  );
}

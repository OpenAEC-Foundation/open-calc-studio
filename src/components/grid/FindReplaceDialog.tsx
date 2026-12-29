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
  /** Of de huidige treffer al is getoond: zo niet, dan gaat Volgende daarheen en niet eraan voorbij. */
  const visited = useRef(false);
  /** Tot waar deze tekst al vervangen is: wat er net is ingevuld, telt niet opnieuw als treffer. */
  const replaced = useRef<{ text: string; end: number } | null>(null);
  const startOver = useCallback(() => { setCursor(0); visited.current = false; replaced.current = null; }, []);

  useEffect(() => {
    if (open) {
      startOver();
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [open, startOver]);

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

  const goTo = useCallback((index: number) => {
    const next = (index + matches.length) % matches.length;
    visited.current = true;
    replaced.current = null;
    setCursor(next);
    jumpTo(matches[next]);
  }, [matches, jumpTo]);

  const findNext = useCallback((dir: 1 | -1 = 1) => {
    if (matches.length === 0) return;
    const at = Math.min(cursor, matches.length - 1);
    goTo(dir === 1 && !visited.current ? at : at + dir);
  }, [matches, cursor, goTo]);

  const replaceOne = useCallback(() => {
    if (!current || !query.trim()) return;
    const at = Math.min(cursor, matches.length - 1);
    if (current.field === 'nr') { goTo(at + 1); return; } // nr is berekend — overslaan
    pushHistory(items, t('undo.replace'));
    const re = new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    // Functie als vervanging: "$'" en "$&" in de tekst blijven letterlijk (knownbug 23).
    // Verder zoeken na wat er in deze tekst al vervangen is.
    const from = replaced.current?.text === current.text ? replaced.current.end : 0;
    const start = from + Math.max(0, current.text.slice(from).search(re));
    const text = current.text.slice(0, start) + current.text.slice(start).replace(re, () => replaceWith);
    updateItem(current.id, current.field, text);
    const end = start + replaceWith.length;
    visited.current = false;
    replaced.current = null;
    // Nog een treffer verderop in dezelfde tekst: de cursor blijft staan.
    if (re.test(text.slice(end))) { replaced.current = { text, end }; return; }
    // Bevat de nieuwe tekst de zoekterm nog, dan door naar de volgende treffer.
    // Anders blijft de cursor: de lijst herrekent en schuift vanzelf op.
    const still = re.test(text);
    const left = still ? matches.length : matches.length - 1;
    setCursor(left > 0 ? (still ? at + 1 : at) % left : 0);
  }, [current, query, replaceWith, items, matches, cursor, pushHistory, updateItem, goTo, t]);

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
          onChange={(e) => { setQuery(e.target.value); startOver(); }}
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

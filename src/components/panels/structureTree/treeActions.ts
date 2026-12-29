import type { TFunction } from 'i18next';
import { runCommand } from '@/commands/buttons';
import { useAppStore } from '@/state/appStore';
import { variantItems } from '@/services/grid/variantScope';
import { confirmThen } from '@/utils/confirmDialog';
import type { CostItem } from '@/types/costModel';
import { descendantIds, label, sortSiblings, type DropPos, type DropTarget, type TreeNode, type TreeNumber } from './treeModel';
import type { TreeRules } from './treeRules';

/**
 * Structuurboom, de acties: verplaatsen, verwijderen en in-/uitklappen. Ze
 * gaan via dezelfde opdrachten als de knoppen (`row.move`, `row.remove`,
 * `row.setCollapsed`, #236), elk één undo-stap waar dat hoort. Of een zet mag,
 * beslissen de regels uit treeRules.ts.
 */

/**
 * Na in-/uitklappen vanuit de boom schuiven de rijen in het raster op, maar
 * `activeRow` (een rijnummer) niet. Dan wijst het raster naar een ándere rij
 * dan de geselecteerde, en werken pijltjes of Delete in het raster daar.
 * Hier het raster weer laten wijzen naar de geselecteerde rij, of, als die nu
 * verborgen is, naar de dichtstbijzijnde zichtbare rij erboven.
 */
export function syncGridSelection(): void {
  const s = useAppStore.getState();
  const id = s.activeItemId;
  if (!id) return;
  const rows = s.getGridRows();
  const byId = new Map(s.items.map((i) => [i.id, i]));
  const guard = new Set<string>();
  for (let cur: string | null = id; cur && !guard.has(cur); cur = byId.get(cur)?.parentId ?? null) {
    guard.add(cur);
    const row = rows.findIndex((r) => r.id === cur);
    if (row >= 0) {
      // Een selectiebereik (rijnummers) wijst na in-/uitklappen naar andere
      // rijen: setActiveCell maakt het weer alleen de actieve cel.
      const hasRange = s.selectionStart != null || s.selectionEnd != null
        || s.cellSelectionStart != null || s.cellSelectionEnd != null;
      if (row !== s.activeRow || cur !== id || hasRange) s.setActiveCell(row, s.activeCol, cur);
      return;
    }
  }
}

export interface TreeActionInput {
  /** Rijen van de actieve variant, zoals de boom ze nu toont. */
  items: CostItem[];
  byId: Map<string, CostItem>;
  fullByParent: Map<string | null, CostItem[]>;
  /** Rijen met échte inhoud in de begroting (zie SchedulePanel). */
  foldParents: ReadonlySet<string>;
  rules: TreeRules;
  t: TFunction;
}

export type TreeActions = ReturnType<typeof createTreeActions>;

export function createTreeActions({ items, byId, fullByParent, foldParents, rules, t }: TreeActionInput) {
  const { siblingTarget, canMoveInto, paragraphTargets, canMakeChapter, topChapters, afterTargets, canMoveToTop } = rules;

  /** Dé verplaatsactie: de opdracht row.move, en alleen als die echt iets
   *  veranderde één undo-stap (geen lege stap bij een geweigerde zet). Leest
   *  de verse store-stand, zodat een sleepbeweging nooit met oude gegevens
   *  eindigt. Alt+pijl, het menu en slepen komen hier allemaal langs. */
  const runMove = (id: string, targetId: string, position: DropPos, undoLabel: string): boolean => {
    const before = useAppStore.getState().items;
    void runCommand('row.move', { ids: [id], targetId, position: position === 'inside' ? 'first' : position }, undoLabel);
    if (useAppStore.getState().items === before) return false;
    useAppStore.getState().revealItem(id); // rij-index opnieuw koppelen
    return true;
  };

  const moveAmongSiblings = (id: string, dir: -1 | 1): boolean => {
    const target = siblingTarget(id, dir);
    if (!target) return false;
    return runMove(id, target.id, dir < 0 ? 'before' : 'after', t('grid:undo.moveRow'));
  };

  /** Als laatste kind onder het hoofdstuk/de post (na de laatste bestaande rij). */
  const moveInto = (id: string, containerId: string): boolean => {
    if (!canMoveInto(id, containerId)) return false;
    const indexOf = new Map<string, number>();
    items.forEach((it, i) => indexOf.set(it.id, i));
    const children = items.filter((it) => it.parentId === containerId && !it.rowType.startsWith('staart_'));
    sortSiblings(children, indexOf);
    const last = children[children.length - 1];
    const undoLabel = byId.get(containerId)?.rowType === 'chapter' ? t('grid:undo.moveToChapter') : t('grid:undo.moveRow');
    return last ? runMove(id, last.id, 'after', undoLabel) : runMove(id, containerId, 'inside', undoLabel);
  };

  // ── Hoofdstuk ↔ paragraaf ────────────────────────────────────────────
  /** Hoofdstuk wordt de laatste paragraaf van `targetId`; alles eronder gaat mee. */
  const makeParagraph = (id: string, targetId: string): boolean => {
    if (!paragraphTargets(id).some((c) => c.id === targetId)) return false;
    const indexOf = new Map<string, number>();
    items.forEach((it, i) => indexOf.set(it.id, i));
    const children = items.filter((it) => it.parentId === targetId && !it.rowType.startsWith('staart_'));
    sortSiblings(children, indexOf);
    const last = children[children.length - 1];
    const undoLabel = t('grid:undo.moveToChapter');
    return last ? runMove(id, last.id, 'after', undoLabel) : runMove(id, targetId, 'inside', undoLabel);
  };
  /** Paragraaf wordt hoofdstuk, direct ná zijn oude hoofdstuk. */
  const makeChapter = (id: string): boolean => {
    const parentId = byId.get(id)?.parentId;
    if (!canMakeChapter(id) || !parentId) return false;
    return runMove(id, parentId, 'after', t('grid:undo.moveRow'));
  };

  // ── Hoofdstuk op het hoogste niveau verplaatsen ──────────────────────
  const moveChapterToTop = (id: string): boolean => {
    if (!canMoveToTop(id)) return false;
    return runMove(id, topChapters()[0].id, 'before', t('grid:undo.moveRow'));
  };
  const moveChapterAfter = (id: string, targetId: string): boolean => {
    if (!afterTargets(id).some((c) => c.id === targetId)) return false;
    return runMove(id, targetId, 'after', t('grid:undo.moveRow'));
  };

  // ── Verwijderen ──────────────────────────────────────────────────────
  /** Verwijdert de rij met alles eronder, net als in het raster (opdracht
   *  `row.remove`), als één undo-stap. Alleen via het rechtermuisknopmenu en
   *  ALTIJD na een vraag: in het raster maakt Delete een cel leeg, en na een
   *  klik in de boom heeft de boom de focus. Een Delete-toets hier zou dan
   *  ongemerkt een hele post weggooien. Daarna gaat de selectie naar de
   *  volgende zichtbare rij (of de vorige). */
  const deleteNode = (id: string, number: TreeNumber, nodes: TreeNode[], nodeIndex: Map<string, number>): void => {
    const store = useAppStore.getState();
    const item = store.items.find((i) => i.id === id);
    if (!item) return;
    // Alles tellen wat `row.remove` weghaalt, ook rijen van een andere
    // variant. Die staan nu niet in beeld, dus de vraag noemt ze apart (#277).
    const gone = descendantIds(store.items, id);
    const hidden = gone.size - descendantIds(variantItems(store.items, store.schedule), id).size;
    // Zelfde naam als in de boom (met of zonder code, zoals ingesteld).
    const name = label(item, item.rowType === 'chapter' ? t('chapter') : '—', number);
    const question = gone.size > 0
      ? t('structureTree.deleteConfirm', { name, count: gone.size })
      : t('structureTree.deleteConfirmOne', { name });
    const note = hidden > 0 ? `\n${t('structureTree.deleteConfirmHidden', { hidden })}` : '';
    gone.add(id);
    const index = nodeIndex.get(id) ?? -1;
    let nextId: string | null = null;
    for (let i = index + 1; i < nodes.length && !nextId; i++) if (!gone.has(nodes[i].item.id)) nextId = nodes[i].item.id;
    for (let i = index - 1; i >= 0 && !nextId; i--) if (!gone.has(nodes[i].item.id)) nextId = nodes[i].item.id;

    confirmThen(question + note, () => {
      const before = useAppStore.getState().items;
      void runCommand('row.remove', { ids: [id] }, t('history.delete'));
      if (useAppStore.getState().items === before) return;
      // Niets meer om te selecteren (of de rij is niet te tonen): selectie leeg,
      // niet blijven wijzen naar een verwijderde rij.
      if (!nextId || !useAppStore.getState().revealItem(nextId)) useAppStore.setState({ activeItemId: null, activeRow: -1 });
    });
  };

  /** true als er echt iets verplaatst is. */
  const applyDrop = (dragId: string, d: DropTarget): boolean =>
    d.position === 'inside' ? moveInto(dragId, d.id) : runMove(dragId, d.id, d.position, t('grid:undo.moveRow'));

  // ── In-/uitklappen onder een rij ─────────────────────────────────────
  /** Deze rij en alles eronder in één keer open of dicht (alleen rijen met
   *  inhoud). Eén store-wijziging, geen undo-stap: weergave, net als het
   *  pijltje. Gedeeld met het raster, zoals alle open/dicht. */
  const setCollapsedBelow = (id: string, collapsed: boolean) => {
    const ids = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      // Ook een rij met alleen tekstregels eronder klapt mee (in het raster).
      if (!foldParents.has(cur) || ids.has(cur)) continue;
      ids.add(cur);
      for (const child of fullByParent.get(cur) ?? []) stack.push(child.id);
    }
    const store = useAppStore.getState();
    const changes = (i: CostItem) => ids.has(i.id) && !!i.isCollapsed !== collapsed;
    if (!store.items.some(changes)) return;
    useAppStore.setState({ items: store.items.map((i) => (changes(i) ? { ...i, isCollapsed: collapsed } : i)) });
    syncGridSelection();
  };
  const hasTreeChildren = (id: string) => foldParents.has(id);
  /** Eén rij open/dicht vanuit de boom (pijltje, ←/→), en het raster bijsturen. */
  // De selectie in het raster volgt al in de store (toggleCollapse →
  // keepSelectionAfterFold): hier niet nog eens.
  const toggleFold = (id: string) => { void runCommand('row.setCollapsed', { id, on: !byId.get(id)?.isCollapsed }); };

  return {
    runMove,
    moveAmongSiblings,
    moveInto,
    makeParagraph,
    makeChapter,
    moveChapterToTop,
    moveChapterAfter,
    deleteNode,
    applyDrop,
    setCollapsedBelow,
    hasTreeChildren,
    toggleFold,
  };
}

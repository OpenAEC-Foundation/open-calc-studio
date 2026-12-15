/**
 * Uren typen op de totaalregel van een hoofdstuk (UI-2). Vaste uren (arbeid
 * in uren, zonder norm) schalen niet mee: lager dan die uren kan niet, en als
 * álle uren vast zijn, kan niets. Dat zegt de grid, in plaats van stil te
 * blijven.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useGridEditing } from '@/components/grid/useGridEditing';
import { getColumnsForView } from '@/components/grid/gridConstants';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const item = (id: string) => s().items.find((i) => i.id === id)!;
const colOf = (key: string) => getColumnsForView(s().gridView, !!s().schedule.branchesEnabled).findIndex((c) => c.key === key);

let node: HTMLDivElement, root: Root;
let chapter: string, post: string, timmerman: string;
let alertSpy: ReturnType<typeof vi.spyOn>;
let commit: (item: CostItem, col: number, value: string) => void = () => {};
function EditHarness() { commit = useGridEditing().commitEdit; return null; }
const typeChapterHours = (value: string) => act(async () => commit({ id: `footer:${chapter}` } as CostItem, colOf('uren'), value));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'chapter-hours', items: [] });
  useAppStore.setState({ gridView: 'wpcalc' });
  chapter = s().addChapter(null);
  post = s().addItem(chapter);
  timmerman = s().addRegel(post);
  s().updateItem(timmerman, 'resourceType', 'arbeid');
  // Eerst de prijs: eenheid uur op een arbeidsregel zonder prijs krijgt anders vanzelf Tar. A + norm 1.
  s().updateItem(timmerman, 'normUnitPrice', 60);
  s().updateItem(timmerman, 'unit', 'uur');
  s().updateItem(timmerman, 'quantity', 82);
  useAppStore.setState({ undoStack: [], redoStack: [] });
  alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<EditHarness />));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

describe('uren op de totaalregel van een hoofdstuk', () => {
  it('alleen vaste uren: hoger én lager zegt dat ze vast staan, en verandert niets', async () => {
    expect(item(timmerman).normQuantity).toBeNull();
    await typeChapterHours('70');
    await typeChapterHours('100');
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(String(alertSpy.mock.calls[0][0])).toContain('All hours in this chapter (82');
    expect(item(timmerman).quantity).toBe(82);
    expect(s().undoStack).toHaveLength(0);
  });

  it('hetzelfde getal typen zegt niets', async () => {
    await typeChapterHours('82');
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('met een normregel: hoger en lager schaalt die regel, onder de vaste uren komt de melding', async () => {
    let metselaar = '';
    await act(async () => {
      metselaar = s().addRegel(post, timmerman);
      s().updateItem(metselaar, 'resourceType', 'arbeid');
      s().updateItem(metselaar, 'unit', 'm²');
      s().updateItem(metselaar, 'quantity', 36);
      s().updateItem(metselaar, 'tariefGroep', 'A');
      s().updateItem(metselaar, 'normQuantity', 0.5);
    });
    await typeChapterHours('90');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(36 * item(metselaar).normQuantity!).toBeCloseTo(8);
    expect(item(timmerman).quantity).toBe(82);
    await typeChapterHours('70');
    expect(String(alertSpy.mock.calls[0][0])).toContain('type at least 82');
  });
});

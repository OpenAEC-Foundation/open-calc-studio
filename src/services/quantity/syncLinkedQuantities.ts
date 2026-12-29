import { useAppStore } from '@/state/appStore';
import { linkedItems } from '@/services/quantity/linkedQuantities';

/**
 * Elke gekoppelde hoeveelheid en meetregel (rekenblad, PDF, model) gelijkzetten met wat de bron nu zegt. Geeft geen stap in
 * Ongedaan maken: na ongedaan maken hoort dit bij die stap zelf.
 */
export function syncLinkedQuantities(): void {
  const state = useAppStore.getState();
  const items = linkedItems(state);
  if (items === state.items) return;
  useAppStore.setState({ items });
  if (state.activeDocumentId) state.updateDocument(state.activeDocumentId, { isModified: true });
}

import { useSyncExternalStore } from 'react';

/**
 * Welke post nu de focus in zijn meetregels heeft (#139). Het grid toont
 * alleen de rijen in beeld; zolang hier getypt wordt, laat het grid het
 * tabelletje van deze post staan, ook als die uit beeld scrolt. Anders ging
 * een half getypte formule verloren, bijvoorbeeld bij het opzoeken van een
 * post verderop om naar te verwijzen.
 *
 * Een los dingetje, geen deel van de app-store: het is alleen weergave, hoort
 * niet in ongedaan maken of in het bestand, en verandert bij elke focus.
 */
let editingPostId: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** De focus staat in de meetregels van deze post. */
export function setEditingMeasurementPost(postId: string): void {
  if (editingPostId === postId) return;
  editingPostId = postId;
  notify();
}

/** De focus is weg uit de meetregels van deze post (een andere post blijft staan). */
export function releaseEditingMeasurementPost(postId: string): void {
  if (editingPostId !== postId) return;
  editingPostId = null;
  notify();
}

export function getEditingMeasurementPost(): string | null {
  return editingPostId;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** De post waarvan de meetregels de focus hebben, of `null`. */
export function useEditingMeasurementPost(): string | null {
  return useSyncExternalStore(subscribe, getEditingMeasurementPost, getEditingMeasurementPost);
}

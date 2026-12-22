import { isNativeSavePath } from '@/hooks/useFileOperations';
import type { AppStore } from '@/state/appStore';

/**
 * Moet automatisch opslaan nu het actieve document wegschrijven? Alleen een
 * gewijzigd document met een eigen native pad: een geïmporteerd bestand
 * (.xlsx, .bc3 …) zou anders een Opslaan als-venster openen (knownbug 120).
 * Niet terwijl de vraag "Opslaan / Niet opslaan" openstaat, anders levert
 * "Niet opslaan" toch opgeslagen werk op (knownbug 281).
 */
export function shouldAutoSave(state: Pick<AppStore, 'settings' | 'documents' | 'activeDocumentId'>, unsavedPromptOpen: boolean): boolean {
  if (!state.settings.autoSave || unsavedPromptOpen) return false;
  const doc = state.documents.find((d) => d.id === state.activeDocumentId);
  return !!(doc?.isModified && doc.filePath && isNativeSavePath(doc.filePath));
}

/** Tijd tussen twee pogingen in ms: de instelling, minstens 30 seconden; zonder instelling 2 minuten. */
export function autoSaveDelay(settings: Pick<AppStore['settings'], 'autoSaveInterval'>): number {
  return Math.max(30_000, settings.autoSaveInterval || 120_000);
}

type SettingsSource = {
  getState: () => Pick<AppStore, 'settings'>;
  subscribe: (listener: (state: Pick<AppStore, 'settings'>) => void) => () => void;
};

/**
 * Roept `tick` aan op het ingestelde interval en volgt de instelling: de
 * opgeslagen instellingen worden pas na het starten geladen, en een later
 * gewijzigd interval gold eerder pas na een herstart (knownbug 298). Geeft
 * een functie terug die de timer stopt.
 */
export function startAutoSaveTimer(store: SettingsSource, tick: () => void): () => void {
  let delay = autoSaveDelay(store.getState().settings);
  let id = setInterval(tick, delay);
  const unsubscribe = store.subscribe((state) => {
    const next = autoSaveDelay(state.settings);
    if (next === delay) return;
    delay = next;
    clearInterval(id);
    id = setInterval(tick, delay);
  });
  return () => { unsubscribe(); clearInterval(id); };
}

import { getPortalTarget } from '@/lib/hostRoot';
import { uiText } from '@/i18n/uiText';
import { useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import './BusyIndicator.css';

/**
 * Small "Reading BCEXTGREM.bc3…" notice while a file is read (#190).
 *
 * Reading a large file (a BC3 price database of 18 MB) blocks the app for
 * several seconds; without a notice it looks frozen. `withBusy` shows the
 * notice, lets the browser draw it, and only then starts the work.
 *
 * The notice does not block anything and sits below dialogs, so a column
 * mapping or a question asked during the import stays on top.
 */

let messages: string[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot(): string | null {
  return messages.length ? messages[messages.length - 1] : null;
}

/** Wait until the notice is on screen. rAF does not run in a hidden window, so a timer is the fallback. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(finish, 0));
    setTimeout(finish, 50);
  });
}

let hostRoot: Root | null = null;

function ensureHostMounted(): void {
  if (hostRoot || typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.id = 'busy-indicator-root';
  getPortalTarget().appendChild(el);
  hostRoot = createRoot(el);
  hostRoot.render(<BusyIndicatorHost />);
}

/** Show `message` while `work` runs. Nested calls show the innermost message. */
export async function withBusy<T>(message: string, work: () => Promise<T> | T): Promise<T> {
  const entry = message;
  messages = [...messages, entry];
  ensureHostMounted();
  emit();
  try {
    await nextPaint();
    return await work();
  } finally {
    const i = messages.lastIndexOf(entry);
    messages = i < 0 ? messages : [...messages.slice(0, i), ...messages.slice(i + 1)];
    emit();
  }
}

/** `withBusy` with the usual text: "Reading <file name>…". */
export function withReadingFile<T>(fileName: string, work: () => Promise<T> | T): Promise<T> {
  return withBusy(uiText('files.reading', 'Reading {{name}}…', { name: fileName }), work);
}

export function BusyIndicatorHost() {
  const message = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  if (!message) return null;
  return (
    <div className="busy-indicator" role="status" aria-live="polite">
      <span className="busy-indicator-spinner" aria-hidden="true" />
      <span className="busy-indicator-message">{message}</span>
    </div>
  );
}

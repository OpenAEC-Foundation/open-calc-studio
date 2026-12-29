import { getHostRoot, getPortalTarget, isEmbedded } from '@/lib/hostRoot';
import { useAppStore } from '@/state/appStore';
import type { ContentTab } from '@/state/slices/uiSlice';

/**
 * Which help topic fits the place the user is working in, for F1. `target` is
 * the focused element (or the element under the cursor). Returns undefined
 * when no topic fits; the help page then opens on its first topic. A wrong
 * topic is worse than none, so every rule below only answers when it is sure.
 *
 * The most specific place wins, in this order:
 * 1. The nearest `data-help-topic` marker around `target` (one on the root
 *    of a dialog or panel; a `Modal` gets it from its `helpTopic` prop). A
 *    dialog without a topic stops the search: we do not guess from what lies
 *    behind it.
 * 2. A dialog that is open while focus sits elsewhere (the body, the ribbon).
 * 3. The File menu: its Import, Export, Open or Cloud panel.
 * 4. The start screen when no estimate is open.
 * 5. The view in the middle of the screen ({@link VIEW_TOPICS}).
 */
export function contextTopicId(target: Element | null): string | undefined {
  const own = target ? topicAround(target, target) : undefined;
  if (own) return own.topic;

  const dialog = topmostOpenDialog();
  if (dialog) return topicAround(dialog, dialog)?.topic;

  const backstage = helpRoots().map(root => root.querySelector('.backstage-overlay')).find(Boolean);
  if (backstage) return backstageTopic(backstage);

  const state = useAppStore.getState();
  if (state.documents.length === 0) return 'first-estimate';
  return VIEW_TOPICS[state.activeContentTab];
}

/**
 * The views in the middle of the screen (`activeContentTab`) and their topic.
 * Typed as a full record, so a new view shows up here as a type error.
 */
export const VIEW_TOPICS: Record<ContentTab, string | undefined> = {
  grid: 'structure',
  review: 'review-center',
  promptBudget: 'assistant',
  wizard: 'calculation-wizard',
  urenstaart: 'hours-and-markups',
  rapport: 'reports',
  uitvoering: 'execution',
  // The IFC view shows the IFC file the estimate exports to.
  ifc: 'export',
  // The quotation view is hidden and has no help topic yet.
  offerte: undefined,
  spreadsheet: 'spreadsheet',
  viewer3d: 'ifc',
  pdf: 'pdf',
  // DXF drawings are measured like PDF drawings; no own help topic yet.
  cad: 'pdf',
};

const DIALOG = '[role="dialog"], [role="alertdialog"], .modal-dialog';

/**
 * Walk up from `from`; the first marker wins. `target` is the focused element.
 * The navigation on the left and the ribbon carry no marker on purpose: after
 * a click there focus stays on the button, and the view is what the user asks about.
 */
function topicAround(from: Element, target: Element): { topic: string } | undefined {
  for (let el: Element | null = from; el; el = el.parentElement) {
    const marked = el.getAttribute('data-help-topic');
    if (marked) return { topic: marked };
    // Typing in a cell of the estimate grid: how editing, undo and copy work.
    if (el.matches('.cost-grid-wrapper') && el !== target && isTextEntry(target) && useAppStore.getState().isEditing) {
      return { topic: 'editing' };
    }
    // A dialog without a topic: help on what is behind it would mislead.
    if (el.matches(DIALOG)) return undefined;
    if (el.matches('.backstage-overlay')) {
      const topic = backstageTopic(el);
      return topic ? { topic } : undefined;
    }
  }
  return undefined;
}

function isTextEntry(el: Element): boolean {
  return el.matches('input, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
}

/**
 * The last open modal dialog in the document (dialogs portal to the end of
 * <body>, so last is on top). Non-modal panels such as the import warnings
 * do not count: the user works next to them, not in them.
 */
export function topmostOpenDialog(): Element | undefined {
  const open = helpRoots().flatMap(root => [...root.querySelectorAll(DIALOG)]).filter(el =>
    el.getAttribute('aria-modal') !== 'false' && !el.closest('[aria-hidden="true"], [inert], [hidden]'));
  return open[open.length - 1];
}

/** The File menu: the topic of the panel that is open, or undefined for the bare menu. */
function backstageTopic(backstage: Element): string | undefined {
  return backstage.querySelector('.backstage-content [data-help-topic]')?.getAttribute('data-help-topic') || undefined;
}

/** Embedded help must ignore dialogs and controls of its surrounding website. */
function helpRoots(): (Document | HTMLElement)[] {
  return isEmbedded() ? [getHostRoot(), getPortalTarget()] : [document];
}

import { getHostRoot, isEmbedded } from '@/lib/hostRoot';
import i18next from 'i18next';
import { uiText } from '@/i18n/uiText';
import {
  RIBBON_COMMANDS,
  EXPERIMENTAL_TABS,
  experimentalTabsHidden,
  requestRibbonTab,
  ribbonCommand,
  type RibbonCommandDef,
} from '@/components/ribbon/ribbonCommands';
import { WORKSPACE_VIEWS } from '@/components/layout/WorkspaceNavigation';
import { useAppStore } from '@/state/appStore';
import type { HelpCommand } from './types';
import './commandHighlight.css';

/**
 * The button finder of the help (issue #148): the controls the help search can
 * find, and `showCommand`, which points one out in the app.
 *
 * Ribbon controls come from `components/ribbon/ribbonCommands.ts`, the views
 * of the left column from `WORKSPACE_VIEWS`. Each control carries its id as
 * `data-help-id`; `helpCommands.test.tsx` keeps the lists and the screen in step.
 */

const SEPARATOR = ' › ';
/** How long a pointed-out control stays marked. */
export const SPOTLIGHT_MS = 4000;
/** Frames to wait for the control to appear after a tab switch. */
const MAX_WAIT_FRAMES = 30;
const SPOTLIGHT_ATTR = 'data-help-spotlight';

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent);

function formatShortcut(keys: readonly string[]): string {
  const mac = isMac();
  const names: Record<string, [string, string]> = { mod: ['Ctrl', '⌘'], Enter: ['Enter', '↩'] };
  return keys.map((key) => names[key]?.[mac ? 1 : 0] ?? key).join(mac ? '' : '+');
}

function ribbonAvailable(def: RibbonCommandDef): boolean {
  if (EXPERIMENTAL_TABS.includes(def.tab) && experimentalTabsHidden()) return false;
  return def.available?.() ?? true;
}

const tabLabel = (tab: string) => String(i18next.t(`tabs.${tab}`, { ns: 'ribbon' }));
const navLabel = () => uiText('shell.navigation', 'Workspace navigation');

/** Every findable control, labels in the current UI language. */
export function listCommands(): HelpCommand[] {
  const commands: HelpCommand[] = [];
  for (const [id, def] of Object.entries(RIBBON_COMMANDS) as [string, RibbonCommandDef][]) {
    if (!ribbonAvailable(def)) continue;
    commands.push({
      id,
      label: def.label(),
      location: tabLabel(def.tab) + SEPARATOR + def.group(),
      ...(def.keywords ? { keywords: def.keywords() } : {}),
      ...(def.shortcut ? { shortcut: formatShortcut(def.shortcut) } : {}),
    });
  }
  const nav = navLabel();
  commands.push({ id: 'nav.projects', label: uiText('shell.projects', 'Projects & files'), location: nav });
  for (const view of WORKSPACE_VIEWS) {
    if (view.tab === 'promptBudget' && !useAppStore.getState().settings.assistantEnabled) continue;
    const section = view.group === 'sources' ? uiText('shell.sources', 'Drawings & data') : uiText('shell.workspace', 'Estimating');
    commands.push({ id: `nav.${view.key}`, label: uiText(`shell.${view.key}`, view.label), location: nav + SEPARATOR + section });
  }
  commands.push({ id: 'nav.preferences', label: String(i18next.t('preferences', { ns: 'common' })), location: nav });
  return commands;
}

function isNavId(id: string): boolean {
  return id === 'nav.projects' || id === 'nav.preferences' || WORKSPACE_VIEWS.some((view) => `nav.${view.key}` === id);
}

let current: { element: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;

function clearSpotlight(): void {
  if (!current) return;
  clearTimeout(current.timer);
  current.element.removeAttribute(SPOTLIGHT_ATTR);
  current = null;
}

/**
 * Scroll the element into view inside its own scroll areas only (the ribbon
 * panel scrolls sideways), never the page or a clipped wrapper. `scrollLeft`
 * grows to the right in both writing directions, so this also holds in RTL.
 */
export function revealInScrollAreas(element: HTMLElement): void {
  const margin = 28; // keeps it clear of the ribbon's scroll arrows
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const boundary = isEmbedded() ? getHostRoot().parentElement : document.body;
  for (let area = element.parentElement; area && area !== boundary; area = area.parentElement) {
    const style = getComputedStyle(area);
    const scrollsX = /(auto|scroll)/.test(style.overflowX) && area.scrollWidth > area.clientWidth;
    const scrollsY = /(auto|scroll)/.test(style.overflowY) && area.scrollHeight > area.clientHeight;
    if (!scrollsX && !scrollsY) continue;
    const box = area.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const delta = (start: number, end: number, areaStart: number, areaEnd: number) =>
      start < areaStart + margin ? start - areaStart - margin : end > areaEnd - margin ? Math.min(end - areaEnd + margin, start - areaStart - margin) : 0;
    const left = scrollsX ? delta(rect.left, rect.right, box.left, box.right) : 0;
    const top = scrollsY ? delta(rect.top, rect.bottom, box.top, box.bottom) : 0;
    if (!left && !top) continue;
    if (typeof area.scrollBy === 'function') area.scrollBy({ left, top, behavior: smooth ? 'smooth' : 'auto' });
    else { area.scrollLeft += left; area.scrollTop += top; }
  }
}

function spotlight(element: HTMLElement): void {
  clearSpotlight();
  revealInScrollAreas(element);
  element.setAttribute(SPOTLIGHT_ATTR, '');
  // A disabled control cannot take focus; it is still marked.
  if (!(element as HTMLButtonElement).disabled) element.focus({ preventScroll: true });
  current = { element, timer: setTimeout(clearSpotlight, SPOTLIGHT_MS) };
}

const nextFrame = (callback: () => void) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : setTimeout(callback, 16);

function findElement(id: string): HTMLElement | null {
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  return getHostRoot().querySelector<HTMLElement>(`[data-help-id="${escaped}"]`);
}

/**
 * Bring a button into view and make it stand out: switch to its ribbon tab,
 * scroll it into view and highlight it briefly. The caller closes the File
 * menu first. Unknown ids, and controls that are not offered right now, do nothing.
 */
export function showCommand(id: string): void {
  const def = ribbonCommand(id);
  if (def) {
    if (!ribbonAvailable(def)) return;
    requestRibbonTab(def.tab);
  } else if (!isNavId(id)) {
    return;
  }
  // Wait at least one frame: the File menu closes and the tab switch renders first.
  let frames = 0;
  const attempt = () => {
    const element = findElement(id);
    if (element) spotlight(element);
    else if (++frames < MAX_WAIT_FRAMES) nextFrame(attempt);
  };
  nextFrame(attempt);
}

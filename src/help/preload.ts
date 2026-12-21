/**
 * Getting the help ready before it is asked for. The help page and the topic
 * texts sit in two chunks of their own, so they stay out of the start-up
 * chunk. Fetched only on the first F1 they made that first open slow: first
 * the page, and only once that was on screen the texts. Here both are fetched
 * side by side, and the app asks for them when it has a quiet moment after
 * starting, so the first open finds them ready.
 */
type HelpContent = typeof import('./content');
type HelpPanelModule = typeof import('@/components/backstage/HelpPanel');
type HelpTutorialModule = typeof import('@/components/help/HelpTutorial');

let content: Promise<HelpContent> | null = null;
let loadedContent: HelpContent | null = null;
let panel: Promise<HelpPanelModule> | null = null;
let tutorial: Promise<HelpTutorialModule> | null = null;

/** The topic texts; one request however often it is asked. A failed request is tried again next time. */
export function loadHelpContent(): Promise<HelpContent> {
  content ??= import('./content').then(
    (module) => { loadedContent = module; return module; },
    (error) => { content = null; throw error; },
  );
  return content;
}

/** The topic texts when they are already in, so the help page can show them at once. */
export function loadedHelpContent(): HelpContent | null {
  return loadedContent;
}

/** The help page, with the topic texts fetched alongside it instead of after it. */
export function loadHelpPanel(): Promise<HelpPanelModule> {
  void loadHelpContent().catch(() => { /* the help page asks again and shows what it can */ });
  panel ??= import('@/components/backstage/HelpPanel').catch((error) => { panel = null; throw error; });
  return panel;
}

/**
 * The tutorial card. Fetched with the help, so a tutorial still opens after the
 * website got a new version: that removes the files of the old one, and a page
 * that was already open would ask for a card file that is gone ("Failed to
 * fetch dynamically imported module").
 */
export function loadHelpTutorial(): Promise<HelpTutorialModule> {
  tutorial ??= import('@/components/help/HelpTutorial').catch((error) => { tutorial = null; throw error; });
  return tutorial;
}

/** How long after the start the help is fetched when the browser cannot tell that it is idle (ms). */
const QUIET_AFTER_MS = 3000;

/**
 * Fetch the help in a quiet moment. Returns a function that calls it off (the
 * app closed before the moment came).
 */
export function preloadHelpWhenIdle(): () => void {
  const fetchAll = () => {
    void loadHelpPanel().catch(() => { /* fetched again on the first open */ });
    void loadHelpTutorial().catch(() => { /* fetched again when a tutorial starts */ });
  };
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(fetchAll, { timeout: 2 * QUIET_AFTER_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(fetchAll, QUIET_AFTER_MS);
  return () => clearTimeout(timer);
}

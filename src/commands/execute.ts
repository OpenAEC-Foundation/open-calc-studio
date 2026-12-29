/**
 * Everything Open Calc Studio can do goes through here (#236): `execute(id, params)`. The screen, an AI assistant and
 * calc-cli are ways in; they hold no logic of their own. What a command does is in `handlers/`, its name and parameters
 * in `scripts/commands/definitions.mjs`.
 *
 * What holds for every command, so that no handler has to see to it:
 *
 * - an unknown command or parameter is an error that says what there is;
 * - a command succeeds as a whole or changes nothing;
 * - a change of rows is one undo step, and what changes the estimate marks it as unsaved;
 * - a command that changes nothing in the end leaves no undo step and does not mark the estimate as unsaved.
 */
import { useAppStore, type AppStore } from '@/state/appStore';
import { effectiveTarieven } from '@/services/calculation/calculator';
import type { CostSchedule } from '@/types/costModel';
import { safeCurrency } from '@/utils/formatting';
import { checkParams, findCommand, type Command, type Params } from './list';
import { handlers } from './handlers';
import { sameValue } from './sameValue';

/** What is saved with an estimate. */
const CONTENT = ['items', 'schedule', 'offerte', 'projectInfo', 'companyInfo', 'subSheets', 'snapshots'] as const satisfies readonly (keyof AppStore)[];
/** What an undo step takes back besides the rows and the rates. */
const WITH_UNDO = ['currency', 'measurementDecimals', 'branches', 'branchesEnabled'] as const satisfies readonly (keyof CostSchedule)[];
/** These change something else than the estimate: the app, a library or template on this computer, or a file outside it. */
const OUTSIDE_ESTIMATE = /^(code|settings|template|workspace)\.|^(file\.(export|save)|library\.import|library\.rename|report\.savePdf)$/;
/** After this many milliseconds no next command is started: whoever asked gives up after 90 s, and would not hear what did run. */
const NO_NEXT_AFTER = 60000;
/** These work without an open estimate. */
const WITHOUT_ESTIMATE = ['code', 'file', 'library', 'settings', 'template', 'view', 'workspace'];

export interface Outcome {
  result: unknown;
  /** Whether the estimate changed. */
  changed: boolean;
}

export interface Options {
  /** Text of the undo step; without it the name of the command. */
  label?: string;
  /** The site: no file system and no second window. */
  browser?: boolean;
}

function prepare(id: string, params: unknown, options: Options): { command: Command; given: Params } {
  const command = findCommand(id);
  if (options.browser && command.desktopOnly) throw new Error(`${id}: niet_in_browser, only in the desktop app.`);
  return { command, given: checkParams(command, params) };
}

/** Carry out one command. Without files or a network it is done when this returns, before the promise is awaited. */
export async function execute(id: string, params: unknown = {}, options: Options = {}): Promise<Outcome> {
  const { command, given } = prepare(id, params, options);
  const before = useAppStore.getState();
  if (!before.activeDocumentId && !WITHOUT_ESTIMATE.includes(id.split('.')[0])) throw new Error(`${id}: no estimate is open. file.new opens one.`);
  let result: unknown;
  let waited = false;
  try {
    result = handlers[id](given);
    if (result instanceof Promise) { waited = true; result = await result; }
  } catch (error) {
    // While a command waits for a file the person can go on working, so only a command that did not wait is put back.
    if (!waited && useAppStore.getState() !== before) useAppStore.setState(before, true);
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(why.startsWith(`${id}: `) ? why : `${id}: ${why}`);
  }
  return { result: result ?? null, changed: command.changes && !OUTSIDE_ESTIMATE.test(id) && settle(id, before, options.label ?? id, waited) };
}

/** The undo step and the mark for unsaved work. Says whether the estimate changed. */
function settle(id: string, before: AppStore, label: string, waited: boolean): boolean {
  const after = useAppStore.getState();
  // Another estimate in front (file.new, file.open) has its own undo steps.
  if (after.activeDocumentId !== before.activeDocumentId) return true;
  const changed = CONTENT.filter(key => !sameValue(before[key], after[key]));
  if (!changed.length) {
    if (waited) {
      // The person may have saved meanwhile, so only the mark that this command set itself goes.
      const saved = before.documents.some(document => document.id === before.activeDocumentId && !document.isModified);
      if (saved && before.activeDocumentId) after.updateDocument(before.activeDocumentId, { isModified: false });
      return false;
    }
    // Calculating again makes new rows with the same content. Undo of a step without a difference does use up that step.
    const back = [...CONTENT, 'documents', ...(/^edit\.(un|re)do$/.test(id) ? [] : ['undoStack', 'redoStack'] as const)] as const;
    if (back.some(key => before[key] !== after[key])) useAppStore.setState(Object.fromEntries(back.map(key => [key, before[key]])) as Partial<AppStore>);
    return false;
  }
  const old = before.schedule, rates = effectiveTarieven(old);
  const other: ((typeof WITH_UNDO)[number] | 'activeBranchId')[] = WITH_UNDO.filter(key => !sameValue(old[key], after.schedule[key]));
  // The variant on the screen goes with the list it is in; choosing another one is no undo step by itself.
  if (other.includes('branches') || other.includes('branchesEnabled')) other.push('activeBranchId');
  if (after.undoStack === before.undoStack && after.redoStack === before.redoStack
    && (changed.includes('items') || other.length || !sameValue(rates, effectiveTarieven(after.schedule)))) {
    after.pushHistory(before.items, label, rates, Object.fromEntries(other.map(key => [key,
      key === 'branchesEnabled' ? old.branchesEnabled === true : key === 'currency' ? safeCurrency(old.currency) : old[key] ?? null])));
  }
  if (after.activeDocumentId) after.updateDocument(after.activeDocumentId, { isModified: true });
  return true;
}

const sentence = (text: string) => /[.!?]$/.test(text) ? text : `${text}.`;

export interface Call { command: string; params?: unknown }

/**
 * Several commands in a row, for an assistant and calc-cli. All of them are checked before the first one runs. When one
 * fails the ones before it stay, and the error says which these are and what they gave. The same when it takes too long,
 * or when the person brings another estimate to the front while a command waits: the next ones were not meant for that one.
 */
export async function executeAll(calls: Call[], options: Options = {}): Promise<unknown[]> {
  const several = calls.length > 1;
  calls.forEach((call, index) => {
    try { prepare(call.command, call.params, options); } catch (error) {
      throw new Error(several ? `Nothing was run. Command ${index + 1}: ${(error as Error).message}` : (error as Error).message);
    }
  });
  const results: unknown[] = [];
  const front = () => useAppStore.getState().activeDocumentId;
  const started = Date.now();
  let meant = front();
  for (const [index, call] of calls.entries()) {
    try {
      if (index && front() !== meant) throw new Error('not run, because another estimate came to the front.');
      if (index && Date.now() - started > NO_NEXT_AFTER) throw new Error('not run, because those before it took too long. Run the rest in a new call.');
      results.push((await execute(call.command, call.params, options)).result);
      if (call.command.startsWith('file.')) meant = front();
    } catch (error) {
      const why = (error as Error).message;
      if (!several) throw error;
      throw new Error(index === 0 ? `Command 1: ${sentence(why)} Nothing after it was run.`
        : `Command ${index + 1}: ${sentence(why)} The ${index} before it did run and stay; nothing after it was run. Their results: ${JSON.stringify(results).slice(0, 4000)}`);
    }
  }
  return results;
}

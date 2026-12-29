// Asking OK or Cancel. Do not call `window.confirm` anywhere else: in the desktop app
// the Tauri dialog plugin replaces it by a function that answers later, with a Promise.
// `if (!window.confirm(…)) return;` then always goes on, also after Cancel.

type Answer = boolean | Promise<boolean>;

/** The answer itself in the browser, a Promise of it in the desktop app. A question that fails counts as Cancel. */
export function askConfirm(message: string): Answer {
  const answer = window.confirm(message) as unknown;
  if (!(answer instanceof Promise)) return answer === true;
  return answer.then((ok) => ok === true, (error) => { console.error('[confirm]', error); return false; });
}

/** Go on with an answer: at once if it is there, otherwise when it comes. */
export function whenAnswered(answer: Answer, go: (ok: boolean) => void): void {
  if (typeof answer === 'boolean') go(answer);
  else void answer.then(go);
}

/** For an event handler: `yes` runs only after OK, `no` after Cancel. Nothing to ask (`false`): `yes` runs at once. */
export function confirmThen(question: string | false, yes: () => void, no?: () => void): void {
  whenAnswered(question === false || askConfirm(question), (ok) => { if (ok) yes(); else no?.(); });
}

/** For an async function: `if (!await confirmDialog(…)) return;` */
export async function confirmDialog(message: string): Promise<boolean> {
  return askConfirm(message);
}

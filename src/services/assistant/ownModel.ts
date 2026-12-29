import i18next from 'i18next';
import { allowsExternalServices } from '@/services/buildFlags';

/**
 * An AI model of the user's own for the assistant. The requests and the key are on the desktop side
 * (src-tauri/src/ai_model.rs): the key is in the credential store of the operating system and never comes back here.
 * These settings hold no secret.
 */
export type OwnModelProvider = 'anthropic' | 'openai' | 'local' | 'other';
export interface OwnModel {
  provider: OwnModelProvider;
  /** Only for `local` and `other`; empty for `local` = Ollama's usual address. */
  address: string;
  model: string;
}
export interface ModelTurn { role: 'user' | 'assistant'; content: string }

export const OLLAMA_ADDRESS = 'http://localhost:11434';
/** Suggestions; any name can be typed. */
export const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const PROVIDERS: OwnModelProvider[] = ['anthropic', 'openai', 'local', 'other'];

/** A key needs the credential store of the desktop, so a browser cannot connect a model. */
export function ownModelAvailable(): boolean {
  return allowsExternalServices() && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** The connected model, or null when it is missing or incomplete in the settings. */
export function usableOwnModel(value: OwnModel | null | undefined): OwnModel | null {
  if (!value || !PROVIDERS.includes(value.provider) || !value.model?.trim()) return null;
  if (value.provider === 'other' && !value.address?.trim()) return null;
  return { provider: value.provider, address: value.address ?? '', model: value.model.trim() };
}

/** Who gets the question, as the user knows it. */
export function ownModelName({ provider, address }: OwnModel): string {
  if (provider === 'anthropic') return 'Claude (Anthropic)';
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'local') return 'Ollama';
  try { return new URL(address.trim()).host || address; } catch { return address; }
}

/** Where the estimate goes. Ollama can also pass a question on: its models with "cloud" in the name run elsewhere. */
export function ownModelPrivacy(own: OwnModel): string {
  return own.provider === 'local' && !/cloud$/i.test(own.model.trim())
    ? i18next.t('settings:aiModel.staysLocal')
    : i18next.t('settings:aiModel.sendsTo', { name: ownModelName(own) });
}

async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  return (await import('@tauri-apps/api/core')).invoke<T>(command, args);
}

/** Without `key` the saved key is used; a key given here is only tried, not saved. */
export function askOwnModel(choice: OwnModel, system: string, messages: ModelTurn[], key?: string): Promise<{ text: string; truncated: boolean }> {
  return invoke('ai_model_ask', { choice, system, messages, key });
}
export function hasOwnModelKey(choice: OwnModel): Promise<boolean> {
  return invoke('ai_model_has_key', { choice });
}
/** An empty key removes the saved one. */
export function saveOwnModelKey(choice: OwnModel, key: string): Promise<void> {
  return invoke('ai_model_set_key', { choice, key });
}

const ERROR_TEXTS: Record<string, string> = {
  address: 'errAddress', key: 'errKey', keyStore: 'errKeyStore', unreachable: 'errUnreachable', model: 'errModel', quota: 'errQuota', busy: 'errBusy', tooLarge: 'errTooLarge',
};
/** What went wrong and what to do about it. */
export function describeOwnModelError(own: OwnModel, error: unknown): string {
  const { code, detail } = (error && typeof error === 'object' ? error : {}) as { code?: string; detail?: string };
  const address = own.provider === 'local' ? own.address.trim() || OLLAMA_ADDRESS : ownModelName(own);
  return i18next.t(`settings:aiModel.${ERROR_TEXTS[code ?? ''] ?? 'errOther'}`, {
    name: ownModelName(own), address, model: own.model, detail: detail || (error as Error)?.message || String(code ?? error),
  });
}

// ── Prices ──────────────────────────────────────────────────────────────

/** Every way to read the numbers in a text: "1.234,56", "1,234.56" and "1 234,56". */
function numbersIn(text: string): number[] {
  const tokens = [...text.matchAll(/\d[\d.,]*/g), ...text.matchAll(/\d{1,3}(?:[ \u00a0\u202f'’]\d{3})+(?:[.,]\d+)?/g)].map(m => m[0].replace(/[^\d.,]/g, ''));
  return tokens.flatMap(token => [Number(token.replace(/\./g, '').replace(',', '.')), Number(token.replace(/,/g, ''))]).filter(Number.isFinite);
}
const cents = (value: number) => Math.round(value * 100);

/**
 * Prices in a proposal that are neither in the questions of the user nor on a line of the estimate: the model
 * calculated or made them up, so the user has to check them.
 */
export function pricesFromModel(
  actions: { type: string; [key: string]: unknown }[],
  questions: string[],
  items: { nr: string; normUnitPrice: number | null }[],
): { name: string; price: number }[] {
  const known = new Set([...questions.flatMap(numbersIn), ...items.flatMap(item => item.normUnitPrice ?? [])].map(cents));
  return actions.flatMap(action => {
    const isPrice = action.type === 'update' && String(action.veld).toLowerCase() === 'prijs';
    // On a line in hours the price is not used; the rate group gives the wage.
    const isLine = action.type === 'add_regel' && String(action.eenheid ?? '').toLowerCase() !== 'uur';
    const price = isPrice ? action.waarde : isLine ? action.prijs : null;
    if (typeof price !== 'number' || price === 0 || known.has(cents(price))) return [];
    return [{ name: String(isPrice ? action.nr : action.omschrijving ?? ''), price }];
  });
}

export function modelPriceNote(prices: { name: string; price: number }[], money: (value: number) => string): string {
  if (!prices.length) return '';
  const list = prices.map(({ name, price }) => `- ${name}: ${money(price)}`).join('\n');
  return `${i18next.t('settings:aiModel.priceCheck')}\n${list}`;
}

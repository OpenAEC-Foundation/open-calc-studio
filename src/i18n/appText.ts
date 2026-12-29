// Files carry no marker for a text the app wrote itself, so it is recognised by its
// words: the English fallback, or the text of a UI language that is loaded now.
import i18next from 'i18next';

/** Capitals, spaces and a colon at the end make no difference. */
export const foldCaption = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').replace(/\s*[:：]\s*$/, '').trim().toLocaleLowerCase();

/** True when `text` is what the app writes for `workspace.<key>`, in any language loaded now. */
export function isAppText(text: string, key: string, english: string): boolean {
  const languages = i18next.isInitialized ? Object.keys(i18next.store?.data ?? {}) : [];
  const wanted = foldCaption(text);
  return [english, ...languages.map(language => i18next.getResource(language, 'common', `workspace.${key}`))]
    .some(name => typeof name === 'string' && foldCaption(name) === wanted);
}

import i18next from 'i18next';
import { formatDecimals } from '@/utils/formatting';
import { uiText } from '@/i18n/uiText';
import { parseLocalBudgetCommand } from './assistantActions';

/**
 * De antwoorden die de assistent zonder AI-dienst zelf uit de begroting geeft.
 *
 * De volgorde van de herkenning telt: een vraag als "wat is het duurste
 * hoofdstuk?" bevat ook "hoofdstuk", en "hoeveel uren zitten er in totaal in?"
 * bevat ook "totaal". De specifiekere vraag gaat daarom altijd voor op de
 * algemene (totaal, hoofdstukkenlijst).
 *
 * Vrij getypte vragen worden herkend in het Engels en Nederlands (en "m²" in
 * elke taal). De voorbeeldknoppen van de chat werken in elke taal: hun tekst
 * wordt letterlijk herkend.
 */

export type LocalQuestion = 'perArea' | 'mostExpensive' | 'hours' | 'total' | 'chapters';

export interface LocalAnswerContext {
  chapters: { code: string; description: string; total: number }[];
  /** Bruto vloeroppervlak (kengetal "BVO"), als dat is ingevuld. */
  bvo: number | undefined;
  /** Totaal aantal arbeidsuren van alle regels (zoals het urenoverzicht telt). */
  hours: number;
  formatMoney: (value: number) => string;
}

const QUESTIONS: [LocalQuestion, RegExp][] = [
  // m², m2, m^2, sq m, square metre/meter, vierkante meter, BVO, floor area
  ['perArea', /\bm²|\bm\^?2\b|\bsq\.? ?m\b|square met(?:er|re)|vierkante met(?:er|ers)\b|\bbvo\b|floor area/],
  ['mostExpensive', /\b(?:duurste?|grootste|most expensive|largest|biggest|costliest|expensive)\b/],
  ['hours', /\b(?:uren|uur|manuren|hours?|man-?hours)\b/],
  ['total', /\b(?:totaal|totale|kosten|kost|prijs|total|costs?|prices?)\b/],
  ['chapters', /\b(?:hoofdstuk(?:ken)?|overzicht|chapters?|overview)\b/],
];

/** Voorbeeldknoppen van de chat met de vraag die ze stellen. */
const CHIPS: [string, LocalQuestion][] = [['chat.chip1', 'mostExpensive'], ['chat.chip2', 'hours']];

const normalize = (text: string) => text.toLowerCase().trim().replace(/[\s?？؟!！.。]+$/u, '');

/** Welke lokale vraag de tekst stelt, of null als het geen bekende vraag is. */
export function classifyLocalQuestion(text: string): LocalQuestion | null {
  const asked = normalize(text);
  const chip = CHIPS.find(([key]) => i18next.exists(key) && normalize(i18next.t(key)) === asked);
  if (chip) return chip[1];
  const lower = text.toLowerCase();
  return QUESTIONS.find(([, pattern]) => pattern.test(lower))?.[0] ?? null;
}

/** De voorbeeldopdracht "voeg een regel toe", maar alleen als de lokale grammatica hem begrijpt. */
export function localAddLineExample(parent: string, price: string): string | null {
  const example = uiText('chat.example', 'Add under {{parent}} a line: 12 m³ Concrete C30 at {{price}}', { parent, price });
  return parseLocalBudgetCommand(example) ? example : null;
}

function helpText(formatMoney: (value: number) => string): string {
  const help = i18next.t('chat.localHelp', { q1: i18next.t('chat.chip1'), q2: i18next.t('chat.chip2') });
  const example = localAddLineExample('21.01', formatMoney(145));
  return example ? `${help}\n\n${i18next.t('chat.localHelpAddLine', { example })}` : help;
}

/** Het lokale antwoord op een vraag; de uitleg als de vraag niet herkend wordt. */
export function localAnswer(text: string, ctx: LocalAnswerContext): string {
  const { chapters, bvo, hours, formatMoney } = ctx;
  const total = chapters.reduce((s, c) => s + c.total, 0);
  const fmtTotal = formatMoney(total);
  const chapterList = chapters.map(c => `- ${c.code} ${c.description}: ${formatMoney(c.total)}`).join('\n');
  switch (classifyLocalQuestion(text)) {
    case 'perArea':
      return bvo && bvo > 0
        ? i18next.t('chat.localBvo', { bvo, value: formatMoney(total / bvo) })
        : i18next.t('chat.localNoBvo');
    case 'mostExpensive': {
      const sorted = [...chapters].sort((a, b) => b.total - a.total);
      const list = sorted.slice(0, 5).map((c, i) => `${i + 1}. ${c.code} ${c.description}: ${formatMoney(c.total)} (${total ? Math.round(c.total / total * 100) : 0}%)`).join('\n');
      return i18next.t('chat.localTop', { list });
    }
    case 'hours':
      return i18next.t('chat.localHours', { hours: formatDecimals(hours, 0, 1) || '0' });
    case 'total':
      return i18next.t('chat.localTotal', { total: fmtTotal, list: chapterList });
    case 'chapters':
      return i18next.t('chat.localChapters', { count: chapters.length, list: chapterList, total: fmtTotal });
    default:
      return helpText(formatMoney);
  }
}

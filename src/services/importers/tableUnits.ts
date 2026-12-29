import i18next from 'i18next';
import type { CostUnit } from '@/types/costModel';
import { matchUnit, REC20_UNITS } from './core';

/**
 * Units in a free-form Excel or CSV table (#353). `matchUnit` knows the Dutch
 * spelling; a table can come from any country. A unit that is in neither list
 * stays as written, with a notice, so 556 modules never turn into 556 hours.
 */
const TABLE_UNITS: Record<string, CostUnit> = {
  // French
  un: 'st', 'unité': 'st', 'unités': 'st', unite: 'st', unites: 'st', 'pièce': 'st', 'pièces': 'st', piece: 'st', pieces: 'st', 'pce': 'st', pces: 'st',
  ml: 'm', 'mètre': 'm', 'mètres': 'm', j: 'dgn', jr: 'dgn', jrs: 'dgn', jour: 'dgn', jours: 'dgn',
  forf: 'ls', forfait: 'ls', fft: 'ls', heure: 'uur', heures: 'uur', sem: 'week', semaine: 'week', semaines: 'week', mois: 'mnd',
  t: 'ton', tonne: 'ton', tonnes: 'ton',
  // Spanish
  ud: 'st', uds: 'st', ut: 'st', unidad: 'st', unidades: 'st', pa: 'post', hr: 'uur', hrs: 'uur', hora: 'uur', horas: 'uur',
  'día': 'dgn', 'días': 'dgn', dia: 'dgn', dias: 'dgn', jor: 'dgn', jornada: 'dgn', semana: 'week', semanas: 'week', mes: 'mnd', meses: 'mnd', tn: 'ton', tm: 'ton',
  // German
  stck: 'st', 'stück': 'st', lfm: 'm', qm: 'm²', cbm: 'm³', std: 'uur', stunde: 'uur', stunden: 'uur', tag: 'dgn', tage: 'dgn', woche: 'week', wochen: 'week', monat: 'mnd', monate: 'mnd', psch: 'ls',
  // English
  pc: 'st', pcs: 'st', ea: 'st', each: 'st', unit: 'st', units: 'st', hour: 'uur', hours: 'uur', day: 'dgn', days: 'dgn', weeks: 'week', month: 'mnd', months: 'mnd',
};

const plain = (text: string): string => text.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

/** Words that only occur in the headings of a Dutch table, where "u" is an hour. */
const DUTCH_HEADERS = /^(omschr|benaming|eenh|hoev|hvh|aantal|arbeid|loon|materiaal|materieel|bedrag|totaal|subtotaal|prijs)/;
/** The same for French, Spanish, Catalan, Portuguese and Italian tables, where "u" is a piece. */
const ROMANCE_HEADERS = /^(designac|designation|libelle|unites?$|unita|unid|quantite|quantita|quantid|qte|fourniture|pose$|prix|montant|materiel$|materiaux|resumen|descripc|concepto|medicion|cantidad|precio|preco|preu|prezzo|importe?$|descrizione)/;
/** True when a heading of the table is French, Spanish, Catalan, Portuguese or Italian. */
export const hasRomanceHeading = (headers: string[]): boolean => headers.some((header) => ROMANCE_HEADERS.test(plain(header)));

/** Units that point one way when the headings do not. */
const DUTCH_UNITS = new Set(['uur', 'uren', 'st', 'stk', 'stuk', 'stuks', 'dgn', 'dag', 'dagen', 'wk', 'weken', 'mnd', 'maand', 'pst']);
const ROMANCE_UNITS = new Set(['ml', 'j', 'jour', 'jours', 'forf', 'forfait', 'fft', 'ens', 'ensemble', 'ud', 'uds', 'h', 'dia', 'pa']);

/** Is "u" an hour (Dutch) or a piece in this table? `sure` is false unless the headings say so: other units and the language of the app only make it likely. */
export function readBareU(headers: string[], units: Iterable<string>): { unit: CostUnit; sure: boolean } {
  const count = (values: Iterable<string>, test: (value: string) => boolean) => [...new Set([...values].map(plain))].filter(test).length;
  // A bilingual heading, "Omschrijving / Désignation", counts for both.
  const words = headers.flatMap((header) => header.split(/[/|()]/));
  const dutch = count(words, (h) => DUTCH_HEADERS.test(h)), romance = count(words, (h) => ROMANCE_HEADERS.test(h));
  if (dutch !== romance) return { unit: dutch > romance ? 'uur' : 'st', sure: dutch === 0 || romance === 0 };
  const written = [...units].map((unit) => unit.replace(/\.$/, ''));
  const others = count(written, (u) => DUTCH_UNITS.has(u)) - count(written, (u) => ROMANCE_UNITS.has(u));
  if (others !== 0) return { unit: others > 0 ? 'uur' : 'st', sure: false };
  // Without an interface (SDK, tests) the storage language, Dutch, applies.
  return { unit: (i18next.language ?? 'nl').startsWith('nl') ? 'uur' : 'st', sure: false };
}

/** The unit of a table cell, or null when it has no equivalent here. `bareU` is what "u" means in this table. */
export function matchTableUnit(raw: string, bareU: CostUnit): CostUnit | null {
  const key = raw.trim().toLowerCase().replace(/\.$/, '');
  if (key === 'u') return bareU;
  return matchUnit(raw) ?? TABLE_UNITS[key] ?? REC20_UNITS[raw.trim().toUpperCase()] ?? null;
}

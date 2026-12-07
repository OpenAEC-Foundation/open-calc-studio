/**
 * Teksten die een planning-import in de begroting zet (#155): de planningsregel
 * in de notitie van een rij en de tekst van een mijlpaal. Gedeeld door de
 * IFC-lezer en de CSV-lezer, zodat beide dezelfde woorden gebruiken.
 */
import i18next from 'i18next';
import { uiText } from '../../i18n/uiText';

const language = (): string => (i18next.isInitialized && i18next.language) || 'en';

/** Een getal met hooguit twee decimalen, in de notatie van de app-taal. */
export function numberText(value: number): string {
  try {
    return new Intl.NumberFormat(language(), { maximumFractionDigits: 2 }).format(value);
  } catch {
    return String(Math.round(value * 100) / 100);
  }
}

/** '2027-03-11' of '2027-03-11T07:00:00' → een datum in de app-taal; '' zonder datum. */
export function dateText(raw: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((raw ?? '').trim());
  if (!match) return '';
  const date = new Date(Date.UTC(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3])));
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(language(), { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  } catch {
    return match[0];
  }
}

/**
 * De planningsregel van een taak: datums en duur in werkdagen. Zonder datums
 * alleen de duur; zonder duur niets.
 */
export function scheduleNote(start: string | null | undefined, finish: string | null | undefined, days: number | null): string {
  if (days == null) return '';
  const from = dateText(start);
  const to = dateText(finish);
  if (from && to) {
    return uiText('diagnostics.plannerIfcImporter.noteScheduled', 'Planned: {{start}} to {{finish}}. Working days: {{days}}.', { start: from, finish: to, days: numberText(days) });
  }
  return uiText('diagnostics.plannerIfcImporter.noteDuration', 'Working days: {{days}}.', { days: numberText(days) });
}

/** De tekstregel van een mijlpaal, met de datum als die er is. */
export function milestoneText(name: string, date: string | null | undefined): string {
  const shown = dateText(date);
  return shown
    ? uiText('diagnostics.plannerIfcImporter.milestoneOn', 'Milestone: {{name}} ({{date}})', { name, date: shown })
    : uiText('diagnostics.plannerIfcImporter.milestone', 'Milestone: {{name}}', { name });
}

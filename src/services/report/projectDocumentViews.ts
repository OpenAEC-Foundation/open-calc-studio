/**
 * Welke Spaanse projectdocumenten er zijn (#161) en in welke landen het lint
 * ze aanbiedt. Los van projectDocuments.ts, zodat het lint en de helpzoeker
 * de rekenkant niet hoeven te laden.
 */
import type { CostSchedule, ReportSignatures } from '@/types/costModel';

export const PROJECT_DOCUMENT_VIEWS = [
  'mediciones', 'presupuestoMediciones', 'presupuesto', 'resumen',
  'cuadroPrecios1', 'cuadroPrecios2', 'justificacionPrecios', 'listadoRecursos',
] as const;
export type ProjectDocumentView = (typeof PROJECT_DOCUMENT_VIEWS)[number];

export function isProjectDocumentView(view: unknown): view is ProjectDocumentView {
  return (PROJECT_DOCUMENT_VIEWS as readonly unknown[]).includes(view);
}

const COUNTRIES = new Set(['ES', 'MX']);

/** Spanje en Mexico: daar horen deze documenten bij een begroting. */
export function countryHasProjectDocuments(country: string | null | undefined): boolean {
  return !!country && COUNTRIES.has(country.toUpperCase());
}

/**
 * Ondertekening onder het Resumen zonder eigen keuze: plaats en datum, en
 * "Opgesteld door" met de auteur, zoals een Spaans resumen meestal eindigt.
 */
export const DEFAULT_REPORT_SIGNATURES: ReportSignatures = {
  placeDate: true, place: '', prepared: true, preparedBy: '', approved: false, approvedBy: '', client: false,
};

/** De ondertekening van het project: de eigen keuze, of de standaard. */
export function reportSignaturesOf(schedule: Partial<Pick<CostSchedule, 'reportSignatures'>>): ReportSignatures {
  return { ...DEFAULT_REPORT_SIGNATURES, ...schedule.reportSignatures };
}

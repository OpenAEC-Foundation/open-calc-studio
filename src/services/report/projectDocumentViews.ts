/**
 * Welke Spaanse projectdocumenten er zijn (#161) en in welke landen het lint
 * ze aanbiedt. Los van projectDocuments.ts, zodat het lint en de helpzoeker
 * de rekenkant niet hoeven te laden.
 */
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

/**
 * "Uitleg over deze kolom" (rechtsklik op een kolomkop): welke hulppagina en
 * welk kopje (`##`, telt vanaf 0) een kolom uitlegt. De hulppagina springt
 * naar de tabelrij met de naam van de kolom; staat die er niet, dan naar het
 * kopje. NL en EN hebben dezelfde kopjes in dezelfde volgorde (columnHelp.test.ts).
 */
export interface ColumnHelpTarget {
  topicId: string;
  section: number;
}

// columns.md: 0 Rekenregel en post · 1 Kolommen in elke weergave · 2 UI-1 · 3 Simple
// columns-ui2.md: 0 Kolommen · 1 Loon … Onderaann. · 2 Kosten e/d · 3 Uren · 4 Waarom
const COMMON = new Set(['sortIndex', 'rowType', 'rowNumber', 'description', 'quantity', 'unit', 'branch', 'resourceType']);
const UI2_SPLIT = new Set(['arbeidTotal', 'materiaalTotal', 'materieelTotal', 'stelpostTotal', 'onderaannemingTotal']);

export function columnHelpTarget(colKey: string, gridView: string): ColumnHelpTarget {
  if (COMMON.has(colKey)) return { topicId: 'columns', section: 1 };
  if (gridView === 'wpcalc') {
    if (colKey === 'uren') return { topicId: 'columns-ui2', section: 3 };
    if (colKey === 'kostenEd') return { topicId: 'columns-ui2', section: 2 };
    if (UI2_SPLIT.has(colKey)) return { topicId: 'columns-ui2', section: 1 };
    return { topicId: 'columns-ui2', section: 0 };
  }
  if (gridView === 'simple') return { topicId: 'columns', section: 3 };
  return { topicId: 'columns', section: 2 };
}

const normal = (text: string | null | undefined) => (text ?? '').toLocaleLowerCase().replace(/[.\s]/g, '');

/**
 * Het element om naartoe te springen in een geopende hulppagina: de tabelrij
 * waarvan de eerste cel de kolomnaam is (binnen het kopje), anders het kopje.
 */
export function findHelpTarget(article: HTMLElement, section?: number, term?: string): HTMLElement | null {
  const headings = Array.from(article.querySelectorAll('h3'));
  const start = section != null ? headings[section] ?? null : null;
  const end = start ? headings[headings.indexOf(start) + 1] ?? null : null;
  if (term) {
    const want = normal(term);
    for (const row of Array.from(article.querySelectorAll('tr'))) {
      if (start && !(start.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (end && !(end.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING)) continue;
      const first = row.querySelector('td');
      if (first && normal(first.textContent) === want) return row;
    }
  }
  return start;
}

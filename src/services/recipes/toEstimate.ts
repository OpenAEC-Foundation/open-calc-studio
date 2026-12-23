/**
 * Een doorgerekend recept als rijen voor een begroting: één post met de regels
 * van het recept eronder. Zuiver rekenwerk; het invoegen zelf doet de app.
 */
import type { CostItem } from '../../types/costModel';
import type { RecipeEvaluation } from './types';

export interface RecipePlacement {
  /** Ouder van de nieuwe post (een hoofdstuk), of `null` voor het hoogste niveau. */
  parentId: string | null;
  /** Diepte van de nieuwe post; de regels komen één niveau dieper. */
  depth: number;
  /** Omschrijving van de post; zonder: de naam van het recept. */
  description?: string;
  /** Variant waarin de post en zijn regels komen. */
  branchId?: string;
}

export interface RecipeIdSource {
  id: () => string;
  ifcGuid?: () => string;
}

/**
 * De post en regels uit `evaluation.items`, met eigen id's en op de gevraagde
 * plek. De volgorde binnen de lijst is post, dan regels; de begroting zet ze
 * bij het doorrekenen achteraan onder hun ouder.
 */
export function recipeEstimateItems(evaluation: RecipeEvaluation, placement: RecipePlacement, ids: RecipeIdSource): CostItem[] {
  const [post, ...regels] = evaluation.items;
  if (!post) return [];
  const postId = ids.id();
  const withPlace = (item: CostItem, id: string, parentId: string | null, depth: number, sortOrder: number): CostItem => ({
    ...item,
    id, parentId, depth, sortOrder,
    ifcGuid: ids.ifcGuid ? ids.ifcGuid() : item.ifcGuid,
    ...(placement.branchId ? { branchId: placement.branchId } : {}),
  });
  return [
    // Achteraan onder de ouder: een hoge volgorde; het doorrekenen nummert opnieuw.
    { ...withPlace(post, postId, placement.parentId, placement.depth, Number.MAX_SAFE_INTEGER), description: placement.description ?? post.description },
    ...regels.map((regel, index) => withPlace(regel, ids.id(), postId, placement.depth + 1, index)),
  ];
}

/**
 * Waar een nieuwe post hoort bij de gekozen rij: in het hoofdstuk van die rij
 * (of in de rij zelf als dat een hoofdstuk is), anders op het hoogste niveau.
 */
export function recipePlacementFor(items: readonly CostItem[], activeItemId: string | null | undefined): Pick<RecipePlacement, 'parentId' | 'depth'> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  let current = activeItemId ? byId.get(activeItemId) : undefined;
  while (current && current.rowType !== 'chapter' && !seen.has(current.id)) {
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return current && current.rowType === 'chapter' ? { parentId: current.id, depth: current.depth + 1 } : { parentId: null, depth: 0 };
}

/**
 * Onder welke variant de varianten van een recept komen: die van het hoofdstuk
 * `parentId`, of van de dichtstbijzijnde rij erboven met een eigen variant.
 * Anders is het hoofdstuk verborgen zodra je de receptvariant kiest. `null` =
 * het hoofdstuk hoort bij alle varianten.
 */
export function recipeVariantParent(items: readonly CostItem[], parentId: string | null): string | null {
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  for (let row = parentId ? byId.get(parentId) : undefined; row && !seen.has(row.id); row = row.parentId ? byId.get(row.parentId) : undefined) {
    seen.add(row.id);
    if (row.branchId && row.branchId !== 'main') return row.branchId;
  }
  return null;
}

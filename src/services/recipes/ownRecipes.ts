/**
 * Eigen recepten van de gebruiker: JSON-bestanden die naast de meegeleverde
 * recepten in de app staan. Hetzelfde bestand werkt in de library, de
 * rekenservice en de MCP-server.
 */
import type { CostRecipe } from './types';
import { validateRecipe } from './validate';
import { listRecipes } from './library';

const STORAGE_KEY = 'ocs-own-cost-recipes';

export interface OwnRecipeResult {
  recipe?: CostRecipe;
  /** Waarom het bestand geen bruikbaar recept is; leeg als het goed is. */
  errors: string[];
}

/** Leest één recept uit de tekst van een JSON-bestand en controleert het. */
export function parseRecipeFile(text: string): OwnRecipeResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { errors: ['The file is not valid JSON.'] };
  }
  const errors = validateRecipe(data);
  if (errors.length > 0) return { errors };
  const recipe = data as CostRecipe;
  if (listRecipes().some((r) => r.id === recipe.id)) return { errors: [`The id "${recipe.id}" belongs to a built-in recipe. Choose another id.`] };
  return { recipe, errors: [] };
}

/** De tekst van een recept als JSON-bestand. */
export function recipeFileText(recipe: CostRecipe): string {
  return JSON.stringify(recipe, null, 2) + '\n';
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** De opgeslagen eigen recepten; een beschadigd of ongeldig recept valt weg. */
export function loadOwnRecipes(): CostRecipe[] {
  const raw = storage()?.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((entry): entry is CostRecipe => validateRecipe(entry).length === 0);
  } catch {
    return [];
  }
}

function save(recipes: CostRecipe[]): CostRecipe[] {
  const store = storage();
  // Niet stil niets doen: dan staat er "bewaard" terwijl het recept weg is.
  if (!store) throw new Error('This browser does not allow storage.');
  store.setItem(STORAGE_KEY, JSON.stringify(recipes));
  return recipes;
}

/** Voegt een eigen recept toe; een recept met hetzelfde id wordt vervangen. Gooit een fout als bewaren niet lukt. */
export function saveOwnRecipe(recipe: CostRecipe): CostRecipe[] {
  return save([...loadOwnRecipes().filter((r) => r.id !== recipe.id), recipe]);
}

export function removeOwnRecipe(id: string): CostRecipe[] {
  return save(loadOwnRecipes().filter((r) => r.id !== id));
}

// Labour from a cost recipe is an ordinary labour line: hours × the rate of its group or its own rate.
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { regelHours } from '@/services/calculation/labourHours';
import { evaluateRecipe, getRecipe, recipeEstimateItems } from '@/services/recipes';
import type { RecipeContext } from '@/services/recipes';
import { freshEstimate, store } from './commandsHelper';

const initial = useAppStore.getState();
const labourLines = () => store().items.filter((i) => i.rowType === 'regel' && i.resourceType === 'arbeid');
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** The timber joist floor in the estimate. */
function insert(context: RecipeContext = {}) {
  const evaluation = evaluateRecipe(getRecipe('houten-balklaag')!, {}, { tarieven: effectiveTarieven(store().schedule), ...context });
  store().setItems([...store().items, ...recipeEstimateItems(evaluation, { parentId: null, depth: 0 }, { id: () => crypto.randomUUID() })]);
  return evaluation;
}

beforeEach(() => {
  useAppStore.setState(initial, true);
  freshEstimate();
});

describe('labour of a cost recipe in the estimate', () => {
  it('recipe labour on a rate group follows a later change of that rate', () => {
    expect(effectiveTarieven(store().schedule).A).toBe(64);
    insert();
    const labour = labourLines();
    expect(labour).toHaveLength(2);
    for (const line of labour) expect(line).toMatchObject({ tariefGroep: 'A', normQuantity: 1, normUnitPrice: null });

    store().updateTarieven({ A: 128, B: 43, C: 82 });
    labourLines().forEach((line, n) => expect(line.total).toBeCloseTo(labour[n].total * 2, 6));
  });

  it('the amount and the hours are those of the recipe', () => {
    const evaluation = insert();
    expect(sum(labourLines().map((l) => l.total))).toBeCloseTo(evaluation.perResourceType.arbeid, 9);
    expect(sum(labourLines().map(regelHours))).toBeCloseTo(evaluation.labourHours, 9);
    expect(evaluation.lines.find((l) => l.id === 'arbeid-balken')).toMatchObject({ unitPrice: 64, priceSource: 'tariff' });
  });

  it('labour with its own rate keeps that rate', () => {
    insert({ prices: { 'arbeid-balken': 70 } });
    const own = labourLines().find((l) => l.labourRate != null)!;
    expect(own).toMatchObject({ labourRate: 70, tariefGroep: null, normQuantity: 1, normUnitPrice: null });
    expect(own.total).toBeCloseTo(3.04 * 70, 6);
    store().updateTarieven({ A: 128, B: 43, C: 82 });
    expect(store().items.find((i) => i.id === own.id)!.total).toBeCloseTo(3.04 * 70, 6);
  });
});

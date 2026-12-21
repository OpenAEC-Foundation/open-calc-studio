// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  compareRecipeVariants, evaluateFormula, evaluateRecipe, getRecipe, listRecipes, validateRecipe,
  type CostRecipe,
} from '../lib/core';

const recipe = (id: string) => getRecipe(id)!;
const line = (e: ReturnType<typeof evaluateRecipe>, id: string) => e.lines.find(l => l.id === id)!;

describe('recipe formulas', () => {
  it('follows the usual order of operations', () => {
    expect(evaluateFormula('2 + 3 * 4 ^ 2', {})).toBe(50);
    expect(evaluateFormula('-2 ^ 2', {})).toBe(-4);
    expect(evaluateFormula('(a + b) / 2', { a: 3, b: 5 })).toBe(4);
    expect(evaluateFormula('roundup(3.8, 0.3)', {})).toBeCloseTo(3.9, 10);
    expect(evaluateFormula('ceil(5400 / 600) + 1', {})).toBe(10);
    expect(evaluateFormula("if(k == 'ja' and n > 1, 10, 20)", { k: 'ja', n: 2 })).toBe(10);
  });

  it('refuses unknown names, division by zero and anything that is not a formula', () => {
    expect(() => evaluateFormula('a + 1', {})).toThrow(/Unknown name/);
    expect(() => evaluateFormula('1 / 0', {})).toThrow(/Division by zero/);
    expect(() => evaluateFormula('constructor', {})).toThrow(/Unknown name/);
    expect(() => evaluateFormula('process.exit(1)', {})).toThrow();
    expect(() => evaluateFormula('toString()', {})).toThrow(/Unknown function/);
    expect(() => evaluateFormula('1 +', {})).toThrow();
  });
});

describe('built-in cost recipes', () => {
  it('runs without a DOM and every recipe is valid with its defaults', () => {
    expect(typeof document).toBe('undefined');
    const all = listRecipes();
    expect(all.map(r => r.id)).toEqual(['houten-balklaag', 'prefab-betonpaal', 'stalen-buispaal']);
    for (const r of all) {
      expect(validateRecipe(r)).toEqual([]);
      const e = evaluateRecipe(r);
      expect(e.issues.filter(i => i.severity === 'error')).toEqual([]);
      expect(e.valid).toBe(true);
      expect(e.total).toBeGreaterThan(0);
      // Het bedrag komt uit de rekenkern: de post telt op tot de som van de regels.
      expect(e.items[0].total).toBeCloseTo(e.total, 6);
    }
  });

  it('timber joist floor: the hand calculation', () => {
    // L 3,6 m × B 5,4 m; balken 71×196 h.o.h. 600; oplegging 100 mm; C24.
    // n = ceil(5400/600)+1 = 10; balk 3,8 m → handelslengte 3,9 m
    // hout   10 × 3,9 × 0,071 × 0,196 = 0,542724 m³ × 550 = 298,4982
    // bevestiging 20 × 4,50 = 90
    // plaat  19,44 m² × 1,08 = 20,9952 × 14 = 293,9328
    // arbeid 38 m × 0,08 = 3,04 u × 64 = 194,56; 19,44 × 0,15 = 2,916 u × 64 = 186,624
    const e = evaluateRecipe(recipe('houten-balklaag'));
    expect(e.derived.n_balk).toBe(10);
    expect(e.derived.V_hout).toBeCloseTo(0.542724, 9);
    expect(line(e, 'balken').amount).toBeCloseTo(298.4982, 6);
    expect(line(e, 'bevestiging').amount).toBeCloseTo(90, 6);
    expect(line(e, 'plaat').amount).toBeCloseTo(293.9328, 6);
    expect(line(e, 'arbeid-balken').amount).toBeCloseTo(194.56, 6);
    expect(line(e, 'arbeid-plaat').amount).toBeCloseTo(186.624, 6);
    expect(e.labourHours).toBeCloseTo(5.956, 9);
    expect(e.total).toBeCloseTo(1063.615, 6);
    expect(e.outputQuantity).toBeCloseTo(19.44, 9);
    expect(e.costPerUnit).toBeCloseTo(1063.615 / 19.44, 6);
    expect(e.perResourceType.arbeid).toBeCloseTo(381.184, 6);
    expect(e.perResourceType.materiaal).toBeCloseTo(682.431, 6);
    expect(e.issues.map(i => i.code)).toEqual(['INDICATIVE_PRICE']);
  });

  it('precast concrete pile: the hand calculation', () => {
    // 20 palen 250×250 van 12 m: 240 m × 42 = 10080
    // heien 20 × (0,25 + 0,02 × 12) = 9,8 u × 285 = 2793; snellen 20 × 35 = 700; aanvoer 2500
    const e = evaluateRecipe(recipe('prefab-betonpaal'));
    expect(line(e, 'paal').amount).toBeCloseTo(10080, 6);
    expect(line(e, 'heien').amount).toBeCloseTo(2793, 6);
    expect(e.total).toBeCloseTo(16073, 6);
    expect(e.costPerUnit).toBeCloseTo(803.65, 6);
  });

  it('steel tube pile: mass, weld count and optional concrete', () => {
    const e = evaluateRecipe(recipe('stalen-buispaal'), { L: 18 });
    const massPerMetre = Math.PI * (219.1 - 8) * 8 * 7850 / 1e6;
    expect(e.derived.G_m).toBeCloseTo(massPerMetre, 9);
    expect(massPerMetre).toBeCloseTo(41.648, 2);
    expect(line(e, 'buis').quantity).toBeCloseTo(massPerMetre * 18 * 20, 6);
    // 18 m uit buizen van 12 m: één koppellas per paal.
    expect(line(e, 'koppellas').quantity).toBe(20);
    expect(line(e, 'beton').quantity).toBeCloseTo(Math.PI / 4 * 0.2031 ** 2 * 18 * 20 * 1.05, 9);

    const empty = evaluateRecipe(recipe('stalen-buispaal'), { vulling: 'nee' });
    expect(empty.lines.some(l => l.id === 'beton')).toBe(false);
    expect(empty.lines.some(l => l.id === 'koppellas')).toBe(false);
  });

  it('own prices win: by article code, by component, and tariffs', () => {
    const base = evaluateRecipe(recipe('houten-balklaag'));
    const e = evaluateRecipe(recipe('houten-balklaag'), {}, {
      prices: { 'NL.BOUW.H.002': 20, balken: 600 },
      tarieven: { A: 70 },
    });
    expect(line(e, 'plaat').unitPrice).toBe(20);
    expect(line(e, 'plaat').priceSource).toBe('priceList');
    expect(line(e, 'balken').unitPrice).toBe(600);
    expect(line(e, 'balken').priceSource).toBe('override');
    expect(line(e, 'arbeid-balken').unitPrice).toBe(70);
    expect(e.total).toBeGreaterThan(base.total);

    const fromLibrary = evaluateRecipe(recipe('houten-balklaag'), {}, {
      priceLibrary: [{ code: 'NL.BOUW.H.002', defaultUnitPrice: null, referenceUnitPrice: 16 }],
    });
    expect(line(fromLibrary, 'plaat').unitPrice).toBe(16);
  });

  it('marks every indicative value: recipe price, reference price and labour norm', () => {
    const defaults = evaluateRecipe(recipe('houten-balklaag'));
    expect(defaults.lines.every(l => l.indicative)).toBe(true);

    // Eigen prijs in de bibliotheek: geen richtwaarde; alleen een referentieprijs: wel.
    const own = evaluateRecipe(recipe('houten-balklaag'), {}, {
      priceLibrary: [{ code: 'NL.BOUW.H.002', defaultUnitPrice: 18, referenceUnitPrice: 14 }],
    });
    expect(line(own, 'plaat').indicative).toBe(false);
    const reference = evaluateRecipe(recipe('houten-balklaag'), {}, {
      priceLibrary: [{ code: 'NL.BOUW.H.002', defaultUnitPrice: null, referenceUnitPrice: 14 }],
    });
    expect(line(reference, 'plaat').indicative).toBe(true);

    // Alle prijzen en uurlonen zelf gegeven: de uren per meter komen nog uit het recept.
    const allPrices = evaluateRecipe(recipe('houten-balklaag'), {}, {
      prices: { balken: 600, bevestiging: 5, 'NL.BOUW.H.002': 18, 'arbeid-balken': 70, 'arbeid-plaat': 70 },
    });
    expect(allPrices.lines.filter(l => l.indicative).map(l => l.id)).toEqual(['arbeid-balken', 'arbeid-plaat']);
    expect(allPrices.issues.map(i => i.code)).toEqual(['INDICATIVE_PRICE']);

    // Een recept met geverifieerde prijzen en normen heeft geen richtwaarden.
    const verified = evaluateRecipe({ ...recipe('prefab-betonpaal'), priceStatus: 'verified' });
    expect(verified.lines.some(l => l.indicative)).toBe(false);
    expect(verified.issues).toEqual([]);
  });

  it('rounds line amounts half-up when asked, and totals the rounded lines', () => {
    const e = evaluateRecipe(recipe('houten-balklaag'), {}, { amountDecimals: 2 });
    expect(line(e, 'balken').amount).toBe(298.5);
    expect(line(e, 'plaat').amount).toBe(293.93);
    expect(line(e, 'arbeid-plaat').amount).toBe(186.62);
    expect(e.total).toBeCloseTo(298.5 + 90 + 293.93 + 194.56 + 186.62, 9);
  });

  it('never turns a mistake into a zero', () => {
    const outOfRange = evaluateRecipe(recipe('houten-balklaag'), { hoh: 50 });
    expect(outOfRange.valid).toBe(false);
    expect(outOfRange.costPerUnit).toBeNull();
    expect(outOfRange.issues[0].code).toBe('INVALID_PARAMETER');
    // Alleen de echte fout, geen tweede over een tussenwaarde die daardoor ontbreekt.
    expect(outOfRange.issues.filter(i => i.severity === 'error')).toHaveLength(1);

    expect(evaluateRecipe(recipe('houten-balklaag'), { onbekend: 1 }).issues[0].code).toBe('UNKNOWN_PARAMETER');
    expect(evaluateRecipe(recipe('houten-balklaag'), { sterkteklasse: 'C99' }).valid).toBe(false);
    expect(evaluateRecipe(recipe('houten-balklaag'), { b: 250, h: 200 }).issues.some(i => i.code === 'CONSTRAINT')).toBe(true);

    const noPrice: CostRecipe = { ...recipe('prefab-betonpaal') };
    noPrice.components = noPrice.components.map(c => c.id === 'snellen' ? { ...c, price: undefined, priceRef: 'X.1' } : c);
    const missing = evaluateRecipe(noPrice);
    expect(missing.valid).toBe(false);
    expect(missing.issues.some(i => i.code === 'MISSING_PRICE' && i.component === 'snellen')).toBe(true);
  });

  it('does not change the recipe or the parameters it is given', () => {
    const r = recipe('stalen-buispaal');
    const before = JSON.stringify(r);
    const params = Object.freeze({ L: 15 });
    evaluateRecipe(r, params);
    expect(JSON.stringify(r)).toBe(before);
  });
});

describe('comparing variants', () => {
  const variants = [
    { name: '71×196 h.o.h. 600', parameters: { b: 71, h: 196, hoh: 600 }, feasible: true },
    { name: '59×156 h.o.h. 400', parameters: { b: 59, h: 156, hoh: 400 }, feasible: false },
    { name: '71×221 h.o.h. 800', parameters: { b: 71, h: 221, hoh: 800 }, feasible: true },
    { name: '96×246 h.o.h. 1200', parameters: { b: 96, h: 246, hoh: 1200 }, feasible: true },
  ];

  it('ranks by cost per unit and names the cheapest that passes', () => {
    const c = compareRecipeVariants(recipe('houten-balklaag'), variants);
    const byName = Object.fromEntries(c.variants.map(v => [v.name, v]));
    const passing = c.variants.filter(v => v.rank != null);
    expect(passing).toHaveLength(3);
    const cheapest = passing.reduce((a, b) => a.evaluation.costPerUnit! <= b.evaluation.costPerUnit! ? a : b);
    expect(c.cheapest).toBe(cheapest.name);
    expect(byName[c.cheapest!].rank).toBe(1);
    expect(byName[c.cheapest!].difference).toBe(0);
    expect(c.allChecked).toBe(true);
    for (const v of passing) expect(v.difference).toBeCloseTo(v.evaluation.costPerUnit! - cheapest.evaluation.costPerUnit!, 9);
  });

  it('a variant that fails its checks is never the cheapest, however cheap', () => {
    const c = compareRecipeVariants(recipe('houten-balklaag'), variants);
    const failed = c.variants.find(v => v.name === '59×156 h.o.h. 400')!;
    expect(failed.rank).toBeNull();
    expect(failed.evaluation.issues.some(i => i.code === 'NOT_FEASIBLE')).toBe(true);
    const onlyFailing = compareRecipeVariants(recipe('houten-balklaag'), [variants[1]]);
    expect(onlyFailing.cheapest).toBeNull();
  });

  it('says so when variants were not checked, and skips invalid ones', () => {
    const c = compareRecipeVariants(recipe('prefab-betonpaal'), [
      { name: '250', parameters: { schacht: '250' } },
      { name: '320', parameters: { schacht: '320' } },
      { name: 'fout', parameters: { schacht: '999' } },
    ], {}, 'total');
    expect(c.allChecked).toBe(false);
    expect(c.cheapest).toBe('250');
    expect(c.variants.find(v => v.name === 'fout')!.rank).toBeNull();
    expect(c.variants.find(v => v.name === '320')!.difference).toBeCloseTo(240 * (64 - 42), 6);
  });
});

describe('recipe languages', () => {
  it('built-in recipes in English for every language but Dutch; the sums stay the same', () => {
    const nl = getRecipe('houten-balklaag', 'nl')!;
    const en = getRecipe('houten-balklaag', 'en')!;
    const de = getRecipe('houten-balklaag', 'de')!;
    expect(nl.name).toBe('Houten balklaag');
    expect(en.name).toBe('Timber joist floor');
    expect(de.name).toBe('Timber joist floor');
    expect(en.parameters.find(p => p.key === 'plaat')!.options!.map(o => o.label)).toEqual(['None', 'Board 18 mm']);
    expect(evaluateRecipe(en).total).toBeCloseTo(evaluateRecipe(nl).total, 9);
    expect(evaluateRecipe(en).lines.map(l => l.description)).toContain('Placing and fixing joists');
    // Elke tekst van elk meegeleverd recept heeft een Engelse versie.
    for (const r of listRecipes()) {
      const english = getRecipe(r.id, 'en')!;
      expect(validateRecipe(english)).toEqual([]);
      expect(english.name).not.toBe(r.name);
      english.parameters.forEach((p, i) => expect(p.label, p.key).not.toBe(r.parameters[i].label));
      english.components.forEach((c, i) => expect(c.description, c.id).not.toBe(r.components[i].description));
      (english.constraints ?? []).forEach((c, i) => expect(c.message).not.toBe(r.constraints![i].message));
    }
  });

  it('messages in Dutch or English', () => {
    const r = recipe('houten-balklaag');
    expect(evaluateRecipe(r, { hoh: 50 }, { language: 'nl' }).issues[0].message).toBe('Hart-op-hartafstand: 50 is kleiner dan het minimum 200.');
    expect(evaluateRecipe(r, { L: 0.25 }, { language: 'nl' }).issues[0].message).toBe('Overspanning: 0,25 is kleiner dan het minimum 0,5.');
    expect(evaluateRecipe(r, { hoh: 50 }, { language: 'fr' }).issues[0].message).toBe('Hart-op-hartafstand: 50 is below the minimum 200.');
  });
});

describe('recipes from outside', () => {
  it('rejects a recipe that cannot be calculated', () => {
    expect(validateRecipe(null)).toHaveLength(1);
    const bad = { ...recipe('prefab-betonpaal'), unit: 'bananen', components: [{ id: 'a', description: 'x', resourceType: 'materiaal', unit: 'm', quantity: 'n' }] };
    const errors = validateRecipe(bad);
    expect(errors.some(e => e.includes('"unit"'))).toBe(true);
    expect(errors.some(e => e.includes('a price or a priceRef'))).toBe(true);
    const reserved = { ...recipe('prefab-betonpaal') };
    reserved.parameters = [...reserved.parameters, { key: 'max', label: 'x', type: 'number', default: 1 }];
    expect(validateRecipe(reserved).some(e => e.includes('reserved'))).toBe(true);
    expect(validateRecipe({ ...recipe('prefab-betonpaal'), currency: 'euro' }).some(e => e.includes('"currency"'))).toBe(true);
    expect(validateRecipe({ ...recipe('prefab-betonpaal'), currency: 'MXN' })).toEqual([]);
  });
});

/**
 * Controleert een recept dat van buiten komt (API, MCP, bestand) voordat
 * ermee gerekend wordt. Geeft een lijst met wat er mis is; leeg = bruikbaar.
 */
import { COST_UNITS } from './units';
import type { CostRecipe } from './types';

const RESOURCE_TYPES = new Set(['onderaannemer', 'materieel', 'materiaal', 'arbeid', 'overig']);
const KEY = /^[A-Za-z_\u00C0-\u024F][A-Za-z0-9_\u00C0-\u024F]*$/;
const RESERVED = new Set(['if', 'and', 'or', 'not', 'true', 'false', 'pi', 'min', 'max', 'abs', 'sqrt', 'ceil', 'floor', 'round', 'roundup']);
const LIMITS = { parameters: 100, derived: 200, components: 500, constraints: 100, options: 500 };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isFormula = (v: unknown) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '');

export function validateRecipe(input: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(input)) return ['A recipe must be an object.'];
  const r = input as Partial<CostRecipe> & Record<string, unknown>;
  for (const field of ['id', 'version', 'name'] as const) {
    if (typeof r[field] !== 'string' || !r[field]) errors.push(`"${field}" must be a non-empty text.`);
  }
  if (!COST_UNITS.has(r.unit as string)) errors.push(`"unit" must be one of ${[...COST_UNITS].join(', ')}.`);
  if (r.currency != null && (typeof r.currency !== 'string' || !/^[A-Z]{3}$/.test(r.currency))) errors.push('"currency" must be a three-letter currency code such as EUR.');
  if (!isFormula(r.outputQuantity)) errors.push('"outputQuantity" must be a number or a formula.');

  const names = new Set<string>();
  const claim = (key: unknown, where: string) => {
    if (typeof key !== 'string' || !KEY.test(key)) { errors.push(`${where}: "${String(key)}" is not a valid name.`); return; }
    if (RESERVED.has(key)) errors.push(`${where}: "${key}" is a reserved word.`);
    if (names.has(key)) errors.push(`${where}: the name "${key}" is used twice.`);
    names.add(key);
  };

  if (!Array.isArray(r.parameters)) errors.push('"parameters" must be a list.');
  else {
    if (r.parameters.length > LIMITS.parameters) errors.push(`At most ${LIMITS.parameters} parameters.`);
    for (const p of r.parameters) {
      if (!isObject(p)) { errors.push('A parameter must be an object.'); continue; }
      claim(p.key, 'Parameter');
      if (p.type !== 'number' && p.type !== 'select') errors.push(`Parameter ${String(p.key)}: type must be "number" or "select".`);
      if (p.type === 'number' && (typeof p.default !== 'number' || !Number.isFinite(p.default))) errors.push(`Parameter ${String(p.key)}: the default must be a number.`);
      if (p.type === 'select') {
        if (!Array.isArray(p.options) || p.options.length === 0 || p.options.length > LIMITS.options) { errors.push(`Parameter ${String(p.key)}: a select needs options.`); continue; }
        for (const o of p.options) {
          if (!isObject(o) || typeof o.value !== 'string') { errors.push(`Parameter ${String(p.key)}: an option needs a text "value".`); continue; }
          if (o.values != null) {
            if (!isObject(o.values)) { errors.push(`Parameter ${String(p.key)}: option values must be an object.`); continue; }
            for (const [k, v] of Object.entries(o.values)) {
              if (!KEY.test(k) || RESERVED.has(k)) errors.push(`Parameter ${String(p.key)}: "${k}" is not a valid name.`);
              if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`Parameter ${String(p.key)}: option value "${k}" must be a number.`);
            }
          }
        }
        if (!p.options.some(o => isObject(o) && o.value === p.default)) errors.push(`Parameter ${String(p.key)}: the default is not one of the options.`);
      }
    }
  }

  if (r.derived != null) {
    if (!Array.isArray(r.derived) || r.derived.length > LIMITS.derived) errors.push('"derived" must be a list.');
    else for (const d of r.derived) {
      if (!isObject(d)) { errors.push('A derived value must be an object.'); continue; }
      claim(d.key, 'Derived value');
      if (typeof d.formula !== 'string' || !d.formula.trim()) errors.push(`Derived value ${String(d.key)}: a formula is needed.`);
    }
  }

  if (!Array.isArray(r.components) || r.components.length === 0) errors.push('"components" must be a non-empty list.');
  else {
    if (r.components.length > LIMITS.components) errors.push(`At most ${LIMITS.components} components.`);
    const ids = new Set<string>();
    for (const c of r.components) {
      if (!isObject(c)) { errors.push('A component must be an object.'); continue; }
      const id = String(c.id ?? '');
      if (typeof c.id !== 'string' || !c.id) errors.push('A component needs an "id".');
      else if (ids.has(c.id)) errors.push(`Component id "${c.id}" is used twice.`);
      ids.add(id);
      if (typeof c.description !== 'string' || !c.description) errors.push(`Component ${id}: a description is needed.`);
      if (!RESOURCE_TYPES.has(c.resourceType as string)) errors.push(`Component ${id}: unknown resourceType.`);
      if (!COST_UNITS.has(c.unit as string)) errors.push(`Component ${id}: unknown unit.`);
      if (!isFormula(c.quantity)) errors.push(`Component ${id}: "quantity" must be a number or a formula.`);
      if (c.wastePct != null && !isFormula(c.wastePct)) errors.push(`Component ${id}: "wastePct" must be a number or a formula.`);
      if (c.price != null && !isFormula(c.price)) errors.push(`Component ${id}: "price" must be a number or a formula.`);
      if (c.priceRef != null && typeof c.priceRef !== 'string') errors.push(`Component ${id}: "priceRef" must be text.`);
      if (c.condition != null && typeof c.condition !== 'string') errors.push(`Component ${id}: "condition" must be a formula.`);
      if (c.followsOutput != null && typeof c.followsOutput !== 'boolean') errors.push(`Component ${id}: "followsOutput" must be true or false.`);
      if (c.labour != null) {
        if (!isObject(c.labour) || !isFormula(c.labour.hoursPerUnit)) errors.push(`Component ${id}: labour needs "hoursPerUnit".`);
        else {
          if (c.labour.tariefGroep != null && !['A', 'B', 'C'].includes(c.labour.tariefGroep as string)) errors.push(`Component ${id}: tariefGroep must be A, B or C.`);
          if (c.labour.rate != null && (typeof c.labour.rate !== 'number' || !Number.isFinite(c.labour.rate))) errors.push(`Component ${id}: labour rate must be a number.`);
          if (c.labour.tariefGroep == null && c.labour.rate == null) errors.push(`Component ${id}: labour needs a tariefGroep or a rate.`);
        }
      } else if (c.price == null && c.priceRef == null) {
        errors.push(`Component ${id}: a price or a priceRef is needed.`);
      }
    }
  }

  if (r.constraints != null) {
    if (!Array.isArray(r.constraints) || r.constraints.length > LIMITS.constraints) errors.push('"constraints" must be a list.');
    else for (const c of r.constraints) {
      if (!isObject(c) || typeof c.expression !== 'string' || typeof c.message !== 'string') errors.push('A constraint needs an expression and a message.');
    }
  }
  return errors;
}

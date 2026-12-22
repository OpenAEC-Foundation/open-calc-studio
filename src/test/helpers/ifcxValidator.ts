import type { ValueDescription } from '@/services/ifcx/codec';

/**
 * Controle van IFCX-attributen tegen het schema, met dezelfde regels als de validator van
 * buildingSMART (IFC5-development, `src/ifcx-core/schema/schema-validation.ts`, 1a63082), en
 * strenger op één punt: een veld dat niet beschreven is telt ook als fout.
 */
export type Schemas = Record<string, { value: ValueDescription }>;

export function validateIfcx(data: { path: string; attributes?: Record<string, unknown> }[], schemas: Schemas): string[] {
  const errors: string[] = [];
  const check = (d: ValueDescription, value: unknown, at: string): void => {
    const expect = (ok: boolean) => { if (!ok) errors.push(`${at}: ${JSON.stringify(value)?.slice(0, 60)} is geen ${d.dataType}`); };
    switch (d.dataType) {
      case 'Boolean': return expect(typeof value === 'boolean');
      case 'String': case 'DateTime': case 'Reference': return expect(typeof value === 'string');
      case 'Real': return expect(typeof value === 'number');
      case 'Integer': return expect(Number.isInteger(value));
      case 'Enum': return expect(typeof value === 'string' && d.enumRestrictions!.options.includes(value));
      case 'Array':
        if (!Array.isArray(value)) return expect(false);
        return value.forEach((entry, i) => check(d.arrayRestrictions!.value, entry, `${at}[${i}]`));
      case 'Object': {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return expect(false);
        const fields = d.objectRestrictions?.values;
        if (!fields) return;
        for (const [key, field] of Object.entries(fields)) {
          if (key in value) check(field, (value as Record<string, unknown>)[key], `${at}.${key}`);
          else if (!field.optional) errors.push(`${at}.${key} ontbreekt`);
        }
        for (const key of Object.keys(value)) if (!(key in fields)) errors.push(`${at}.${key} staat niet in het schema`);
      }
    }
  };
  for (const node of data) for (const [key, value] of Object.entries(node.attributes ?? {})) {
    if (!schemas[key]) errors.push(`${node.path}: ${key} staat niet in het schema`);
    else check(schemas[key].value, value, `${node.path} ${key}`);
  }
  return errors;
}

/** De gedeelde definities die Calc gebruikt, overgenomen uit `openaec.ifcx` v2026.52.1. */
const real = { dataType: 'Real' } as const, string = { dataType: 'String' } as const, reference = { dataType: 'Reference' } as const;
const object = (values: Record<string, ValueDescription>): { value: ValueDescription } => ({ value: { dataType: 'Object', objectRestrictions: { values } } });
export const SHARED_SCHEMAS: Schemas = {
  'bsi::ifc::class': object({ code: string, uri: string }),
  'bsi::ifc::prop::Name': { value: string },
  'bsi::ifc::prop::Description': { value: string },
  'openaec::project::metadata': object(Object.fromEntries(['author', 'organization', 'createdAt', 'modifiedAt', 'description', 'name', 'number', 'client'].map((key) => [key, { ...string, optional: true as const }]))),
  'openaec::work': object({ name: string, description: { ...string, optional: true }, elements: { dataType: 'Array', arrayRestrictions: { value: reference } } }),
  'openaec::work::reference': { value: { dataType: 'Array', arrayRestrictions: { value: object({ work: reference, elements: { dataType: 'Array', optional: true, arrayRestrictions: { value: reference } } }).value } } },
  'openaec::label': { value: string },
  'openaec::quantity': object({ formula: string, status: string, unit: string, value: real }),
  'openaec::cost::estimateItem': object({ assumption: string, currency: string, quantity: reference, rate: real, status: string, total: real, unit: string }),
  'openaec::links': { value: { dataType: 'Array', arrayRestrictions: { value: object({ relation: string, target: reference }).value } } },
};

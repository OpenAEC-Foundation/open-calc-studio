import { calcSchemas } from './calcSchema';

/** Datum van de laatste inhoudelijke wijziging; het gedeelde schema neemt de nieuwste datum van alle delen over. */
const CHANGED = '2026-12-22';

/** Inhoud van `parts/open-calc-studio.ifcx` in github.com/OpenAEC-Foundation/ifcx-schema. */
export function schemaPartText(): string {
  return `${JSON.stringify({
    header: {
      id: 'urn:openaec:schema:open-calc-studio',
      ifcxVersion: 'ifcx_alpha',
      dataVersion: '0.1.0',
      author: 'OpenAEC Foundation',
      timestamp: `${CHANGED}T00:00:00Z`,
    },
    imports: [],
    schemas: calcSchemas(),
    data: [],
  }, null, 2)}\n`;
}

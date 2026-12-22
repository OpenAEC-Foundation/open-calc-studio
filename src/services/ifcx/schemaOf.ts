import { uiText } from '@/i18n/uiText';
import { IFCX_SCHEMA_VERSION } from './schemaVersion';

const VERSION = '(\\d+(?:\\.\\d+)*)';
const IN_HEADER = new RegExp(`"openaecSchema"\\s*:\\s*"${VERSION}"`);
const IN_IMPORTS = new RegExp(`"uri"\\s*:\\s*"[^"]*/ifcx-schema/releases/download/v${VERSION}/openaec\\.ifcx"`);
/** De verwijzing naar een release van het gedeelde schema, met de versie als eerste groep. */
export const SCHEMA_IMPORT = new RegExp(`^https://github\\.com/OpenAEC-Foundation/ifcx-schema/releases/download/v${VERSION}/openaec\\.ifcx$`);

/**
 * De schemaversie die een IFCX-bestand zelf noemt (#222), of `null`: die uit `imports`, en in een
 * ouder bestand zonder die verwijzing die uit de kop. Zoekt in de tekst, zonder het hele bestand
 * te ontleden: een aanhalingsteken binnen een tekst staat er als `\"`, dus een omschrijving kan
 * dit niet nabootsen.
 */
export function ifcxSchemaOf(content: string): string | null {
  return (IN_IMPORTS.exec(content) ?? IN_HEADER.exec(content))?.[1] ?? null;
}

/** Melding als de kop een andere schemaversie noemt dan `imports`; `imports` geldt. */
export function ifcxSchemaConflict(content: string): string | null {
  const used = IN_IMPORTS.exec(content)?.[1];
  const other = used && IN_HEADER.exec(content)?.[1];
  if (!other || other === used) return null;
  return uiText('files.ifcxSchemaConflict', 'This file names two schema versions: {{used}} and {{other}}. Calc uses {{used}}.', { used, other });
}

/** Is `version` nieuwer dan `own`? Per deel als getal: 2027.3 komt na 2026.52. */
export function isNewerSchema(version: string, own: string = IFCX_SCHEMA_VERSION): boolean {
  const [a, b] = [version, own].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return difference > 0;
  }
  return false;
}

/** Wat iemand moet weten voordat hij een IFCX-bestand met een andere schemaversie opent. */
export function ifcxSchemaWarnings(content: string): string[] {
  const version = ifcxSchemaOf(content);
  const conflict = ifcxSchemaConflict(content);
  return [
    ...(version && isNewerSchema(version) ? [uiText('files.ifcxSchemaNewer', 'This file uses a newer schema version than this version of Calc. You may not see everything that is in it.')] : []),
    ...(conflict ? [conflict] : []),
  ];
}

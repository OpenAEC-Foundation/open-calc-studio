import { isCalcIfcx } from '@/services/ifcx/readProject';

/**
 * IFCX from another tool, or in the shared cost profile: its costs become an estimate next to what is already in the file. A complete Calc
 * project in IFCX is not an exchange document; `deserializeProject` opens it like any other project.
 * .ifcx historically also names native projects; distinguish by content, never extension alone.
 */
export function isIfcxExchangeJson(text: string): boolean {
  try {
    const value = JSON.parse(text.startsWith('\uFEFF') ? text.slice(1) : text);
    return !!value && Array.isArray(value.data) && !Array.isArray(value.items) && !isCalcIfcx(value.data);
  } catch { return false; }
}

import { decodeStepString } from './ifcHelpers';

/**
 * Reading STEP text (ISO 10303-21), the file form of IFC. Shared by the readers
 * that walk the entities themselves: the cost schedule (`ifcCostParser`) and
 * the planning (`plannerIfcImporter`).
 */

export interface StepEntity {
  id: number;
  type: string;
  args: string;
}

/**
 * Entiteiten uit de DATA-sectie. Een entiteit loopt tot de puntkomma buiten een
 * tekst, dus ook over meerdere regels (zoals andere programma's lange entiteiten
 * afbreken), en commentaar tussen /* en *\/ telt niet mee.
 */
export function parseStepFile(content: string): StepEntity[] {
  const entities: StepEntity[] = [];
  const start = content.search(/\bDATA\s*;/);
  if (start < 0) return entities;
  const data = content.slice(content.indexOf(';', start) + 1);

  let statement = '';
  let inString = false;
  for (let i = 0; i < data.length; i++) {
    const ch = data[i];
    // Regeleinden tellen in STEP nergens mee, ook niet midden in een tekst.
    if (ch === '\r' || ch === '\n') continue;
    if (inString) {
      statement += ch;
      if (ch === "'") {
        if (data[i + 1] === "'") { statement += "'"; i++; } else inString = false;
      }
      continue;
    }
    if (ch === "'") { inString = true; statement += ch; continue; }
    if (ch === '/' && data[i + 1] === '*') {
      const end = data.indexOf('*/', i + 2);
      i = end < 0 ? data.length : end + 1;
      continue;
    }
    if (ch !== ';') { statement += ch; continue; }

    const text = statement.trim();
    statement = '';
    if (/^ENDSEC$/i.test(text)) break;
    const match = text.match(/^#(\d+)\s*=\s*(\w+)\s*\(([\s\S]*)\)$/);
    if (match) {
      entities.push({
        id: parseInt(match[1]),
        type: match[2].toUpperCase(),
        args: match[3],
      });
    }
  }
  return entities;
}

export function splitStepArgs(args: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = '';
  let inString = false;

  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === "'" && !inString) {
      inString = true;
      current += ch;
    } else if (ch === "'" && inString) {
      if (args[i + 1] === "'") {
        current += "''";
        i++;
      } else {
        inString = false;
        current += ch;
      }
    } else if (!inString && ch === '(') {
      depth++;
      current += ch;
    } else if (!inString && ch === ')') {
      depth--;
      current += ch;
    } else if (!inString && ch === ',' && depth === 0) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

export function extractString(val: string): string {
  if (val === '$' || val === '*') return '';
  if (val.startsWith("'") && val.endsWith("'")) {
    return decodeStepString(val.slice(1, -1));
  }
  return val;
}

export function extractNumber(val: string): number | null {
  if (val === '$' || val === '*') return null;
  // Handle IFCMONETARYMEASURE(123.) wrapping
  const match = val.match(/IFCMONETARYMEASURE\(([^)]+)\)/i);
  const numStr = match ? match[1] : val;
  const num = parseFloat(numStr);
  return isNaN(num) ? null : num;
}

export function extractRef(val: string): number | null {
  const match = val.match(/^#(\d+)$/);
  return match ? parseInt(match[1]) : null;
}

export function extractRefs(val: string): number[] {
  const refs: number[] = [];
  const matches = val.matchAll(/#(\d+)/g);
  for (const m of matches) {
    refs.push(parseInt(m[1]));
  }
  return refs;
}

/** Waarde van een IFCPROPERTYSINGLEVALUE: IFCLABEL('x') wordt 'x', IFCREAL(1.5) wordt 1.5. */
export function extractTypedValue(val: string): string | number | null {
  const match = val.match(/^IFC\w+\(([\s\S]*)\)$/i);
  const inner = (match ? match[1] : val).trim();
  if (inner === '$' || inner === '') return null;
  if (inner.startsWith("'")) return extractString(inner);
  if (/^\.(T|F)\.$/i.test(inner)) return inner.toUpperCase() === '.T.' ? 1 : 0;
  const num = parseFloat(inner);
  return isNaN(num) ? null : num;
}

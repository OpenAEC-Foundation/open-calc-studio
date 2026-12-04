#!/usr/bin/env node
/**
 * Controleer een IfcX-bestand met de IFC5-parser van ifc-lite (#136).
 *
 *   node scripts/check-ifcx.mjs <bestand.ifcx.json>
 *
 * Toont of het bestand opent en hoeveel IFC-objecten er per type uitkomen.
 */
import { readFileSync } from 'node:fs';
import { parseIfcx } from '@ifc-lite/ifcx';

const file = process.argv[2];
if (!file) {
  console.error('Gebruik: node scripts/check-ifcx.mjs <bestand.ifcx.json>');
  process.exit(2);
}

try {
  const buf = readFileSync(file);
  const parsed = await parseIfcx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const counts = new Map();
  for (const id of parsed.pathToId.values()) {
    const type = parsed.entities.getTypeName(id);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  console.log(`OK: ${parsed.entityCount} objecten`);
  for (const [type, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`  ${type}: ${n}`);
  process.exit(parsed.entityCount > 0 ? 0 : 1);
} catch (e) {
  console.error(`NIET GELUKT: ${e.message}`);
  process.exit(1);
}

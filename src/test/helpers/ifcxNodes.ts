import { ifcxClassOf } from '@/services/ifc/ifcxCompose';

/* eslint-disable @typescript-eslint/no-explicit-any */
type FlatNode = { path: string; attributes: Record<string, any>; children?: Record<string, string> };

/**
 * Zoek in een platte IFC5-export (#136) een knoop via de kindnamen vanaf het IfcProject,
 * bv. `ifcxNode(doc, 'CostSchedules', '01', '01.01')`. Geeft de knoop zelf terug (niet een
 * kopie), zodat een test hem kan aanpassen en opnieuw importeren.
 */
export function ifcxNode(doc: { data: FlatNode[] }, ...names: string[]): FlatNode {
  const byPath = new Map(doc.data.map((n) => [n.path, n]));
  let node = doc.data.find((n) => ifcxClassOf(n) === 'IfcProject');
  for (const name of names) {
    const path = node?.children?.[name];
    node = path ? byPath.get(path) : undefined;
  }
  if (!node) throw new Error(`IfcX node not found: ${names.join(' / ')}`);
  return node;
}

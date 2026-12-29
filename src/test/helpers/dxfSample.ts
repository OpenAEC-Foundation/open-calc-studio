/** A small floor plan for the DXF tests (#161). */
/** DXF text from group code / value pairs. */
export const dxf = (...pairs: (string | number)[]) => pairs.join('\n') + '\n';

export const header = (insunits: number) => ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', insunits, '0', 'ENDSEC'];
const tables = [
  '0', 'SECTION', '2', 'TABLES',
  '0', 'TABLE', '2', 'LAYER', '70', 2,
  '0', 'LAYER', '2', 'WALLS', '70', 0, '62', 7,
  '0', 'LAYER', '2', 'HIDDEN', '70', 0, '62', -7, // negative colour = layer off
  '0', 'ENDTAB',
  '0', 'ENDSEC',
];
const blocks = [
  '0', 'SECTION', '2', 'BLOCKS',
  // A door: a 900 long leaf.
  '0', 'BLOCK', '8', '0', '2', 'DOOR', '70', 0, '10', 0, '20', 0, '30', 0, '3', 'DOOR',
  '0', 'LINE', '8', '0', '10', 0, '20', 0, '30', 0, '11', 900, '21', 0, '31', 0,
  '0', 'ENDBLK',
  // A block that refers to itself must not loop.
  '0', 'BLOCK', '8', '0', '2', 'LOOP', '70', 0, '10', 0, '20', 0, '30', 0, '3', 'LOOP',
  '0', 'INSERT', '8', '0', '2', 'LOOP', '10', 0, '20', 0, '30', 0,
  '0', 'ENDBLK',
  '0', 'ENDSEC',
];
export const entities = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '5', 'A1', '8', 'WALLS', '10', 0, '20', 0, '30', 0, '11', 3000, '21', 0, '31', 0,
  '0', 'LINE', '5', 'A2', '8', 'WALLS', '10', 0, '20', 0, '30', 0, '11', 0, '21', 4000, '31', 0,
  // A closed 2000 x 1000 room outline.
  '0', 'LWPOLYLINE', '5', 'B1', '8', 'ROOMS', '90', 4, '70', 1,
  '10', 0, '20', 0, '10', 2000, '20', 0, '10', 2000, '20', 1000, '10', 0, '20', 1000,
  // Two doors, one rotated and scaled.
  '0', 'INSERT', '5', 'C1', '8', 'DOORS', '2', 'DOOR', '10', 100, '20', 100, '30', 0,
  '0', 'INSERT', '5', 'C2', '8', 'DOORS', '2', 'DOOR', '10', 500, '20', 500, '30', 0, '41', 2, '42', 2, '50', 90,
  '0', 'INSERT', '5', 'C3', '8', 'DOORS', '2', 'LOOP', '10', 0, '20', 0, '30', 0,
  '0', 'INSERT', '5', 'C4', '8', 'DOORS', '2', '__proto__', '10', 0, '20', 0, '30', 0,
  '0', 'CIRCLE', '5', 'D1', '8', 'COLUMNS', '10', 0, '20', 0, '30', 0, '40', 100,
  '0', 'TEXT', '5', 'E1', '8', 'WALLS', '10', 0, '20', 0, '30', 0, '40', 250, '1', 'Kitchen',
  '0', 'ENDSEC',
];
export const sample = dxf(...header(4), ...tables, ...blocks, ...entities, '0', 'EOF');

/** The layers of a DXF drawing (#161): switch them on and off, see the totals, and select everything on a layer or all blocks of one kind. */
import { formatUnit } from '@/i18n/formatUnit';
import { uiText } from '@/i18n/uiText';
import { shapesValue } from '@/services/measurement/dxfPage';
import type { DxfShape } from '@/services/measurement/dxfPlan';
import { pdfLinkUnit } from '@/services/quantity/quantityOrigin';

export interface DxfLayer { name: string; shapes: DxfShape[]; blocks: [string, DxfShape[]][] }

/** Sorted by name, with the blocks on each layer. */
export function dxfLayers(shapes: readonly DxfShape[]): DxfLayer[] {
  const byName = new Map<string, { shapes: DxfShape[]; blocks: Map<string, DxfShape[]> }>();
  for (const shape of shapes) {
    const layer = byName.get(shape.layer) ?? { shapes: [], blocks: new Map<string, DxfShape[]>() };
    layer.shapes.push(shape); byName.set(shape.layer, layer);
    if (shape.block !== undefined) layer.blocks.set(shape.block, [...(layer.blocks.get(shape.block) ?? []), shape]);
  }
  return [...byName].map(([name, layer]) => ({ name, shapes: layer.shapes, blocks: [...layer.blocks].sort(([a], [b]) => a.localeCompare(b)) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** A table: the units stand in its head, so the rows are names and numbers only. */
export function DxfLayers({ layers, hidden, chosen, metersPerUnit, formatNumber, skipped, onToggle, onSelect }: {
  layers: readonly DxfLayer[];
  hidden: ReadonlySet<string>;
  /** Ids of the shapes that are selected. */
  chosen: ReadonlySet<string>;
  /** Null when the drawing unit is not known: then only the numbers of shapes show. */
  metersPerUnit: number | null;
  formatNumber: (value: number, digits: number) => string;
  /** Elements of the file that are not shown. */
  skipped: number;
  onToggle: (layer: string) => void;
  /** Without it the names cannot be clicked (second screen). */
  onSelect?: (shapes: DxfShape[], add: boolean) => void;
}) {
  const numbers = (shapes: DxfShape[]) => <>
    <td>{formatNumber(shapes.length, 0)}</td>
    {metersPerUnit && (['length', 'area'] as const).map(type => { const value = shapesValue(shapes, type, metersPerUnit); return <td key={type}>{value > 0 && formatNumber(value, 2)}</td>; })}
  </>;
  const name = (text: string, title: string, shapes: DxfShape[], off: boolean) => <button type="button" disabled={off || !onSelect} title={`${text}\n${title}`}
    aria-pressed={!off && shapes.every(shape => chosen.has(shape.id))} onClick={e => onSelect?.(shapes, e.ctrlKey || e.metaKey || e.shiftKey)}>{text}</button>;
  return <div className="dxf-layers">
    <table>
      <colgroup><col style={{ width: 30 }} /><col /><col style={{ width: 44 }} />{metersPerUnit && <><col style={{ width: 66 }} /><col style={{ width: 66 }} /></>}</colgroup>
      <thead><tr>
        <th scope="col" colSpan={2}>{uiText('dxf.layers', 'Layers')}</th>
        <th scope="col">{formatUnit(pdfLinkUnit('count'))}</th>
        {metersPerUnit && <><th scope="col">{formatUnit(pdfLinkUnit('length'))}</th><th scope="col">{formatUnit(pdfLinkUnit('area'))}</th></>}
      </tr></thead>
      {layers.map(({ name: layer, shapes, blocks }) => {
        const off = hidden.has(layer);
        return <tbody key={layer} className={off ? 'dxf-layer--hidden' : undefined}>
          <tr>
            <td><input type="checkbox" checked={!off} aria-label={uiText('dxf.showLayer', 'Show layer {{layer}}', { layer })} onChange={() => onToggle(layer)} /></td>
            <th scope="row">{name(layer, uiText('dxf.selectLayer', 'Select everything on this layer'), shapes, off)}</th>
            {numbers(shapes)}
          </tr>
          {!off && blocks.map(([block, found]) => <tr key={block} className="dxf-layer-block">
            <td /><th scope="row">{name(block, uiText('dxf.selectBlock', 'Select all {{block}} blocks on this layer', { block }), found, off)}</th>
            {numbers(found)}
          </tr>)}
        </tbody>;
      })}
    </table>
    {skipped > 0 && <p>{uiText('dxf.skipped', '{{count}} elements without length or area (such as text and hatches) were left out.', { count: skipped })}</p>}
  </div>;
}

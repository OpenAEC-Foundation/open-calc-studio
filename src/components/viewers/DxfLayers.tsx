/** The layers of a DXF drawing (#161): switch them on and off, see the totals, and select everything on a layer or all blocks of one kind. */
import { uiText } from '@/i18n/uiText';
import { shapesValue } from '@/services/measurement/dxfPage';
import type { DxfShape } from '@/services/measurement/dxfPlan';
import type { PdfMeasurementType } from '@/types/pdfWorkspace';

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

export function DxfLayers({ layers, hidden, metersPerUnit, valueText, skipped, onToggle, onSelect }: {
  layers: readonly DxfLayer[];
  hidden: ReadonlySet<string>;
  /** Null when the drawing unit is not known: then only the numbers of shapes show. */
  metersPerUnit: number | null;
  valueText: (type: PdfMeasurementType, value: number) => string;
  /** Elements of the file that are not shown. */
  skipped: number;
  onToggle: (layer: string) => void;
  /** Without it the names are not buttons that work (second screen). */
  onSelect?: (shapes: DxfShape[], add: boolean) => void;
}) {
  return <>
    <h2 className="pdf-ws-list-heading">{uiText('dxf.layers', 'Layers')}<span className="pdf-ws-count">{layers.length}</span></h2>
    <ul className="dxf-layers">
      {layers.map(({ name, shapes, blocks }) => {
        const off = hidden.has(name), length = metersPerUnit ? shapesValue(shapes, 'length', metersPerUnit) : 0, area = metersPerUnit ? shapesValue(shapes, 'area', metersPerUnit) : 0;
        return <li key={name} className={`dxf-layer${off ? ' dxf-layer--hidden' : ''}`}>
          <div className="dxf-layer-head">
            <input type="checkbox" checked={!off} aria-label={uiText('dxf.showLayer', 'Show layer {{layer}}', { layer: name })} onChange={() => onToggle(name)} />
            <button type="button" disabled={off || !onSelect} title={uiText('dxf.selectLayer', 'Select everything on this layer')} onClick={e => onSelect?.(shapes, e.ctrlKey || e.metaKey || e.shiftKey)}>{name}</button>
          </div>
          <div className="dxf-layer-totals" dir="ltr">
            <span>{valueText('count', shapes.length)}</span>
            {length > 0 && <span>{valueText('length', length)}</span>}
            {area > 0 && <span>{valueText('area', area)}</span>}
          </div>
          {blocks.length > 0 && <ul className="dxf-layer-blocks">
            {blocks.map(([block, found]) => <li key={block}>
              <button type="button" disabled={off || !onSelect} title={uiText('dxf.selectBlock', 'Select all {{block}} blocks on this layer', { block })} onClick={e => onSelect?.(found, e.ctrlKey || e.metaKey || e.shiftKey)}>
                <span>{block}</span><span dir="ltr">{valueText('count', found.length)}</span>
              </button>
            </li>)}
          </ul>}
        </li>;
      })}
    </ul>
    {skipped > 0 && <p className="pdf-ws-list-empty">{uiText('dxf.skipped', '{{count}} elements without length or area (such as text and hatches) were left out.', { count: skipped })}</p>}
  </>;
}

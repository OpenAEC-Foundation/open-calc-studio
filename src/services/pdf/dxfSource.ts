/** A DXF drawing in the estimate (#161): stored and measured like a PDF drawing. The parser is loaded when it is needed. */
import { uiText } from '@/i18n/uiText';
import { dxfFrame, mmPerPointFor } from '@/services/measurement/dxfPage';
import type { DxfPlan } from '@/services/measurement/dxfPlan';
import type { PdfSource } from '@/types/pdfWorkspace';
import { embedFile } from './pdfWorkspace';

/** Same limit as in dxfPlan; checked before the file is read. */
const MAX_BYTES = 20 * 1024 * 1024;
/** Read drawings, so that coming back to one does not read it again. */
const plans = new Map<string, DxfPlan>();
const MAX_PLANS = 4;

function readable(error: unknown): Error {
  const reason = (error as { reason?: string } | null)?.reason;
  if (reason === 'size') return new Error(uiText('dxf.tooLarge', 'This drawing is larger than 20 MB.'));
  if (reason === 'entities' || reason === 'vertices') return new Error(uiText('dxf.tooComplex', 'This drawing has too many elements to open here.'));
  return new Error(uiText('dxf.unreadable', 'This file could not be read as a DXF drawing.'));
}
async function readPlan(id: string, fileName: string, data: Uint8Array): Promise<DxfPlan> {
  const known = plans.get(id);
  if (known) return known;
  const { parseDxfPlan } = await import('@/services/measurement/dxfPlan');
  let plan: DxfPlan;
  try { plan = parseDxfPlan(new TextDecoder().decode(data), fileName); } catch (error) { throw readable(error); }
  plans.set(id, plan);
  if (plans.size > MAX_PLANS) plans.delete(plans.keys().next().value!);
  return plan;
}

export async function createDxfSource(file: File): Promise<{ source: PdfSource; plan: DxfPlan }> {
  if (!/\.dxf$/i.test(file.name)) throw new Error(uiText('dxf.wrongType', 'Choose a DXF file. DWG files must first be saved as DXF in your CAD program.'));
  if (file.size > MAX_BYTES) throw new Error(uiText('dxf.tooLarge', 'This drawing is larger than 20 MB.'));
  const data = new Uint8Array(await file.arrayBuffer());
  const { id, dataBase64 } = await embedFile(data);
  const plan = await readPlan(id, file.name, data);
  if (!plan.shapes.length) throw new Error(uiText('dxf.empty', 'No lines, shapes or blocks were found in the model space of this drawing.'));
  const dxf = dxfFrame(plan.shapes);
  return { plan, source: { id, fileName: file.name, dataBase64, dxf, measurements: [],
    pageScales: plan.metersPerUnit ? { 1: mmPerPointFor(dxf, plan.metersPerUnit) } : {}, revision: { label: file.name, importedAt: new Date().toISOString() } } };
}
/** The geometry of a stored drawing. */
export function readDxfSource(source: PdfSource): Promise<DxfPlan> {
  return readPlan(source.id, source.fileName, Uint8Array.from(atob(source.dataBase64), c => c.charCodeAt(0)));
}

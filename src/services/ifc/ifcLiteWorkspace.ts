import { withoutQuantityPerParent } from '@/services/calculation/perUnitQuantity';
import { filterIfcElements } from './elementFilter';
import { uiText } from '@/i18n/uiText';
import { useAppStore } from '@/state/appStore';
import { parseTakeoff, aggregateTakeoff, type TakeoffModel } from './ifcTakeoff';
import type { MeshData } from '@ifc-lite/geometry';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { captureQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { withoutMeasurementLines } from '@/services/measurement/measurementLines';
export interface IfcSession {model:TakeoffModel; meshes:MeshData[]; selected:number[]; isolated:boolean; cameraRevision:number}
const sessions=new Map<string,IfcSession>();
const listeners=new Set<()=>void>();
let revision=0;
export const subscribeIfc=(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};};
export const ifcRevision=()=>revision;
const notify=()=>{revision++;listeners.forEach(fn=>fn());};
export const getIfcSession=(documentId:string)=>sessions.get(documentId);
/** Sessie (met meshdata) van een document vrijgeven. */
export function disposeIfcSession(documentId:string) { if(sessions.delete(documentId))notify(); }
// Een gesloten document laat zijn sessie anders voor altijd in het geheugen staan (knownbug 154).
useAppStore.subscribe((state,previous)=>{
  if(state.documents===previous.documents)return;
  for(const id of [...sessions.keys()])if(!state.documents.some(d=>d.id===id))disposeIfcSession(id);
});
export async function loadIfcModel(buffer:ArrayBuffer,fileName:string) {
  const docId=useAppStore.getState().activeDocumentId;
  if(!docId)throw Error(uiText("ifc.error.openBudget", "Open an estimate first."));
  const model=await parseTakeoff(buffer,fileName);
  const {GeometryProcessor}=await import('@ifc-lite/geometry');
  const geometry=new GeometryProcessor({preferNative:false,enableInstancing:false});
  const meshes:MeshData[]=[];
  try {await geometry.init();for await(const event of geometry.processStreaming(new Uint8Array(buffer)))if(event.type==='batch')meshes.push(...event.meshes);} finally {geometry.dispose();}
  if(useAppStore.getState().activeDocumentId!==docId)throw Error(uiText("ifc.error.documentChanged", "The active estimate changed while loading; reload the model."));
  sessions.set(docId,{model,meshes,selected:[],isolated:false,cameraRevision:0});
  const s=useAppStore.getState();const saved=s.schedule.ifcTakeoff??{models:[],entries:[]};
  s.setSchedule({ifcTakeoff:{...saved,models:[...saved.models.filter(m=>m.id!==model.id),model]}});
  s.updateDocument(docId,{isModified:true});notify();
  return {modelId:model.id,fileName,elementCount:model.elements.length,meshCount:meshes.length};
}
export async function ifcCommand(action:string,p:Record<string,unknown>) {
  const s=useAppStore.getState();
  if(action==='load') {
    if(typeof p.dataBase64!=='string'||typeof p.fileName!=='string')throw Error(uiText("ifc.error.data", "fileName and dataBase64 are required."));
    if(p.dataBase64.length>140*1024*1024)throw Error(uiText("ifc.error.size", "The IFC file exceeds 100 MB."));
    return loadIfcModel(Uint8Array.from(atob(p.dataBase64),c=>c.charCodeAt(0)).buffer,p.fileName);
  }
  const openSession=sessions.get(s.activeDocumentId);
  if(action==='listModels')return s.schedule.ifcTakeoff?.models.map(m=>({id:m.id,fileName:m.fileName,elementCount:m.elements.length}))??[];
  // Een meegegeven modelId gaat vóór het open model: anders krijg je de elementen en hoeveelheden
  // van het verkeerde bestand, en express-ID's bestaan vaak in beide (knownbug 152).
  const requested=typeof p.modelId==='string'&&p.modelId?p.modelId:null;
  const model=requested
    ?(openSession?.model.id===requested?openSession.model:s.schedule.ifcTakeoff?.models.find(m=>m.id===requested))
    :openSession?.model;
  // De selectie en de 3D-acties horen bij het open model, niet bij een ander opgeslagen model.
  const session=openSession&&(!requested||openSession.model.id===requested)?openSession:undefined;
  if(!model)throw Error(uiText("ifc.error.load", "Load an IFC model first, or provide a saved modelId."));
  if(p.type != null && typeof p.type !== 'string')throw Error('type must be a string');
  if(action==='listElements')return filterIfcElements(model.elements, String(p.search ?? ''), { type: String(p.type ?? '') });
  if(action==='getSelection')return {modelId:model.id,elementIds:session?.selected??[]};
  if(action==='selectFiltered') {
    if(!session)throw Error(uiText('ifc.error.openModel', 'Open the model in the 3D view first.'));
    if(p.search != null && typeof p.search !== 'string')throw Error('search must be a string');
    session.selected = filterIfcElements(session.model.elements, String(p.search ?? ''), { type: String(p.type ?? '') }).map(element => element.expressId);
    notify();return { modelId: session.model.id, elementIds: session.selected };
  }
  if(action==='select') {
    if(!session)throw Error(uiText("ifc.error.openModel", "Open the model in the 3D view first."));
    const validIds = new Set(session.model.elements.map(e=>e.expressId));
    if(!Array.isArray(p.elementIds)||p.elementIds.some(id=>!Number.isInteger(id)||!validIds.has(id)))throw Error(uiText("ifc.error.selection", "Invalid element selection."));
    session.selected=[...new Set(p.elementIds as number[])];notify();return {elementIds:session.selected};
  }
  if(action==='isolate'||action==='fit') {if(!session)throw Error(uiText("ifc.error.openView", "Open the model in the 3D view."));if(action==='fit')session.cameraRevision++;else session.isolated=p.enabled!==false;notify();return {success:true};}
  if(action==='takeoff') {
    const ids=(p.elementIds??session?.selected) as number[];
    if(!Array.isArray(ids))throw Error(uiText("ifc.error.ids", "elementIds is required."));
    const q=aggregateTakeoff(model,ids,String(p.quantityKey));
    if(p.itemId==null)return q;
    const item=s.items.find(i=>i.id===p.itemId);if(!item||!['regel','begrotingspost','bewakingspost'].includes(item.rowType))throw Error(uiText("ifc.error.target", "Select an estimate item or calculation line."));
    if(s.items.some(i=>i.parentId===item.id)&&item.rowType==='regel')throw Error(uiText("ifc.error.children", "Invalid calculation line with child rows."));
    const sorted=[...new Set(ids)].sort((a,b)=>a-b);
    const fragmentId=`${model.id}:${sorted.join(',')}:${q.key}`;
    const entry={fragmentId,label:uiText('ifc.entry', '{{file}} · {{label}} ({{count}} elements)', { file: model.fileName, label: q.label, count: sorted.length }),modelId:model.id,elementIds:sorted,quantityKey:q.key,[q.kind]:q.value};
    const saved=s.schedule.ifcTakeoff??{models:[model],entries:[]};
    s.pushHistory(s.items,uiText("ifc.history", "Apply IFC quantity"));
    s.setSchedule({ifcTakeoff:{...saved,entries:[...saved.entries.filter(e=>e.fragmentId!==fragmentId),entry]}});
    const link = {source:'ifc' as const,fragmentId,quantity:q.kind};
    // Een koppeling vervangt meetregels (#96), net als via updateItem.
    useAppStore.setState({items:recalculateItems(s.items.map(i=>i.id===item.id?{...withoutQuantityPerParent(withoutMeasurementLines(i)),unit:q.unit as typeof i.unit,quantity:q.value,quantityLink:link,quantityOrigin:captureQuantityOrigin(link,useAppStore.getState())}:i),effectiveTarieven(s.schedule),s.schedule.priceRounding, s.schedule.measurementDecimals)});
    s.updateDocument(s.activeDocumentId,{isModified:true});return {...q,itemId:item.id,fragmentId};
  }
  throw Error(uiText('ifc.error.action', 'Unknown IFC action: {{action}}', { action }));
}

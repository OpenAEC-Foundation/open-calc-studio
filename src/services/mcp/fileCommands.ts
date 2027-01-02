import { useAppStore } from '@/state/appStore';
import { openImportResult, openProjectJson, prepareImport, projectFromIfcx } from '@/services/file/openProject';
import { importBudget } from '@/lib/importers';
import { serializeProject } from '@/services/file/fileService';
import { fileContentFor } from '@/services/ifcx/ifcxFile';
import { libraryForFile } from '@/services/pricing/priceLibraries';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
export async function fileCommand(action:string,p:Record<string,unknown>) {
 const s=useAppStore.getState();
 if(action==='import') {
  if(typeof p.fileName!=='string'||typeof p.dataBase64!=='string')throw Error('fileName and dataBase64 are required.');
  const data=Uint8Array.from(atob(p.dataBase64),c=>c.charCodeAt(0));const text=new TextDecoder().decode(data);
  if(/\.(ifccalc|ocs|ifcx|json)$/i.test(p.fileName)) {
   let warnings:string[]|undefined;
   const documentId=openProjectJson(text,p.fileName,null,result=>{warnings=result.warnings;});
   return {documentId,...(warnings?{warnings}:{})};
  }
  const format=String(p.format??'').toLowerCase();
  const readers=await import('@/services/importers');
  const map={cuf:readers.importCuf,tradxml:readers.importTradxml,rsx:readers.importRsx,s01:readers.importS01,sufx:readers.importSufx,rsu:readers.importRsu,zsx:readers.importZsx,nsx:readers.importNsx,bmecat:readers.importBmecat};
  const reader=Object.prototype.hasOwnProperty.call(map,format)?map[format as keyof typeof map]:null;
  const result=reader?reader(text):await importBudget(data.buffer,p.fileName);
  if('resources' in result)s.setResourceLibrary([...s.resourceLibrary,...result.resources]);
  if('items' in result){const complete=prepareImport(result);return {documentId:openImportResult(complete,p.fileName),warnings:complete.warnings,...(result.cellDiagnostics?{cellDiagnostics:result.cellDiagnostics}:{})};}
  return result;
 }
 if(action!=='export')throw Error('Unknown file command');
 if(typeof p.outputPath!=='string'||!p.outputPath.trim())throw Error('outputPath is required.');
 const fs=await import('@tauri-apps/plugin-fs');
 if(!p.overwrite&&await fs.exists(p.outputPath))throw Error('Output exists; choose a new path or explicitly set overwrite:true.');
 let bytes:Uint8Array;let warnings:string[]=[];
 const format=String(p.format??'');
 // Een export bevat de gekozen variant; ons eigen bestand ('native') houdt alles.
 const items=variantCalculatedItems(s.items,s.schedule);
 if(format==='wpcalc') {
  const {buildExportRequest,wpcalcCurrencyWarning}=await import('@/services/export/wpcalcExporter');
  const {invoke}=await import('@tauri-apps/api/core');
  const {warnings:left,...request}=buildExportRequest(s.schedule,items,s.companyInfo);
  const currency=wpcalcCurrencyWarning(s.schedule.currency);const all=currency?[currency,...left]:left;
  await invoke('export_wpcalc',{request,outputPath:p.outputPath});return {outputPath:p.outputPath,...(all.length?{warnings:all}:{})};
 }
 if(format==='bc3')bytes=(await import('@/services/export/bc3Exporter')).buildBc3Bytes(s.schedule,items).bytes;
 else if(format==='excel')bytes=new Uint8Array((await (await import('@/services/export/estimateExcelExporter')).exportEstimateExcel(s.schedule,items)).bytes);
 else if(format==='inschrijfstaat')bytes=new Uint8Array(await (await (await import('@/services/export/inschrijfstaatExporter')).exportInschrijfstaatAsync(s.schedule,items,s.companyInfo)).arrayBuffer());
 else if(format==='native'&&projectFromIfcx())bytes=new TextEncoder().encode(fileContentFor(p.outputPath,projectFromIfcx()!));
 else if(format==='native') {const project=JSON.parse(serializeProject({...s.schedule,projectInfo:s.projectInfo},s.items,s.companyInfo,{sheets:s.subSheets,activeSheetId:s.activeSubSheetId},s.offerte,s.snapshots,s.documents.find(d=>d.id===s.activeDocumentId)?.createdAt));project.resourceLibrary=libraryForFile(s.resourceLibrary);bytes=new TextEncoder().encode(fileContentFor(p.outputPath,JSON.stringify(project,null,2)));}
 else {
  const exporters=await import('@/services/exporters');
  const map={onlv:exporters.exportOnlv,cuf:exporters.exportCuf,tradxml:exporters.exportTradxml,rsx:exporters.exportRsx};
  if(!Object.prototype.hasOwnProperty.call(map,format))throw Error(`Unsupported export format: ${format}`);
  const result=map[format as keyof typeof map]({schedule:s.schedule,items});warnings=result.warnings;bytes=new TextEncoder().encode(result.xml);
 }
 await fs.writeFile(p.outputPath,bytes,{createNew:!p.overwrite});return {outputPath:p.outputPath,byteCount:bytes.length,warnings};
}

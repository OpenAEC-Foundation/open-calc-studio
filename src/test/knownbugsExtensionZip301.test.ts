import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';

// Knownbug 301: een ZIP die streamend is ingepakt (bit 3, data descriptor) werd niet gelezen.
const saved:{id:string;mainCode:string}[]=[];
vi.mock('../extensions/extensionLoader',()=>({
 saveExtensionToDb:vi.fn(async(rec:{id:string;mainCode:string})=>{saved.push(rec);}),
 removeExtensionFromDb:vi.fn(),
 enableExtension:vi.fn(async()=>{}),
 disableExtension:vi.fn(async()=>{}),
 getActivePlugins:()=>new Map(),
}));
import {installFromFile} from '../extensions/extensionService';

/**
 * ZIP met central directory, methode 0 (stored). Met `streamed` staat in de local file header
 * bit 3 en grootte 0; de echte grootte staat in de data descriptor en de central directory.
 */
function zip(files:Record<string,string>,streamed:boolean):Uint8Array {
 const enc=new TextEncoder(); const parts:number[]=[]; const central:number[]=[]; let count=0;
 for(const [name,text] of Object.entries(files)){
  const n=enc.encode(name), d=enc.encode(text), offset=parts.length, flags=streamed?8:0;
  const h=new DataView(new ArrayBuffer(30));
  h.setUint32(0,0x04034b50,true); h.setUint16(6,flags,true); h.setUint16(8,0,true);
  h.setUint32(18,streamed?0:d.length,true); h.setUint32(22,streamed?0:d.length,true);
  h.setUint16(26,n.length,true); h.setUint16(28,0,true);
  parts.push(...new Uint8Array(h.buffer),...n,...d);
  if(streamed){
   const dd=new DataView(new ArrayBuffer(16));
   dd.setUint32(0,0x08074b50,true); dd.setUint32(8,d.length,true); dd.setUint32(12,d.length,true);
   parts.push(...new Uint8Array(dd.buffer));
  }
  const c=new DataView(new ArrayBuffer(46));
  c.setUint32(0,0x02014b50,true); c.setUint16(8,flags,true); c.setUint16(10,0,true);
  c.setUint32(20,d.length,true); c.setUint32(24,d.length,true);
  c.setUint16(28,n.length,true); c.setUint32(42,offset,true);
  central.push(...new Uint8Array(c.buffer),...n); count++;
 }
 const end=new DataView(new ArrayBuffer(22));
 end.setUint32(0,0x06054b50,true); end.setUint16(8,count,true); end.setUint16(10,count,true);
 end.setUint32(12,central.length,true); end.setUint32(16,parts.length,true);
 return new Uint8Array([...parts,...central,...new Uint8Array(end.buffer)]);
}

function pickFile(bytes:Uint8Array){
 const realCreate=document.createElement.bind(document);
 vi.spyOn(document,'createElement').mockImplementation(((tag:string)=>{
  const el=realCreate(tag) as HTMLInputElement;
  if(tag==='input'){
   el.click=()=>{
    const file={name:'ext.zip',arrayBuffer:async()=>bytes.slice().buffer} as unknown as File;
    el.onchange?.({target:{files:[file]}} as unknown as Event);
   };
  }
  return el;
 }) as typeof document.createElement);
}

const manifest=JSON.stringify({id:'demo',name:'Demo',version:'1.0.0',main:'dist/main.js'});
const files={'manifest.json':manifest,'dist/main.js':'/*main*/'};

beforeEach(()=>{saved.length=0;});
afterEach(()=>{vi.restoreAllMocks();});

describe('extension ZIP with a data descriptor (knownbug 301)',()=>{
 it('reads a ZIP that was written as a stream',async()=>{
  pickFile(zip(files,true));
  expect(await installFromFile()).toEqual({ok:true});
  expect(saved[0]?.mainCode).toBe('/*main*/');
 });
 it('still reads a ZIP with sizes in the local file headers',async()=>{
  pickFile(zip(files,false));
  expect(await installFromFile()).toEqual({ok:true});
  expect(saved[0]?.mainCode).toBe('/*main*/');
 });
});

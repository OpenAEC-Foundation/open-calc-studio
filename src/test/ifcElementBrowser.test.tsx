import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { IfcElementBrowser } from '@/components/viewers/IfcElementBrowser';
import { ifcCommand, loadIfcModel, getIfcSession } from '@/services/ifc/ifcLiteWorkspace';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import type { TakeoffModel } from '@/services/ifc/ifcTakeoff';
import type { CostItem } from '@/types/costModel';
import { filterIfcElements, indexIfcLinks, UNLINKED_IFC_ELEMENTS } from '@/services/ifc/elementFilter';

const fixture = vi.hoisted(() => ({ model: { id: 'paged-model', fileName: 'Synthetic.ifc', elements: Array.from({length:501},(_,i)=>({id:`e${i+1}`,expressId:i+1,globalId:`g${i+1}`,name:`Element ${i+1}`,type:i%2===0?'IfcWall':'IfcSlab',quantities:[]})) } }));
vi.mock('@/services/ifc/ifcTakeoff', async original => ({ ...await original<typeof import('@/services/ifc/ifcTakeoff')>(), parseTakeoff: vi.fn(async () => fixture.model) }));
vi.mock('@ifc-lite/geometry', () => ({ GeometryProcessor: class { async init(){} async *processStreaming(){} dispose(){} } }));
let root: Root, node: HTMLDivElement;
beforeEach(async()=>{ (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;await i18next.changeLanguage('en');useAppStore.setState({documents:[],activeDocumentId:'',items:[]});useAppStore.getState().addDocument({id:'ifc-paging',items:[]});node=document.createElement('div');document.body.append(node);root=createRoot(node); });
afterEach(async()=>{await act(async()=>root.unmount());node.remove();vi.restoreAllMocks();});
function button(text: string){return [...node.querySelectorAll('button')].find(button=>button.textContent===text)!;}
async function click(text: string){await act(async()=>button(text).click());}

it('makes elements after 300 reachable, reports counts and selects every search result through the actual command', async()=>{
 await loadIfcModel(new ArrayBuffer(0),fixture.model.fileName);
 const run=vi.fn(async(action:string,params:Record<string,unknown>)=>ifcCommand(action,params));
 await act(async()=>root.render(<IfcElementBrowser model={fixture.model as TakeoffModel} selected={[]} run={run}/>));
 expect(node.querySelectorAll('[type=checkbox]')).toHaveLength(100);expect(node.querySelector('[role=status]')).toHaveTextContent('1–100 of 501');
 for(let i=0;i<3;i++)await click('Next page');expect(node.querySelector('.ifc-element-list')).toHaveTextContent('Element 301');expect(node.querySelector('[role=status]')).toHaveTextContent('301–400');
 const search=node.querySelector('input')!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'IfcWall');search.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(node.querySelector('[role=status]')).toHaveTextContent('1–100 of 251');
 await click('Select all results (251)');expect(getIfcSession('ifc-paging')?.selected).toHaveLength(251);expect(getIfcSession('ifc-paging')?.selected).toContain(501);
 await act(async()=>root.render(<IfcElementBrowser model={fixture.model as TakeoffModel} selected={getIfcSession('ifc-paging')!.selected} run={run}/>));
 await click('Clear selection');expect(getIfcSession('ifc-paging')?.selected).toEqual([]);
});
it('rejects unknown IDs and malformed filter input without changing the selection',async()=>{
 await loadIfcModel(new ArrayBuffer(0),fixture.model.fileName);await ifcCommand('select',{elementIds:[501]});
 await expect(ifcCommand('select',{elementIds:[502]})).rejects.toThrow();await expect(ifcCommand('selectFiltered',{search:4})).rejects.toThrow();
 expect((await ifcCommand('getSelection',{}) as {elementIds:number[]}).elementIds).toEqual([501]);
});

// #161 (idea by Juan): filter by IFC type, see which rows use an element, and find what is not linked yet.
function choose(label: string, value: string) {
 const select=node.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
 select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
}
function typeIn(input: HTMLInputElement, value: string) {
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));
}
it('filters by IFC type and selects the type through the command; search finds #express ID and GlobalId', async()=>{
 await loadIfcModel(new ArrayBuffer(0),fixture.model.fileName);
 const run=vi.fn(async(action:string,params:Record<string,unknown>)=>ifcCommand(action,params));
 const onFilterChange=vi.fn();
 await act(async()=>root.render(<IfcElementBrowser model={fixture.model as TakeoffModel} selected={[]} run={run} onFilterChange={onFilterChange}/>));
 await act(async()=>choose('IFC type','IfcSlab'));
 expect(node.querySelector('[role=status]')).toHaveTextContent('1–100 of 250');
 expect(onFilterChange).toHaveBeenLastCalledWith({search:'',type:'IfcSlab',link:''});
 await click('Select all results (250)');
 expect(run).toHaveBeenLastCalledWith('selectFiltered',{search:'',type:'IfcSlab'});
 expect(getIfcSession('ifc-paging')?.selected).toHaveLength(250);
 expect(getIfcSession('ifc-paging')?.selected).not.toContain(1);
 await click('Clear filters');
 const search=node.querySelector('input')!;
 await act(async()=>typeIn(search,'#417'));
 expect(node.querySelector('.ifc-element-list')).toHaveTextContent('Element 417');
 expect(node.querySelector('[role=status]')).toHaveTextContent('of 1 results');
 await act(async()=>typeIn(search,'g42'));
 expect(node.querySelector('.ifc-element-list')).toHaveTextContent('Element 42');
 await expect(ifcCommand('selectFiltered',{type:4})).rejects.toThrow();
});
it('shows the rows that use an element, jumps to them, and filters elements that are not linked yet', async()=>{
 const model=fixture.model as TakeoffModel;
 const items=[
  {id:'wall-row',nr:'01.01',description:'Masonry wall',quantityLink:{source:'ifc',fragmentId:'f-wall',quantity:'count'}},
  {id:'other-model',nr:'09',description:'Other model',quantityLink:{source:'ifc',fragmentId:'f-other',quantity:'count'}},
  {id:'manual',nr:'02',description:'Manual',quantityLink:null},
 ] as unknown as CostItem[];
 const links=indexIfcLinks(model,items,{models:[model],entries:[
  {fragmentId:'f-wall',label:'walls',modelId:model.id,elementIds:[1,3,3,9999],quantityKey:'__count__'},
  {fragmentId:'f-other',label:'other',modelId:'another-model',elementIds:[5],quantityKey:'__count__'},
 ]});
 expect([...links.keys()].sort((a,b)=>a-b)).toEqual([1,3]);
 expect(links.get(3)).toEqual([{itemId:'wall-row',nr:'01.01',description:'Masonry wall'}]);
 const onOpenItem=vi.fn();
 await act(async()=>root.render(<IfcElementBrowser model={model} selected={[]} run={vi.fn()} links={links} onOpenItem={onOpenItem}/>));
 await click('01.01');
 expect(onOpenItem).toHaveBeenCalledWith('wall-row');
 await act(async()=>choose('Linked row','unlinked'));
 expect(node.querySelector('[role=status]')).toHaveTextContent('of 499 results');
 expect(node.querySelector<HTMLSelectElement>('select[aria-label="Linked row"]')).toHaveTextContent('Not linked yet (499)');
 await act(async()=>choose('Linked row','wall-row'));
 expect(node.querySelector('[role=status]')).toHaveTextContent('1–2 of 2 results');
 expect(filterIfcElements(model.elements,'',{type:'IfcWall',link:UNLINKED_IFC_ELEMENTS},links)).toHaveLength(249);
});

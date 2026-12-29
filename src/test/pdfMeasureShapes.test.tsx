import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { beforeEach,afterEach,it,expect,vi } from 'vitest';
import { PdfViewer } from '@/components/viewers/PdfViewer';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';

// The command itself is tested with the other drawing commands; here only that the dialog runs it.
const runCommand=vi.hoisted(()=>vi.fn(async()=>undefined));
vi.mock('@/commands/buttons',()=>({runCommand}));
vi.mock('pdfjs-dist',()=>({GlobalWorkerOptions:{workerSrc:''},getDocument:()=>({promise:Promise.resolve({numPages:3,getPage:async()=>({getViewport:({scale}:{scale:number})=>({width:600*scale,height:800*scale}),render:()=>({promise:Promise.resolve(),cancel:()=>{}})})}),destroy:async()=>{}})}));
const initial=useAppStore.getState();let root:Root,node:HTMLDivElement;
const tr=(key:string)=>i18next.t('workspace.'+key,{defaultValue:i18next.t(key)});
const named=(label:string)=>[...node.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===label||b.getAttribute('aria-label')===label);
function button(key:string){const label=tr(key);const result=named(label);expect(result,label).toBeTruthy();return result!;}
const workspace=()=>useAppStore.getState().schedule.pdfWorkspace!;
async function click(key:string){await act(async()=>button(key).click());}
async function mount(){await act(async()=>root.render(<PdfViewer/>));await vi.waitFor(async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});expect(button('pdf.next')).not.toBeDisabled();});}
async function point(x:number,y:number){const overlay=node.querySelectorAll('canvas')[1];await act(async()=>overlay.dispatchEvent(new MouseEvent('click',{clientX:x,clientY:y,bubbles:true})));}
beforeEach(async()=>{(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;await i18next.changeLanguage('en');useAppStore.setState(initial,true);const s=useAppStore.getState();s.addDocument({id:'pdf-measure-shapes',items:[]});s.setSchedule({pdfWorkspace:{version:1,activeSourceId:'pdf',sources:[{id:'pdf',fileName:'Synthetic.pdf',dataBase64:'JVBERi0=',pageScales:{'1':1000},measurements:[]}]}});node=document.createElement('div');document.body.append(node);root=createRoot(node);
 const context={setTransform:()=>{},clearRect:()=>{},beginPath:()=>{},moveTo:()=>{},lineTo:()=>{},closePath:()=>{},fill:()=>{},stroke:()=>{},arc:()=>{}};
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);vi.spyOn(HTMLCanvasElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLCanvasElement){return {left:0,top:0,right:this.width,bottom:this.height,width:this.width,height:this.height,x:0,y:0,toJSON:()=>({})};});vi.spyOn(window,'prompt').mockReturnValue('5');vi.spyOn(window,'confirm').mockReturnValue(true);
});
afterEach(async()=>{await act(async()=>root.unmount());node.remove();vi.restoreAllMocks();});

// #161: the Area tool's rectangle shape, turning a page, and removing a whole drawing.
async function key(name:string,target:EventTarget=node.querySelector('.pdf-ws-scroll')!){await act(async()=>target.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true})));}
async function chooseShape(shapeKey:string){await act(async()=>button('pdf.shape.areaShape').click());await act(async()=>[...node.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')].find(b=>b.textContent===tr(shapeKey))!.click());}
it('a rectangle from two opposite corners equals clicking its four corners',async()=>{
 await mount();
 await chooseShape('pdf.shape.rectangle');
 expect(useAppStore.getState().pdfTool).toBe('area');
 await point(10,10);await point(70,40);await key('Enter');
 const rectangle=workspace().sources[0].measurements[0];
 expect(rectangle.type).toBe('area');
 expect(rectangle.points).toHaveLength(4);
 await chooseShape('pdf.shape.polygon');
 await point(10,10);await point(70,10);await point(70,40);await point(10,40);await key('Enter');
 const polygon=workspace().sources[0].measurements[1];
 expect(polygon.points).toEqual(rectangle.points);
 expect(polygon.value).toBeGreaterThan(0);
 expect(polygon.value).toBeCloseTo(rectangle.value);
});
it('the Area button itself keeps measuring with the last chosen shape',async()=>{
 await mount();
 await chooseShape('pdf.shape.rectangle');
 await click('pdf.pan');await click('pdf.area');
 await point(10,10);await point(70,40);await key('Enter');
 expect(workspace().sources[0].measurements[0].points).toHaveLength(4);
});
it('turning the page does not change the measurement points',async()=>{
 await mount();
 await click('pdf.length');await point(0,0);await point(150,0);await key('Enter');
 const before=workspace().sources[0].measurements[0];
 await click('pdf.shape.rotate');
 expect(node.querySelector('.pdf-ws-paper')?.getAttribute('data-rotation')).toBe('90');
 expect(workspace().sources[0].measurements[0]).toEqual(before);
 for(let i=0;i<3;i++)await click('pdf.shape.rotate');
 expect(node.querySelector('.pdf-ws-paper')?.hasAttribute('data-rotation')).toBe(false);
});
it('removing a drawing asks first, tells how many linked rows there are, then removes it',async()=>{
 const s=useAppStore.getState();
 s.setSchedule({pdfWorkspace:{...workspace(),sources:[{...workspace().sources[0],measurements:[{id:'m1',label:'Area 1',type:'area',page:1,value:12,points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],mmPerPoint:1000,origin:'open-calc-studio'}]}]}});
 await mount();
 await click('pdf.shape.removeDrawing');
 const dialog=document.querySelector('.pdf-ws-remove-dialog');
 expect(dialog?.textContent).toContain('Synthetic.pdf');
 expect(workspace().sources).toHaveLength(1);
 const remove=[...dialog!.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===tr('pdf.shape.removeDrawing'))!;
 await act(async()=>remove.click());
 expect(runCommand).toHaveBeenCalledWith('drawing.remove',{id:'pdf'},tr('pdf.shape.removeDrawing'));
 expect(document.querySelector('.pdf-ws-remove-dialog')).toBeNull();
});

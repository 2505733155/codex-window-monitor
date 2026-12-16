const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
test('stalled SSE reconnects and confirms stable state without a new Codex mutation',()=>{
 const nodes=new Map();const node=()=>({value:'',checked:true,hidden:false,open:false,textContent:'',dataset:{},classList:{toggle(){}},append(){},replaceChildren(){},addEventListener(){},setAttribute(){},close(){},showModal(){},getBoundingClientRect(){return {}}});
 const document={addEventListener(){},getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},createElement:node,createTextNode:text=>({textContent:text}),querySelectorAll:()=>[]};
 const streams=[];class Stream{constructor(){this.handlers={};streams.push(this);}addEventListener(name,callback){this.handlers[name]=callback;}close(){this.closed=true;}}
 let time=1000,tick;const context=vm.createContext({document,EventSource:Stream,localStorage:{getItem:()=>null,setItem(){}},Date:{now:()=>time},setInterval(fn){tick=fn;}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8'),context);
 streams[0].handlers.state({data:JSON.stringify({rows:[],connection:'connected'})});assert.equal(nodes.get('notice').hidden,true);
 time=27000;tick();assert.equal(streams[0].closed,true);assert.equal(streams.length,2);assert.equal(nodes.get('notice').hidden,false);
 streams[1].handlers.state({data:JSON.stringify({rows:[],connection:'connected'})});assert.equal(nodes.get('notice').hidden,true);
});

function browser({fetch=async()=>{throw new Error('Unexpected network request');}}={}){
 // The real app runs unchanged; these DOM primitives provide only its browser boundary.
 class TextNode{
  constructor(value){this.value=String(value);this.writes=0;}
  get textContent(){return this.value;}set textContent(value){this.value=String(value);this.writes++;}
 }
 class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners={};this.dataset={};this.classList={names:{},toggle(name,force){this.names[name]=force===undefined?!this.names[name]:force;}};this.value='';this.checked=true;this.open=false;this.hidden=false;this.replacements=0;}
  get firstChild(){return this.children[0];}
  get textContent(){return this.children.map(child=>child.textContent).join('');}
  set textContent(value){this.children=[new TextNode(value)];}
  append(...values){this.children.push(...values.map(value=>typeof value==='string'?new TextNode(value):value));}
  replaceChildren(...values){this.replacements++;this.children=[];this.append(...values);}
  addEventListener(type,fn){this.listeners[type]=fn;}
  scrollIntoView(options){this.scrolled=options;}
  setAttribute(){}focus(){this.focused=true;}showModal(){this.open=true;}close(){this.open=false;}
 }
 const ids=['search','idle-first','rows','count-all','count-idle','count-busy','count-other','showing','connection','notice','detail','detail-title','detail-fields','close-detail','window-message','window-picker','window-picker-reason','window-choices','block-dialog','block-form','block-project','block-reason','block-error','save-block','cancel-block','close-block'];
 const nodes=new Map(ids.map(id=>[id,new Element()]));
 for(const [id,tag] of [['search','input'],['block-reason','textarea']])nodes.get(id).tagName=tag;
 const descendants=node=>[node,...(node.children||[]).flatMap(descendants)];
 const all=()=>[...nodes.values()].flatMap(descendants);
 const documentListeners={};
 const document={activeElement:null,addEventListener(type,fn){documentListeners[type]=fn;},getElementById:id=>nodes.get(id)||all().find(node=>node.id===id)||null,createElement:tag=>new Element(tag),createTextNode:value=>new TextNode(value),querySelectorAll:selector=>selector==='[data-duration]'?all().filter(node=>node.dataset?.duration):selector==='[data-block-action]'?all().filter(node=>node.dataset?.blockAction):[]};
 const streams=[];class Stream{constructor(){this.handlers={};streams.push(this);}addEventListener(type,fn){this.handlers[type]=fn;}close(){this.closed=true;}}
 let now=0,tick;class Clock extends Date{static now(){return now;}}
 const context=vm.createContext({document,fetch,AbortSignal,EventSource:Stream,localStorage:{getItem:()=>null,setItem(){}},Date:Clock,setInterval(fn){tick=fn;}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8'),context);
 const rows=()=>nodes.get('rows').children.filter(node=>node.dataset.rowId);
 return {nodes,context,all,rows,selected:()=>rows().find(node=>node.classList.names['selected-row']===true)?.dataset.rowId??null,
 focus:node=>{document.activeElement=node;},
 click:target=>documentListeners.click({target}),
 press:(key,options={})=>{const event={key,repeat:false,prevented:false,preventDefault(){event.prevented=true;},...options};documentListeners.keydown(event);return event.prevented;},
 setTime:value=>{now=value;},tick:()=>{streams.at(-1).handlers.heartbeat?.();tick();},send:(rows,extras={})=>streams.at(-1).handlers.state({data:JSON.stringify({rows,connection:'connected',...extras})})};
}
const sampleRow={id:'owner:local:thread',ownerClientId:'owner',threadId:'thread',cwd:'D:\\project',name:'project',status:'idle',reason:'等待输入',mapping:'project-match',since:0,sinceKnown:true,lastSeen:null};
test('collection errors remain visible while reconnecting and show actionable size diagnostics',()=>{
 const page=browser();page.send([sampleRow]);
 vm.runInContext("snapshot.diagnostic={active:true,code:'IPC_FRAME_TOO_LARGE',message:'Codex 状态消息超过接收上限',observedBytes:314572800,limitBytes:268435456,lastOccurredAt:1000,count:2};render()",page.context);
 const notice=page.nodes.get('notice');assert.equal(notice.hidden,false);assert.match(notice.textContent,/300.*MiB/);assert.match(notice.textContent,/256.*MiB/);assert.match(notice.textContent,/IPC_FRAME_TOO_LARGE/);assert.match(notice.textContent,/2/);
 vm.runInContext("snapshot.diagnostic.active=false;render()",page.context);assert.equal(notice.hidden,true);
});

test('pending answers rank ahead of idle while blocked stays last and real status filters remain intact',()=>{
 const page=browser();const pending={...sampleRow,id:'pending',name:'Z',status:'busy',awaitingInput:true,pendingInputCount:1,inputSync:'partial'};
 const idle={...sampleRow,id:'idle',name:'A'},blocked={...pending,id:'blocked',blocked:true};
 const order=()=>page.nodes.get('rows').children.map(row=>row.children[2].children[0].dataset.duration);
 page.send([idle,blocked,pending]);assert.deepEqual(order(),['pending','idle','blocked']);assert.match(page.nodes.get('rows').children[0].textContent,/执行中 · 待回答/);assert.match(page.nodes.get('rows').children[0].textContent,/至少 1/);
 page.nodes.get('idle-first').checked=false;page.nodes.get('idle-first').listeners.change();assert.deepEqual(order(),['pending','idle','blocked']);
 vm.runInContext("filter='idle';render()",page.context);assert.deepEqual(order(),['idle']);
 vm.runInContext("filter='all'",page.context);page.send([{...pending,status:'idle'},idle]);assert.match(page.nodes.get('rows').children[0].textContent,/等待回答/);
 vm.runInContext('stream.onerror()',page.context);assert.doesNotMatch(page.nodes.get('rows').textContent,/等待回答|执行中 · 待回答/);
 page.send([{...pending,awaitingInput:false,pendingInputCount:0,inputSync:'complete'},idle]);assert.doesNotMatch(page.nodes.get('rows').textContent,/待回答/);
});

test('list durations show whole minutes at boundaries and preserve uncertainty',()=>{
 const page=browser();
 const format=row=>vm.runInContext('duration('+JSON.stringify(row)+')',page.context);
 for(const [time,want]of [[0,'不到 1 分钟'],[59000,'不到 1 分钟'],[60000,'1 分钟'],[119000,'1 分钟'],[120000,'2 分钟'],[3599000,'59 分钟'],[3600000,'1 小时 0 分'],[3661000,'1 小时 1 分']]){
  page.setTime(time);assert.equal(format(sampleRow),want);
 }
 page.setTime(65000);assert.equal(format({...sampleRow,sinceKnown:false}),'至少 1 分钟');
 assert.equal(format({...sampleRow,status:'unknown'}),'—');
 assert.equal(format({...sampleRow,since:70000}),'不到 1 分钟');
});

test('detail ticks show live seconds without rebuilding the dialog or rewriting unchanged list time',()=>{
 const page=browser();page.setTime(65000);page.send([sampleRow]);
 const list=page.all().find(node=>node.dataset?.duration===sampleRow.id);const listText=list.firstChild;
 const details=page.nodes.get('detail-fields');const table=page.nodes.get('rows');
 page.all().find(node=>node.tagName==='button'&&node.textContent==='详情 ↗').listeners.click();
 const detailTime=()=>{const index=details.children.findIndex(node=>node.textContent==='状态持续');return details.children[index+1].textContent;};
 assert.equal(detailTime(),'1 分 5 秒');const replacements=details.replacements,tableReplacements=table.replacements;
 page.setTime(66000);page.tick();assert.equal(detailTime(),'1 分 6 秒');
 assert.equal(listText.textContent,'1 分钟');assert.equal(listText.writes,0);
 assert.equal(details.replacements,replacements);assert.equal(table.replacements,tableReplacements);
 page.setTime(120000);page.tick();assert.equal(listText.textContent,'2 分钟');assert.equal(listText.writes,1);assert.equal(detailTime(),'2 分 0 秒');
 page.setTime(3661000);page.tick();assert.equal(detailTime(),'1 小时 1 分 1 秒');
 page.nodes.get('close-detail').listeners.click();const closedTime=detailTime();page.setTime(3662000);page.tick();assert.equal(detailTime(),closedTime);
});

test('open detail preserves lower-bound timing and invalidates stale state after disconnect',()=>{
 const page=browser();page.setTime(65000);page.send([{...sampleRow,sinceKnown:false}]);
 page.all().find(node=>node.tagName==='button'&&node.textContent==='详情 ↗').listeners.click();
 const details=page.nodes.get('detail-fields');const value=()=>details.children[details.children.findIndex(node=>node.textContent==='状态持续')+1].textContent;
 assert.equal(value(),'至少 1 分 5 秒');page.setTime(66000);page.tick();assert.equal(value(),'至少 1 分 6 秒');
 vm.runInContext('stream.onerror()',page.context);assert.equal(value(),'—');
 assert.equal(page.all().find(node=>node.dataset?.duration===sampleRow.id).firstChild.textContent,'—');
});

test('blocked windows sort last with either idle-first setting and keep their real state',()=>{
 const page=browser();
 const blocked={...sampleRow,id:'blocked',name:'A',blocked:true,blockReason:'等待资料'};
 const busy={...sampleRow,id:'busy',name:'B',status:'busy'},idle={...sampleRow,id:'idle',name:'Z'};
 const order=()=>page.nodes.get('rows').children.map(row=>row.children[2].children[0].dataset.duration);
 page.send([blocked,busy,idle]);assert.deepEqual(order(),['idle','busy','blocked']);
 page.nodes.get('idle-first').checked=false;page.nodes.get('idle-first').listeners.change();assert.deepEqual(order(),['busy','idle','blocked']);
 const blockedRow=page.nodes.get('rows').children.at(-1);assert.match(blockedRow.textContent,/空闲/);assert.match(blockedRow.textContent,/已阻塞/);assert.match(blockedRow.textContent,/等待资料/);
 page.send([{...blocked,blocked:false,blockReason:''},busy,idle]);assert.deepEqual(order(),['blocked','busy','idle']);
});

test('blocking editor confirms on Enter and leaves Shift+Enter and IME keys alone',async()=>{
 const requests=[];
 const page=browser({fetch:async(url,options)=>{requests.push({url,...JSON.parse(options.body)});return {ok:true,json:async()=>({blocked:true})};}});
 const input=page.nodes.get('block-reason'),form=page.nodes.get('block-form'),dialog=page.nodes.get('block-dialog');
 let submission;
 form.requestSubmit=()=>{submission=form.listeners.submit({preventDefault(){}});};
 const keydown=options=>{
  let prevented=false;
  input.listeners.keydown({key:'Enter',preventDefault(){prevented=true;},...options});
  return prevented;
 };
 for(const [row,label] of [[sampleRow,'标记阻塞'],[{...sampleRow,blocked:true,blockReason:'旧原因'},'编辑原因']]){
  page.send([row]);page.all().find(node=>node.tagName==='button'&&node.textContent===label).listeners.click();
  const reason=label+'\n等待资料';input.value=reason;
  const previousCount=requests.length;
  assert.equal(keydown({shiftKey:true}),false);
  assert.equal(keydown({isComposing:true}),false);
  assert.equal(keydown({keyCode:229}),false);
  assert.equal(requests.length,previousCount);
  assert.equal(dialog.open,true);
  assert.equal(keydown({}),true);
  await submission;
  assert.equal(requests.length,previousCount+1);
  assert.deepEqual(requests.at(-1),{url:'/api/block',rowId:sampleRow.id,blocked:true,reason});
  assert.equal(dialog.open,false);
 }
});

test('blocking editor preserves typed reasons across live updates and permits retry and restore',async()=>{
 const requests=[];let fail=false;
 const page=browser({fetch:async(url,options)=>{requests.push({url,...JSON.parse(options.body)});return {ok:!fail,json:async()=>fail?{error:'窗口已离线'}:{blocked:JSON.parse(options.body).blocked}};}});
 const click=label=>page.all().find(node=>node.tagName==='button'&&node.textContent===label).listeners.click();
 const dialog=page.nodes.get('block-dialog'),input=page.nodes.get('block-reason'),form=page.nodes.get('block-form'),error=page.nodes.get('block-error');
 page.send([sampleRow]);click('标记阻塞');assert.equal(dialog.open,true);assert.equal(input.value,'');assert.equal(input.focused,true);
 const reason='<img src=x onerror=alert(1)> 等待资料';input.value=reason;
 page.send([{...sampleRow,status:'busy'}]);assert.equal(input.value,reason,'SSE must not overwrite an in-progress edit');
 await form.listeners.submit({preventDefault(){}});assert.equal(dialog.open,false);
 assert.deepEqual(requests[0],{url:'/api/block',rowId:sampleRow.id,blocked:true,reason});
 page.send([{...sampleRow,blocked:true,blockReason:reason}]);assert.equal(page.all().find(node=>node.className==='block-note').textContent,reason,'reason remains literal text');
 click('编辑原因');assert.equal(input.value,reason);input.value='改为等待回复';fail=true;
 await form.listeners.submit({preventDefault(){}});assert.equal(dialog.open,true);assert.equal(input.value,'改为等待回复');assert.equal(error.hidden,false);assert.match(error.textContent,/离线/);assert.equal(page.nodes.get('save-block').disabled,false);
 fail=false;await form.listeners.submit({preventDefault(){}});assert.equal(dialog.open,false);
 await click('解除阻塞');assert.deepEqual(requests.at(-1),{url:'/api/block',rowId:sampleRow.id,blocked:false,reason:''});
});

test('ambiguous windows remain searchable by every member project name and directory',()=>{
 const page=browser();const row={...sampleRow,name:'多项目窗口',cwd:'',projectAmbiguous:true,mapping:'ambiguous',sessions:[{...sampleRow,name:'fixture-current',cwd:'D:/fixture-current'},{...sampleRow,id:'history',name:'fixture-history',cwd:'D:/fixture-history'}]};
 page.send([row]);
 for(const query of ['fixture-current','d:/fixture-history']){page.nodes.get('search').value=query;page.nodes.get('search').listeners.input();assert.ok(page.all().some(node=>node.dataset?.duration===row.id),query);}
 page.nodes.get('search').value='no-such-project';page.nodes.get('search').listeners.input();assert.ok(!page.all().some(node=>node.dataset?.duration===row.id));
});

test('viewing panels label shared sessions and keep unknown window association explicit',()=>{
 const page=browser();page.send([{...sampleRow,id:'panel:view:local',viewClientId:'viewer',displayKind:'panel',sharedSessionCount:1},
  {...sampleRow,id:'session:orphan',displayKind:'unassigned',name:'orphan'}]);
 const text=page.nodes.get('rows').textContent;assert.match(text,/同名窗口唯一时直接前往/);assert.match(text,/1 个共享会话/);assert.match(text,/窗口归属待确认/);
 assert.match(page.nodes.get('showing').textContent,/2 个独立 Codex 会话/);
});

test('WorkBuddy keeps its own status when the Codex collector is disconnected',()=>{
 const page=browser();
 const workBuddy={id:'workbuddy:fixture',name:'WorkBuddy',application:'workbuddy',status:'busy',reason:'有任务正在执行',sessions:[]};
 page.send([sampleRow,workBuddy],{connection:'disconnected',sessionCount:1});
 assert.equal(page.nodes.get('count-busy').textContent,'1');
 assert.equal(page.nodes.get('count-idle').textContent,'0');
 assert.match(page.nodes.get('rows').textContent,/WorkBuddy/);
 assert.match(page.nodes.get('showing').textContent,/1 个独立 Codex 会话/);
});

test('clicking a row selects it, follows it across refreshes and clears when it is no longer visible',()=>{
 const page=browser();const a={...sampleRow,id:'a',name:'A'},b={...sampleRow,id:'b',name:'B'},c={...sampleRow,id:'c',name:'C'};
 page.send([a,b,c]);assert.equal(page.selected(),null);
 page.rows().find(node=>node.dataset.rowId==='b').listeners.click();assert.equal(page.selected(),'b');
 page.send([c,b,a]);assert.equal(page.selected(),'b','selection follows the row, not its position');
 vm.runInContext("filter='idle';render()",page.context);assert.equal(page.selected(),'b');
 vm.runInContext("filter='busy';render()",page.context);assert.equal(page.selected(),null,'hidden by the status filter');
 vm.runInContext("filter='all'",page.context);page.send([a,b]);page.rows().find(node=>node.dataset.rowId==='b').listeners.click();
 page.send([a]);assert.equal(page.selected(),null,'the window closed');
 page.send([]);page.rows().find(node=>node.dataset.rowId==='a')?.listeners.click();assert.equal(page.selected(),null);
});

test('arrow keys move the selection through visible rows without wrapping and Enter navigates to it',async()=>{
 const requests=[];const page=browser({fetch:async(url,options)=>{requests.push({url,...JSON.parse(options.body)});return {ok:true,json:async()=>({status:'activated',desktop:'桌面 1',title:'fixture'})};}});
 const a={...sampleRow,id:'a',name:'A'},b={...sampleRow,id:'b',name:'B'},c={...sampleRow,id:'c',name:'C'};page.send([a,b,c]);
 assert.equal(page.press('Enter'),false);assert.equal(requests.length,0,'nothing selected');
 page.press('ArrowUp');assert.equal(page.selected(),'c');
 page.press('ArrowDown');assert.equal(page.selected(),'c','no wrap at the bottom');
 page.press('ArrowUp');page.press('ArrowUp');assert.equal(page.selected(),'a');
 assert.equal(page.rows().find(node=>node.dataset.rowId==='a').scrolled?.block,'nearest','arrow selection scrolls the row into view');
 page.press('ArrowUp');assert.equal(page.selected(),'a','no wrap at the top');
 page.nodes.get('search').value='B';page.nodes.get('search').listeners.input();assert.equal(page.selected(),null);
 page.press('ArrowDown');assert.equal(page.selected(),'b');
 page.send([{...b,status:'busy'}]);assert.equal(page.rows()[0].scrolled,undefined,'a refresh does not scroll the list');
 assert.equal(page.selected(),'b');
 assert.equal(page.press('Enter'),true);await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,[{url:'/api/window',rowId:'b'}]);
 assert.match(page.nodes.get('window-message').textContent,/已前往 桌面 1/);
});

test('list keys are ignored in text fields, open dialogs, while navigating and during IME composition or key repeat',async()=>{
 let release;const requests=[];const page=browser({fetch:(url,options)=>{requests.push({url,...JSON.parse(options.body)});return new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({status:'activated',desktop:'桌面 1',title:'fixture'})});});}});
 page.send([{...sampleRow,id:'a'},{...sampleRow,id:'b'}]);
 page.focus(page.nodes.get('search'));page.press('ArrowDown');assert.equal(page.selected(),null);
 page.focus(page.nodes.get('block-reason'));page.press('ArrowDown');page.press('Enter');assert.equal(page.selected(),null);assert.equal(requests.length,0);
 page.focus(null);page.press('ArrowDown',{isComposing:true});assert.equal(page.selected(),null);
 page.press('ArrowDown');assert.equal(page.selected(),'a');
 page.nodes.get('detail').open=true;page.press('ArrowDown');page.press('Enter');assert.equal(page.selected(),'a');assert.equal(requests.length,0);page.nodes.get('detail').open=false;
 page.focus(page.all().find(node=>node.tagName==='button'&&node.textContent==='详情 ↗'));page.press('Enter');assert.equal(requests.length,0,'a focused row button keeps its own Enter');page.focus(null);
 page.press('Enter',{isComposing:true});assert.equal(requests.length,0);
 page.press('Enter');page.press('Enter');page.press('Enter',{repeat:true});assert.equal(requests.length,1,'one navigation at a time');
 release();await new Promise(resolve=>setImmediate(resolve));
 page.press('Enter');assert.equal(requests.length,2);
});

test('Enter on an ambiguous row opens the window picker and empty lists ignore list keys',async()=>{
 const page=browser({fetch:async()=>({ok:true,json:async()=>({status:'choose',reason:'多个同名窗口',windows:[]})})});
 page.send([{...sampleRow,id:'a'}]);page.press('ArrowDown');page.press('Enter');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(page.nodes.get('window-picker').open,true);assert.match(page.nodes.get('window-message').textContent,/请选择/);
 page.send([]);assert.equal(page.press('ArrowDown'),false);assert.equal(page.press('Enter'),false);assert.equal(page.selected(),null);
});

test('clicking outside the rows or pressing Escape clears the selection',()=>{
 const page=browser();page.send([{...sampleRow,id:'a'},{...sampleRow,id:'b'}]);
 page.press('ArrowDown');assert.equal(page.selected(),'a');
 page.click({closest:()=>page.rows()[0]});assert.equal(page.selected(),'a','a click inside the selected row keeps it');
 page.press('Escape');assert.equal(page.selected(),null);
 page.press('Escape');page.click({closest:()=>null});assert.equal(page.selected(),null,'nothing selected stays harmless');
 page.press('ArrowDown');assert.equal(page.selected(),'a');
 page.click({closest:()=>null});assert.equal(page.selected(),null,'a click elsewhere clears it');
 page.press('ArrowDown');page.nodes.get('detail').open=true;page.press('Escape');assert.equal(page.selected(),'a','Escape only closes an open dialog');
});

test('multi-project panels expose their session projects in the main list',()=>{
 const page=browser();page.send([{...sampleRow,name:'多项目面板',cwd:'',projectAmbiguous:true,displayKind:'panel',viewClientId:'viewer',sessions:[{...sampleRow,name:'project-workboard-repo'},{...sampleRow,name:'Temp'}]}]);
 const text=page.nodes.get('rows').textContent;assert.match(text,/project-workboard-repo/);assert.match(text,/Temp/);
});

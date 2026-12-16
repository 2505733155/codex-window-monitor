'use strict';
const $=id=>document.getElementById(id);
const labels={idle:'空闲',busy:'执行中',attention:'待处理',unknown:'未知'};
let snapshot={rows:[],connection:'connecting'},linked=false,lastMessage=0,selectedId=null,filter='all';
let navigating=false,navigationRowId=null;
let blockRowId=null,blockSaving=false,activeRowId=null;
try{filter=localStorage.getItem('codex-filter')||'all';$('search').value=localStorage.getItem('codex-search')||'';$('idle-first').checked=localStorage.getItem('codex-idle-first')!=='false';}catch{}
if(!['all','idle','busy','other'].includes(filter))filter='all';
function element(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function effective(row){return linked&&(row.application==='workbuddy'||snapshot.connection==='connected')?row:{...row,status:'unknown',awaitingInput:false,pendingInputCount:0,inputSync:'unknown',reason:'连接已中断，状态未确认'};}
function statusLabel(row){return row.awaitingInput?(row.status==='idle'?'等待回答':(labels[row.status]||'未知')+' · 待回答'):labels[row.status]||'未知';}
function inputNote(row){
 const count=row.pendingInputCount||0,sync=row.inputSync;
 return (count?(sync==='complete'?'':'至少 ')+count+' 个问题待回答':'')+(sync&&sync!=='complete'?(count?' · ':'')+(sync==='partial'?'问题记录未完全同步':'待回答状态未确认'):'');
}
function stateNote(row){return [row.reason,inputNote(row)].filter(Boolean).join(' · ');}
function panelId(row,length){return (row.viewClientId||row.ownerClientId||'').replace(/^relay-/,'').slice(0,length);}
function panelNote(row){
 if(row.displayKind==='unassigned')return '窗口归属待确认';
 if(row.displayKind!=='panel')return '';
 if(row.workspaceMatched)return '已按匹配工作区汇总';
 if(row.relayThreadId)return 'Codex 服务 · 按已加载会话汇总';
 return row.requiresWindowSelection?'会话面板 · 前往时选择窗口':'会话面板 · 同名窗口唯一时直接前往';
}
function duration(row,precise=false){
 if(row.status==='unknown')return '—';
 const seconds=Math.max(0,Math.floor((Date.now()-row.since)/1000));let text;
 if(seconds<60)text=precise?seconds+' 秒':'不到 1 分钟';
 else if(seconds<3600)text=precise?Math.floor(seconds/60)+' 分 '+seconds%60+' 秒':Math.floor(seconds/60)+' 分钟';
 else text=Math.floor(seconds/3600)+' 小时 '+Math.floor(seconds%3600/60)+' 分'+(precise?' '+seconds%60+' 秒':'');
 return (row.sinceKnown?'':'至少 ')+text;
}
function save(){try{localStorage.setItem('codex-filter',filter);localStorage.setItem('codex-search',$('search').value);localStorage.setItem('codex-idle-first',$('idle-first').checked);}catch{}}
function visibleRows(){
 const query=$('search').value.trim().toLowerCase();
 return snapshot.rows.map(effective).filter(row=>(filter==='all'||row.status===filter||filter==='other'&&!['idle','busy'].includes(row.status))&&[row,...(row.sessions||[])].some(value=>((value.name||'')+' '+(value.cwd||'')).toLowerCase().includes(query)))
  .sort((a,b)=>Number(!!a.blocked)-Number(!!b.blocked)||Number(!!b.awaitingInput)-Number(!!a.awaitingInput)||($('idle-first').checked?(a.status==='idle'?0:1)-(b.status==='idle'?0:1)||a.name.localeCompare(b.name):0));
}
function selectRow(id){if(id===activeRowId)return;activeRowId=id;render();}
function render(){
 const rows=snapshot.rows.map(effective),visible=visibleRows();
 const counts={all:rows.length,idle:0,busy:0,other:0};for(const row of rows)counts[['idle','busy'].includes(row.status)?row.status:'other']++;
 for(const key of Object.keys(counts))$('count-'+key).textContent=counts[key];
 document.querySelectorAll('[data-filter]').forEach(button=>{button.classList.toggle('active',button.dataset.filter===filter);button.setAttribute('aria-pressed',String(button.dataset.filter===filter));});
 const body=$('rows');body.replaceChildren();
 if(!visible.length){const tr=element('tr'),td=element('td','empty',rows.length?'没有匹配的窗口':'尚未发现窗口；请打开 VS Code 的 Codex 面板或 WorkBuddy。');td.colSpan=4;tr.append(td);body.append(tr);}
 if(activeRowId&&!visible.some(row=>row.id===activeRowId))activeRowId=null;
 for(const row of visible){
  const tr=element('tr',row.blocked?'blocked-row':''),projectCell=element('td'),project=element('div','project'),folder=element('span','folder','▱'),info=element('div'),name=element('div','project-name',row.name);
  tr.dataset.rowId=row.id;tr.classList.toggle('selected-row',row.id===activeRowId);tr.setAttribute('aria-selected',String(row.id===activeRowId));tr.addEventListener('click',()=>selectRow(row.id));
  folder.setAttribute('aria-hidden','true');
  if(row.mapping==='ambiguous'||row.displayKind==='panel')name.append(element('span','short-id',panelId(row,6)));
  if(row.sessionCount>1)name.append(element('span','session-count',row.sessionCount+' 个会话'));
  if(row.blocked)name.append(element('span','block-tag','已阻塞'));
  const projectText=row.application==='workbuddy'?'桌面应用':row.cwd||(row.projectAmbiguous?'会话项目：'+[...new Set((row.sessions||[]).map(session=>session.name).filter(Boolean))].join('、'):'目录待识别');
  const directory=element('div','project-path',projectText);directory.title=projectText;info.append(name,directory);
  if(panelNote(row))info.append(element('div','state-note',panelNote(row)));
  if(row.sharedSessionCount)info.append(element('div','state-note',row.sharedSessionCount+' 个共享会话（其他面板也在查看）'));
  if(row.blocked){const note=element('div','block-note',row.blockReason||'未填写阻塞原因');note.title=row.blockReason||'未填写阻塞原因';info.append(note);}
  project.append(folder,info);projectCell.append(project);
  const statusCell=element('td'),badge=element('span','badge '+row.status+(row.awaitingInput?' awaiting-input':'')),dot=element('i','dot');badge.append(dot,document.createTextNode(statusLabel(row)));statusCell.append(badge,element('div','state-note',stateNote(row)));
  const timeCell=element('td'),elapsed=element('div','elapsed',duration(row));elapsed.dataset.duration=row.id;elapsed.append(element('small',null,row.status==='unknown'?'状态未确认':row.sinceKnown?(row.status==='idle'?'空闲时长':'当前状态时长'):'监测以来'));timeCell.append(elapsed);
  const actionCell=element('td'),actions=element('div','row-actions'),go=element('button','detail-button go-button',navigating&&navigationRowId===row.id?'正在前往…':'前往窗口');
  go.dataset.windowAction=row.id;go.disabled=navigating;go.setAttribute('aria-label','前往 '+row.name+' 所在的窗口');go.addEventListener('click',()=>navigateWindow(row.id));
  const button=element('button','detail-button','详情 ↗');button.setAttribute('aria-label','查看 '+row.name+' 的详情');button.addEventListener('click',()=>{selectedId=row.id;renderDetail();$('detail').showModal();});actions.append(go,button);
  const block=element('button','detail-button',row.blocked?'编辑原因':'标记阻塞');block.dataset.blockAction=row.id;block.disabled=blockSaving;block.setAttribute('aria-label',(row.blocked?'编辑阻塞原因：':'标记阻塞：')+row.name);block.addEventListener('click',()=>openBlock(row.id));actions.append(block);
  if(row.blocked){const restore=element('button','detail-button restore-button','解除阻塞');restore.dataset.blockAction=row.id;restore.disabled=blockSaving;restore.setAttribute('aria-label','解除阻塞：'+row.name);restore.addEventListener('click',()=>setWindowBlocked(row.id,false));actions.append(restore);}
  actionCell.append(actions);
  tr.append(projectCell,statusCell,timeCell,actionCell);body.append(tr);
 }
 $('showing').textContent='显示 '+visible.length+' / '+rows.length+' 个条目 · 共 '+(snapshot.sessionCount??rows.length)+' 个独立 Codex 会话';
 $('connection').textContent=linked?(snapshot.connection==='connected'?'● 实时连接':(rows.some(row=>row.application==='workbuddy')?'● WorkBuddy · 等待 Codex':'○ 等待 Codex')):'○ 页面连接中断';
 const diagnostic=snapshot.diagnostic;
 $('notice').hidden=linked&&snapshot.connection==='connected'&&!diagnostic?.active;
 const bytes=value=>value>=1048576?(value/1048576).toFixed(2)+' MiB':value>=1024?(value/1024).toFixed(2)+' KiB':value+' B';
 $('notice').textContent=diagnostic?.active?[diagnostic.message,diagnostic.observedBytes!=null?'实际 '+bytes(diagnostic.observedBytes):'',diagnostic.limitBytes!=null?'上限 '+bytes(diagnostic.limitBytes):'','错误码 '+diagnostic.code,'最近发生 '+new Date(diagnostic.lastOccurredAt).toLocaleString(),'累计 '+diagnostic.count+' 次','该次连接的状态已失效，正在重新同步；无法从消息头确认来源窗口。'].filter(Boolean).join(' · '):linked?(snapshot.connectionReason||'等待连接 Codex'):'本机监控服务连接中断，旧状态已标为未知；正在重新连接。';
 if($('detail').open)renderDetail();
}
function renderDetail(){
 const original=snapshot.rows.find(row=>row.id===selectedId);if(!original){$('detail').close();return;}const row=effective(original);
 $('detail-title').textContent=row.name;$('detail-fields').replaceChildren();
 const fields=row.application==='workbuddy'
  ?[['WorkBuddy 状态',statusLabel(row)+' · '+stateNote(row)],['状态持续',duration(row,true)],['最后确认',row.lastSeen?new Date(row.lastSeen).toLocaleString():'尚未确认']]
  :[['会话项目目录',row.cwd||'待识别'],['Codex 状态',statusLabel(row)+' · '+stateNote(row)],['状态持续',duration(row,true)],['窗口对应',panelNote(row)||'窗口归属待确认'],['最后确认',row.lastSeen?new Date(row.lastSeen).toLocaleString():'尚未确认'],['面板标识',row.viewClientId?panelId(row,8):'尚未确认'],['会话数量',String(row.sessionCount||1)]];
 if(row.blocked)fields.splice(2,0,['阻塞原因',row.blockReason||'未填写原因']);
 for(const [title,value]of fields){const dd=element('dd',null,value);if(title==='状态持续')dd.id='detail-duration';$('detail-fields').append(element('dt',null,title),dd);}
 const section=$('detail-session-section');if(section)section.hidden=row.application==='workbuddy';
 const list=$('detail-sessions');if(list){
  list.replaceChildren();
  for(const original of row.sessions||[row]){
   const session=effective(original),card=element('div','session-card'),head=element('div','session-head'),badge=element('span','badge '+session.status+(session.awaitingInput?' awaiting-input':''),statusLabel(session));
   head.append(element('span','session-id',session.threadId.slice(0,12)),badge);
   if(session.shared)head.append(element('span','session-count','共享会话'));
   if(session.outsideWorkspace)head.append(element('span','session-count','其他项目 · 不计入窗口状态'));
   const elapsed=element('span','session-elapsed',duration(session,true));elapsed.dataset.sessionDuration=session.id;
   card.append(head,element('div','state-note',stateNote(session)),elapsed);
   if(session.cwd&&session.cwd!==row.cwd)card.append(element('div','session-path',session.cwd));
   list.append(card);
  }
 }
}
function openBlock(rowId){
 if(blockSaving)return;
 const row=snapshot.rows.find(value=>value.id===rowId);if(!row)return;
 blockRowId=rowId;$('block-project').textContent=row.name;$('block-reason').value=row.blockReason||'';$('block-error').hidden=true;
 $('save-block').textContent=row.blocked?'保存原因':'标记阻塞';$('block-dialog').showModal();$('block-reason').focus();
}
function blockButtons(){
 document.querySelectorAll('[data-block-action]').forEach(button=>{button.disabled=blockSaving;});
 for(const id of ['save-block','cancel-block','close-block','block-reason']){const node=$(id);if(node)node.disabled=blockSaving;}
}
async function setWindowBlocked(rowId,blocked,reason=''){
 if(blockSaving)return;blockSaving=true;blockButtons();
 const dialog=$('block-dialog'),errorNode=$('block-error');if(errorNode)errorNode.hidden=true;
 try{
  const response=await fetch('/api/block',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rowId,blocked,reason}),signal:AbortSignal.timeout(10000)});
  const result=await response.json();if(!response.ok)throw new Error(result.error||'修改阻塞标记失败，请重试');
  if(dialog?.open&&blockRowId===rowId)dialog.close();
  navigationMessage(blocked?'阻塞标记已保存，窗口将排到列表末尾。':'已解除阻塞，恢复正常排序。');
 }catch(error){
  const message=error.name==='TimeoutError'?'请求超时，请重试':error.message||'无法连接监控服务，请重试';
  if(dialog?.open&&blockRowId===rowId){errorNode.textContent=message;errorNode.hidden=false;}else navigationMessage(message,true);
 }finally{blockSaving=false;blockButtons();}
}
function navigationMessage(message,error=false){const node=$('window-message');node.textContent=message;node.hidden=false;node.classList.toggle('error',error);}
function navigationButtons(){
 document.querySelectorAll('[data-window-action]').forEach(button=>{button.disabled=navigating;button.textContent=navigating&&button.dataset.windowAction===navigationRowId?'正在前往…':'前往窗口';});
 document.querySelectorAll('[data-window-choice]').forEach(button=>{button.disabled=navigating;});
 const close=$('close-window-picker');if(close)close.disabled=navigating;
}
async function navigateWindow(rowId,choiceId){
 if(navigating)return;navigating=true;navigationRowId=rowId;navigationButtons();navigationMessage('正在定位并切换窗口…');
 try{
  const response=await fetch('/api/window',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rowId,choiceId}),signal:AbortSignal.timeout(25000)});
  const result=await response.json();if(!response.ok)throw new Error(result.error||'窗口跳转失败，请重试');
  if(result.status==='choose'){
   $('window-picker-reason').textContent=result.reason;$('window-choices').replaceChildren();
   for(const window of result.windows){
    const button=element('button','window-choice');button.dataset.windowChoice=window.choiceId;
    button.append(element('strong',null,window.title),element('span',null,[window.desktop,window.current?'当前桌面':'',window.minimized?'已最小化':''].filter(Boolean).join(' · ')));
    button.addEventListener('click',()=>navigateWindow(rowId,window.choiceId));$('window-choices').append(button);
   }
   if(!$('window-picker').open)$('window-picker').showModal();navigationMessage('请选择对应的 VS Code 窗口。');
  }else if(result.status==='activated'){
   if($('window-picker').open)$('window-picker').close();navigationMessage('已前往 '+result.desktop+'：'+result.title);
  }else throw new Error('窗口操作响应无效，请重试');
 }catch(error){
  if($('window-picker').open)$('window-picker').close();navigationMessage(error.name==='TimeoutError'?'窗口操作超时，请重试':error.message||'无法连接监控服务，请重新启动监控',true);
 }finally{navigating=false;navigationRowId=null;navigationButtons();}
}
document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{filter=button.dataset.filter;save();render();}));
$('search').addEventListener('input',()=>{save();render();});$('idle-first').addEventListener('change',()=>{save();render();});
$('close-detail').addEventListener('click',()=>$('detail').close());$('detail').addEventListener('click',event=>{if(event.target===$('detail')){const r=$('detail').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('detail').close();}});
$('close-window-picker')?.addEventListener('click',()=>{if(!navigating)$('window-picker').close();});
$('window-picker')?.addEventListener('cancel',event=>{if(navigating)event.preventDefault();});
$('block-reason')?.addEventListener('keydown',event=>{
 if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)return;
 event.preventDefault();
 if(!event.repeat)$('block-form').requestSubmit();
});
$('block-form')?.addEventListener('submit',event=>{event.preventDefault();return setWindowBlocked(blockRowId,true,$('block-reason').value);});
for(const id of ['cancel-block','close-block'])$(id)?.addEventListener('click',()=>{if(!blockSaving)$('block-dialog').close();});
$('block-dialog')?.addEventListener('cancel',event=>{if(blockSaving)event.preventDefault();});
function handleListKey(event){
 if(event.isComposing||event.keyCode===229)return;
 const focused=(document.activeElement?.tagName||'').toLowerCase();
 if(focused==='input'||focused==='textarea')return;
 if($('detail').open||$('window-picker')?.open||$('block-dialog')?.open)return;
 if(event.key==='Escape'){if(activeRowId){activeRowId=null;render();}return;}
 if(event.key==='ArrowDown'||event.key==='ArrowUp'){
  const ids=visibleRows().map(row=>row.id);if(!ids.length)return;
  event.preventDefault();
  const index=ids.indexOf(activeRowId);
  activeRowId=ids[event.key==='ArrowDown'?(index<0?0:Math.min(index+1,ids.length-1)):(index<0?ids.length-1:Math.max(index-1,0))];
  render();
  [...$('rows').children].find(node=>node.dataset.rowId===activeRowId)?.scrollIntoView?.({block:'nearest'});return;
 }
 // A focused row button keeps its own Enter; the list only acts when focus is elsewhere.
 if(event.key==='Enter'&&!event.repeat&&activeRowId&&!navigating&&focused!=='button'){event.preventDefault();navigateWindow(activeRowId);}
}
document.addEventListener('keydown',handleListKey);
// Clicking anywhere outside the data rows drops the selection; clicks inside a row (including its buttons) keep it.
document.addEventListener('click',event=>{if(activeRowId&&!event.target?.closest?.('[data-row-id]')){activeRowId=null;render();}});
let stream;
function connect(){
 stream?.close();const current=new EventSource('/events');stream=current;
 current.addEventListener('state',event=>{if(stream!==current)return;try{const data=JSON.parse(event.data);if(!Array.isArray(data.rows))throw new Error('invalid state');snapshot=data;linked=true;lastMessage=Date.now();render();}catch{linked=false;render();}});
 current.addEventListener('heartbeat',()=>{if(stream===current)lastMessage=Date.now();});
 current.onerror=()=>{if(stream!==current)return;linked=false;render();};
}
connect();
setInterval(()=>{
 if(linked&&Date.now()-lastMessage>25000){linked=false;render();connect();return;}
 for(const node of document.querySelectorAll('[data-duration]')){const row=snapshot.rows.find(r=>r.id===node.dataset.duration);if(row&&node.firstChild){const text=duration(effective(row));if(node.firstChild.textContent!==text)node.firstChild.textContent=text;}}
 if($('detail').open){
  const row=snapshot.rows.find(r=>r.id===selectedId),node=$('detail-duration');if(row&&node){const text=duration(effective(row),true);if(node.textContent!==text)node.textContent=text;}
  if(row)for(const elapsed of document.querySelectorAll('[data-session-duration]')){const session=(row.sessions||[row]).find(value=>value.id===elapsed.dataset.sessionDuration);if(session){const text=duration(effective(session),true);if(elapsed.textContent!==text)elapsed.textContent=text;}}
 }
},1000);
render();

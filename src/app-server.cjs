'use strict';
const {ProjectedJSON}=require('./stream-json.cjs');
const {itemProjection,projectedReply}=require('./input-state.cjs');

const runtimeStatus={type:'type',activeFlags:['type']};
const thread={id:'id',cwd:'path',status:runtimeStatus};
const shape={id:'id',method:'id',params:{thread,threadId:'id',turnId:'id',turn:{id:'id',status:'type'},item:itemProjection,requestId:'id',status:runtimeStatus},
 result:{thread,data:[{id:'id',cwd:'path'}],status:'type'},error:{code:'number'}};
const threadMethods=new Set(['thread/start','thread/resume','thread/fork','thread/unsubscribe','thread/read','thread/list']);
const statuses=new Set(['idle','active','notLoaded','systemError','unknown']);
const maxSessions=128;

function observeLines(onMessage,onFault=()=>{}){
 let parser,bytes=0,discarding=false;
 return chunk=>{
  for(let offset=0;offset<chunk.length;){
   const newline=chunk.indexOf(10,offset),end=newline<0?chunk.length:newline;
   const part=chunk.subarray(offset,end);
   if(!discarding){
    try{
     bytes+=part.length;
     if(bytes>256*1024*1024)throw new Error('app-server message too large');
     if(part.length)(parser||=new ProjectedJSON(shape)).push(part);
     if(newline>=0&&parser)onMessage(parser.finish());
    }catch{discarding=true;onFault();}
   }
   if(newline>=0){parser=undefined;bytes=0;discarding=false;}
   offset=newline<0?chunk.length:newline+1;
  }
 };
}

const validId=id=>typeof id==='string'&&/^[\w-]{1,100}$/.test(id);
function requestId(id){
 return Number.isSafeInteger(id)||typeof id==='string'&&id.length<=100?JSON.stringify(id):null;
}
class AppServerStatus{
 constructor(){this.sessions=new Map();this.requests=new Map();this.questions=new Map();this.asyncQuestions=new Map();this.directories=new Map();this.ready=false;}
 invalidate(){
  for(const row of this.sessions.values()){row.type='unknown';row.flags=[];}
  this.requests.clear();this.questions.clear();this.asyncQuestions.clear();
 }
 fromClient(message){
  const id=requestId(message?.id),method=message?.method;
  if(id===null||method!=='initialize'&&!threadMethods.has(method))return;
  if(this.requests.size>=512)this.requests.clear();
  this.requests.set(id,{method,threadId:message.params?.threadId});
 }
 rememberDirectory(id,cwd){
  if(!validId(id)||typeof cwd!=='string'||!cwd||cwd.length>4096)return;
  this.directories.delete(id);this.directories.set(id,cwd);
  if(this.directories.size>512)this.directories.delete(this.directories.keys().next().value);
  const session=this.sessions.get(id);
  if(session&&!session.cwd)session.cwd=cwd;
 }
 store(id,status,cwd){
  if(!validId(id))return;
  if(status?.type==='notLoaded'){this.remove(id);return;}
  if(this.sessions.size>=maxSessions&&!this.sessions.has(id))return;
  const previous=this.sessions.get(id);
  this.rememberDirectory(id,cwd);
  this.sessions.set(id,{threadId:id,cwd:typeof cwd==='string'&&cwd&&cwd.length<=4096?cwd:previous?.cwd||this.directories.get(id)||'',
   type:statuses.has(status?.type)?status.type:'unknown',
   flags:Array.isArray(status?.activeFlags)?status.activeFlags.filter(flag=>typeof flag==='string'&&flag.length<=50).slice(0,20):[]});
 }
 remove(id){
  this.sessions.delete(id);this.asyncQuestions.delete(id);
  for(const [request,value]of this.questions)if(value.threadId===id)this.questions.delete(request);
 }
 observeQuestionItem(threadId,turnId,item,completed){
  if(!this.sessions.has(threadId)||!validId(turnId)||!item)return;
  let current=this.asyncQuestions.get(threadId);
  if(item.type==='agentMessage'&&item.delivery==='async'&&typeof item.id==='string'&&item.id.length>0&&item.id.length<=512&&item.questions?.length){
   if(current?.turnId!==turnId){
    current={turnId,pending:new Set(),answered:new Set()};
    this.asyncQuestions.set(threadId,current);
   }
   for(let index=0;index<Math.min(item.questions.length,512)&&current.pending.size+current.answered.size<512;index++){
    const key=JSON.stringify(['request_user_input_async',item.id,index]);
    if(!current.answered.has(key))current.pending.add(key);
   }
   return;
  }
  if(!completed||!current||item.type!=='userMessage'&&item.type!=='steeringUserMessage')return;
  if(item.type==='steeringUserMessage'&&item.status!=='accepted'&&item.steerAcknowledged!==true)return;
  const parts=item.input||item.content||[];
  const replies=parts.map(part=>projectedReply(part?.text)).filter(Boolean);
  if(replies.some(reply=>reply.invalid))return;
  const ids=replies.flatMap(reply=>reply.ids);
  if(ids.length){
   for(const key of ids)if(current.pending.delete(key))current.answered.add(key);
  }else if(parts.length&&current.turnId!==turnId)this.asyncQuestions.delete(threadId);
 }
 fromServer(message){
  const id=requestId(message?.id),params=message?.params,threadId=params?.threadId;
  switch(message?.method){
   case 'thread/status/changed':this.store(threadId,params.status);return;
   case 'thread/started':if(params?.thread)this.store(params.thread.id,params.thread.status,params.thread.cwd);return;
   case 'thread/closed':case 'thread/archived':this.remove(threadId);return;
   case 'item/started':case 'item/completed':
    this.observeQuestionItem(threadId,params?.turnId,params?.item,message.method==='item/completed');return;
   case 'item/tool/requestUserInput':
    if(id!==null&&validId(threadId)&&this.questions.size<512)this.questions.set(id,{threadId,turnId:params.turnId});
    return;
   case 'serverRequest/resolved':{
    const resolved=requestId(params?.requestId);
    if(this.questions.get(resolved)?.threadId===threadId)this.questions.delete(resolved);
    return;
   }
   case 'turn/completed':
    if(this.asyncQuestions.get(threadId)?.turnId===params?.turn?.id&&['failed','interrupted'].includes(params?.turn?.status))this.asyncQuestions.delete(threadId);
    if(validId(params?.turn?.id)){
     for(const [key,value]of this.questions)if(value.threadId===threadId&&value.turnId===params.turn.id)this.questions.delete(key);
    }
    return;
  }
  if(message?.method||id===null)return;
  const request=this.requests.get(id);
  if(!request)return;
  this.requests.delete(id);
  if(!message.result||message.error)return;
  if(request.method==='initialize'){this.ready=true;return;}
  if(request.method==='thread/unsubscribe'){
   if(['unsubscribed','notLoaded'].includes(message.result.status))this.remove(request.threadId);
   return;
  }
  const value=message.result.thread;
  if(request.method==='thread/read'){
   if(value?.id===request.threadId)this.rememberDirectory(value.id,value.cwd);
   return;
  }
  if(request.method==='thread/list'){
   if(Array.isArray(message.result.data))for(const item of message.result.data)this.rememberDirectory(item?.id,item?.cwd);
   return;
  }
  if(value)this.store(value.id,value.status,value.cwd);
 }
 snapshot(){
  const counts=new Map();
  for(const {threadId}of this.questions.values())counts.set(threadId,(counts.get(threadId)||0)+1);
  return [...this.sessions.values()].map(row=>({...row,questions:Math.min(512,(counts.get(row.threadId)||0)+(this.asyncQuestions.get(row.threadId)?.pending.size||0))}));
 }
}

function validRelaySnapshot(value){
 return typeof value?.source==='string'&&/^[a-f0-9-]{36}$/.test(value.source)&&
  Array.isArray(value.sessions)&&value.sessions.length<=maxSessions&&
  value.sessions.every(row=>validId(row?.threadId)&&typeof row.cwd==='string'&&row.cwd.length<=4096&&statuses.has(row.type)&&
   Array.isArray(row.flags)&&row.flags.length<=20&&row.flags.every(flag=>typeof flag==='string'&&flag.length<=50)&&
   Number.isInteger(row.questions)&&row.questions>=0&&row.questions<=512)&&
  new Set(value.sessions.map(row=>row.threadId)).size===value.sessions.length;
}

module.exports={AppServerStatus,observeLines,validRelaySnapshot};

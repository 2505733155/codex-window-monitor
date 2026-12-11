'use strict';
const os=require('node:os');
const path=require('node:path');
const {windowIdentity}=require('./windows.cjs');

const databasePath=path.join(os.homedir(),'.workbuddy','workbuddy.db');
const refreshMs=5000;
const running=new Set(['working','planning','running','connecting']);
// WorkBuddy stores active for an open session, including before its first turn.
const nonExecuting=new Set(['active','idle','completed','failed','error','terminated','cancelled','canceled','archived']);

function readWorkBuddyStatus(file,processStarted){
 const startedAt=Number((BigInt(processStarted)-621355968000000000n)/10000n);
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  db.exec('PRAGMA busy_timeout=100');
  // Exclude earlier app runs and read only status values, never session content.
  const rows=db.prepare('SELECT DISTINCT lower(status) AS status FROM sessions WHERE deleted_at IS NULL AND updated_at >= ?').all(startedAt);
  const statuses=rows.map(row=>row.status);
  if(statuses.some(status=>running.has(status)))return {status:'busy',reason:'WorkBuddy 有任务正在执行'};
  if(statuses.includes('pending'))return {status:'attention',reason:'WorkBuddy 有任务等待处理'};
  if(statuses.some(status=>!nonExecuting.has(status)))return {status:'unknown',reason:'WorkBuddy 返回了未识别的任务状态'};
  return {status:'idle',reason:'WorkBuddy 没有报告活动任务'};
 }finally{db.close();}
}

class WorkBuddyCollector{
 constructor(navigator,onWindows){
  this.navigator=navigator;
  this.onWindows=onWindows;
  this.stopped=true;
 }
 start(){
  if(process.platform!=='win32'||!this.stopped)return;
  this.stopped=false;
  void this.poll();
 }
 stop(){
  this.stopped=true;
  clearTimeout(this.timer);
 }
 async poll(){
  let windows;
  try{({windows}=await this.navigator.native({action:'list',application:'workbuddy'}));}catch{}
  if(this.stopped)return;
  if(!Array.isArray(windows)){
   this.onWindows(null);
  }else{
   let task={status:'unknown',reason:'有多个 WorkBuddy 窗口，无法确认任务属于哪个窗口'};
   if(windows.length===1){
    try{task=readWorkBuddyStatus(databasePath,windows[0].ProcessStarted);}
    catch{task={status:'unknown',reason:'暂时无法读取 WorkBuddy 的本机会话状态'};}
   }
   this.onWindows(windows.map(window=>({
    id:'workbuddy:'+windowIdentity(window),
    name:window.Title==='WorkBuddy'?'WorkBuddy':'WorkBuddy · '+window.Title,
    ...task
   })));
  }
  this.timer=setTimeout(()=>void this.poll(),refreshMs);
  this.timer.unref();
 }
}

module.exports={WorkBuddyCollector,readWorkBuddyStatus};

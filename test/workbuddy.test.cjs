'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {MonitorState}=require('../src/state.cjs');
const {readWorkBuddyStatus}=require('../src/workbuddy.cjs');

test('WorkBuddy status excludes old and deleted sessions and recognizes task transitions',t=>{
 let DatabaseSync;
 try{({DatabaseSync}=require('node:sqlite'));}catch{return t.skip('Node.js SQLite is unavailable');}
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-workbuddy-test-'));
 const file=path.join(dir,'fixture.db'),db=new DatabaseSync(file);
 t.after(()=>{db.close();fs.unlinkSync(file);fs.rmdirSync(dir);});
 db.exec('CREATE TABLE sessions (status TEXT, updated_at INTEGER, deleted_at INTEGER)');
 const insert=db.prepare('INSERT INTO sessions VALUES (?,?,?)');
 const appStarted='621355968010000000';
 const status=()=>readWorkBuddyStatus(file,appStarted).status;
 insert.run('working',999,null);
 insert.run('working',1001,1002);
 insert.run('active',1002,null);
 assert.equal(status(),'idle');
 insert.run('pending',1003,null);
 assert.equal(status(),'attention');
 insert.run('working',1004,null);
 assert.equal(status(),'busy');
 db.exec("UPDATE sessions SET status = 'completed' WHERE updated_at >= 1000");
 assert.equal(status(),'idle');
 insert.run('new-status',1005,null);
 assert.equal(status(),'unknown');
});

test('WorkBuddy window loss clears its blocking mark and leaves Codex state independent',()=>{
 let now=100;
 const state=new MonitorState({clock:()=>now});
 const win={id:'workbuddy:fixture',name:'WorkBuddy',status:'busy',reason:'working'};
 state.setWorkBuddyWindows([win]);
 state.setBlocked(win.id,true,'等待资料');
 state.disconnected();
 const snapshot=state.windowSnapshot();
 assert.equal(snapshot.sessionCount,0);
 assert.equal(snapshot.rows[0].status,'busy');
 assert.equal(snapshot.rows[0].blocked,true);
 now=200;
 state.setWorkBuddyWindows([{...win,status:'idle'}]);
 assert.equal(state.windowSnapshot().rows[0].since,200);
 state.setWorkBuddyWindows(null);
 assert.equal(state.windowSnapshot().rows[0].status,'unknown');
 assert.equal(state.windowSnapshot().rows[0].blocked,true);
 state.setWorkBuddyWindows([]);
 assert.deepEqual(state.windowSnapshot().rows,[]);
 state.setWorkBuddyWindows([win]);
 assert.equal(state.windowSnapshot().rows[0].blocked,false);
});

const {WindowNavigator,windowIdentity}=require('../src/windows.cjs');

test('WorkBuddy navigation targets only the same native window identity',{skip:process.platform!=='win32'},async()=>{
 const workBuddy={Handle:123,ProcessId:456,ProcessStarted:'621355968010000000',Title:'WorkBuddy',DesktopLabel:'桌面 1'};
 const rowId='workbuddy:'+windowIdentity(workBuddy);
 const navigator=new WindowNavigator(()=>({rows:[{id:rowId,application:'workbuddy'}]}));
 let windows=[{...workBuddy,ProcessStarted:'621355968020000000'}];
 const seen=[];
 navigator.native=async request=>{
  seen.push(request);
  return request.action==='list'?{windows}:{result:{Activated:true,Window:workBuddy}};
 };
 await assert.rejects(navigator.activate({rowId}),error=>error.status===404);
 assert.deepEqual(seen,[{action:'list',application:'workbuddy'}]);
 windows.push(workBuddy);
 assert.deepEqual(await navigator.activate({rowId}),{status:'activated',title:'WorkBuddy',desktop:'桌面 1'});
 assert.deepEqual(seen.at(-1),{action:'activate',handle:123,processId:456,processStarted:workBuddy.ProcessStarted,title:'WorkBuddy'});
});

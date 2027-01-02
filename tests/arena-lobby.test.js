import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {newGame, addPlayer, act, view, log, cardImage, rematchGame} from '../public/game.js';
import {gtPracticeDeck, practiceDeck, playtestDeck} from '../public/practice-deck.js';
import {catalog} from '../public/cards/catalog.js';
import {observeMatch,recordBattle,tableVotes,tableContexts} from '../public/arena-learning.js';
import {observeTableChoice} from '../public/arena-table-learning.js';
import {observeHandChoice} from '../public/arena-hand-learning.js';
import {decisionMemory,sharePractice,startPracticeLearning} from '../public/arena-practice-learning.js';
import {computerActions} from '../public/arena-computer.js';
import {arenaLearningSchema, startPractice, finishPractice, recordMultiplayer, readMemory} from '../src/community/arena-learning.js';
import {database} from '../src/community/database.js';
import {arenaLobbySchema, setArenaTable, listArenaTables, setArenaInvite, resolveArenaInvite, clearArenaInvite, inviteCode, inviteLifetime} from '../src/community/arena-lobby.js';
import {API_SECURITY_HEADERS} from '../src/community/security.js';

function lobby(sql = new DatabaseSync(':memory:')) {
  const db = database({
    sql:{exec(query,...args) { return {toArray:() => sql.prepare(query).all(...args)}; }},
    transactionSync(fn) {
      sql.exec('BEGIN');
      try {
        const value = fn();
        sql.exec('COMMIT');
        return value;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  });
  arenaLobbySchema(db);
  arenaLearningSchema(db);
  return db;
}

test('public listings retain wait times on heartbeat and expire after two minutes without exposing private data', () => {
  const db=lobby(), a='a'.repeat(32), b='b'.repeat(32), host={host:'Alice',format:'expanded'};
  arenaLobbySchema(db);
  setArenaTable(db,a,{...host,token:'secret',deck:'private'},0);
  setArenaTable(db,b,{host:'Bob',format:'gt'},1000);
  setArenaTable(db,a,host,90000);
  assert.deepEqual(listArenaTables(db,120000).map(row=>({...row})),[
    {id:b,host:'Bob',format:'gt',avatarUrl:'',openedAt:1000},{id:a,...host,avatarUrl:'',openedAt:0}
  ]);
  assert.equal(listArenaTables(db,121000).length,1);
  assert.equal(listArenaTables(db,210000).length,0);
  assert.throws(()=>setArenaTable(db,'invalid',host));
  assert.throws(()=>setArenaTable(db,a,{host:'Missing format'}));
  setArenaTable(db,b,host,210000);
  setArenaTable(db,b,null,210000);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM arena_lobby').first().n,0);
});

// As in arena-resume, supply the Cloudflare runtime but exercise the actual
// Worker routes, authenticated WebSocket handler and game reducer together.
class Socket {
  readyState=1;
  messages=[];
  serializeAttachment(info) {this.info=structuredClone(info);}
  deserializeAttachment() {return structuredClone(this.info);}
  send(message) {this.messages.push(JSON.parse(message));}
  close() {this.readyState=3;}
}
const source = readFileSync(new URL('../src/worker.js',import.meta.url),'utf8')
  .replace(/^export \{ Community \}[^\n]*\n/m,'').replace(/^import [^\n]*\n/gm,'')
  .replace('export default {','const worker = {').replace('export class GameRoom','class GameRoom');
const context=vm.createContext({
  crypto,TextEncoder,TextDecoder,Request,URL,structuredClone,newGame,addPlayer,act,view,rematchGame,API_SECURITY_HEADERS,inviteCode,inviteLifetime,recordBattle,observeHandChoice,observeTableChoice,tableVotes,
  Response:class extends Response {
    constructor(body,init) {if(init?.status===101)return init;super(body,init);}
  },
  DurableObject:class {constructor(ctx){this.ctx=ctx;}},
  WebSocketPair:class {constructor(){return [new Socket(),new Socket()];}},
  WebSocketRequestResponsePair:class {}
});
vm.runInContext(source+'\nglobalThis.handlers={worker,GameRoom};',context);
const {worker,GameRoom}=context.handlers;
const origin='https://arena.test';
const load=JSON.stringify({type:'load',deck:practiceDeck()});
const empty = {physical:0, energy:0, physicalFaced:0, physicalBlocked:0, energyFaced:0, energyBlocked:0};
const physical = {...empty, physical:1};
const mixed = {physical:3, energy:1, physicalFaced:2, physicalBlocked:2, energyFaced:1, energyBlocked:0};
const neutral = {physicalBias:0, physicalStops:0, energyStops:0};

async function fixture(options={},storage=new Map()) {
  const db=lobby(), sockets=[], updates=[];
  const community={
    fetch:async()=>Response.json({user:null}),
    startArenaPractice:format=>startPractice(db,format,0),
    finishArenaPractice:(ticket,counts)=>finishPractice(db,ticket,counts,15_000),
    recordArenaMatch:(counts,format)=>recordMultiplayer(db,counts,format),
    setArenaInvite:(id,code)=>setArenaInvite(db,id,code),
    resolveArenaInvite:code=>resolveArenaInvite(db,code),
    clearArenaInvite:id=>clearArenaInvite(db,id),
    setArenaTable(id,table) {updates.push(table);setArenaTable(db,id,table);},
    listArenaTables:()=>listArenaTables(db)
  };
  let ready,room;
  const ctx={
    storage:{get:async key=>structuredClone(storage.get(key)),put:async(key,value)=>storage.set(key,structuredClone(value)),
      setAlarm:async()=>{},deleteAll:async()=>storage.clear()},
    blockConcurrencyWhile(fn){ready=fn();}, setWebSocketAutoResponse(){},
    getWebSockets:()=>sockets.filter(ws=>ws.readyState===1),
    acceptWebSocket:ws=>sockets.push(ws)
  };
  const env={
    COMMUNITY:{getByName(name){assert.equal(name,'dragonball-community-v1');return community;}},
    ROOMS:{getByName:()=>room}
  };
  room=new GameRoom(ctx,env);
  await ready;
  const post=(path,body,headers={})=>worker.fetch(new Request(origin+path,{
    method:'POST',headers:{Origin:origin,...headers},body:JSON.stringify(body)
  }),env);
  const created=await post('/api/rooms',{name:'Host',...options});
  assert.equal(created.status,200);
  const cookie=created.headers.get('Set-Cookie').split(';')[0];
  const {id,format}=await created.json();
  return {get room(){return room;},id,format,updates,community,env,post,cookie,
    async wake(){room=new GameRoom(ctx,env); await ready;},
    edit:(code,session=cookie)=>post('/api/room/'+id+'/invite',{code},{Cookie:session}),
    lookup:code=>post('/api/rooms/join',{code,name:'Guest'}),
    async connect(session=cookie) {
      const res=await worker.fetch(new Request(origin+'/api/room/'+id+'/socket',{
        headers:{Origin:origin,Upgrade:'WebSocket',Cookie:session}
      }),env);
      assert.equal(res.status,101);
      return sockets.at(-1);
    },
    join:()=>post('/api/room/'+id+'/join',{name:'Guest',visibility:'public'}),
    list:(headers={})=>worker.fetch(new Request(origin+'/api/rooms',{headers}),env)
  };
}

async function rematchTable() {
  const storage = new Map(), reports = [];
  const f = await fixture({format:'z',visibility:'public'},storage);
  f.community.recordArenaMatch = (counts,format) => reports.push(structuredClone({counts,format}));
  const send = async (ws,action) => {
    await f.room.webSocketMessage(ws,JSON.stringify(action));
    return ws.messages.at(-1);
  };
  const host = await f.connect();
  await send(host,{type:'load', deck:{...playtestDeck(),playmat:'gt-rivals',coin:'shenron',cardBack:'turtle',avatarId:'goku-ssj3-z',
    senseiDeck:[{id:'frieza-013-empowerment'}]}});
  const guestCookie = (await f.join()).headers.get('Set-Cookie').split(';')[0];
  const guest = await f.connect(guestCookie);
  await send(guest,{type:'load',deck:playtestDeck(true)});
  await send(host,{type:'start'});
  await send(host,{type:'senseiSwap',uids:[f.room.game.players[0].zones.senseiDeck[0].uid]});
  await send(host,{type:'ready'});
  await send(guest,{type:'ready'});
  assert.equal(f.room.game.status,'playing');
  const vote = (ready=true) => ({type:'rematch',matchId:f.room.game.matchId,version:f.room.game.version,ready});
  return {f,host,guest,guestCookie,send,vote,reports,storage};
}

test('practice series count each finish once across rematches and saved games, then reset at a new table',()=>{
  function practiceTable() {
    const game = newGame('z');
    game.computerSeat = 1;
    for (const seat of [0,1]) {
      addPlayer(game,String(seat),seat ? 'Computer' : 'Player');
      act(game,seat,{type:'load',deck:playtestDeck(!!seat)});
    }
    act(game,0,{type:'start'});
    return game;
  }
  let game = practiceTable();
  assert.deepEqual(view(game,0).seriesWins,[0,0]);
  for (const [loser,score] of [[1,[1,0]],[0,[1,1]],[1,[2,1]]]) {
    for (const seat of [0,1]) act(game,seat,{type:'ready'});
    act(game,loser,{type:'concede'});
    game = JSON.parse(JSON.stringify(game));
    for (const seat of [0,1]) assert.deepEqual(view(game,seat).seriesWins,score);
    game = rematchGame(game);
    assert.deepEqual(view(game,0).seriesWins,score);
  }
  assert.deepEqual(view(practiceTable(),0).seriesWins,[0,0]);
});

test('two distinct seats start one fresh setup in the authenticated room with the original decks',async()=>{
  const {f,host,guest,send,vote,guestCookie,storage} = await rematchTable();
  assert.equal((await send(host,vote())).action,'rematch');
  await send(guest,{type:'concede'});
  const before = structuredClone(f.room.game), request = vote();
  const first = await send(host,request);
  assert.deepEqual(first.game.rematch,{connected:[true,true],ready:[true,false]});
  assert.deepEqual(first.game.seriesWins,[1,0]);
  assert.deepEqual((await send(host,request)).game.rematch,first.game.rematch);
  assert.deepEqual((await send(host,vote(false))).game.rematch.ready,[false,false]);
  for (const change of [{ready:1},{seat:1},{matchId:'stale'},{version:0},{seriesWins:[99,0]},{deck:playtestDeck()}]) {
    const bad = await send(guest,{...request,...change});
    assert.equal(bad.type,'error'); assert.equal(bad.action,'rematch');
  }
  await send(guest,request);
  assert.deepEqual(f.room.game,before);
  await f.wake(); // Open socket attachments survive hibernation.
  assert.deepEqual(Array.from(f.room.snapshot(0).rematch.ready),[false,true]);
  await Promise.all([send(host,request),send(guest,request)]);
  const game = f.room.game;
  assert.equal(game.status,'setup'); assert.notEqual(game.matchId,before.matchId);
  assert.equal(game.matchId,storage.get('game').matchId);
  assert.equal(game.publicRoomId,f.id); assert.equal(game.invite,undefined);
  assert.equal(game.turnNumber,1); assert.equal(game.winner,undefined); assert.equal(game.undo,undefined);
  assert.deepEqual(game.decklists,before.decklists);
  assert.equal(game.players[0].zones.senseiDeck[0].id,'frieza-013-empowerment');
  for (const [i,ws] of [host,guest].entries()) {
    const p = game.players[i], old = before.players[i];
    for (const key of ['token','name','playmat','coin','cardBack','avatarId','avatarUrl','alignment','advancement']) assert.equal(p[key],old[key]);
    assert.notEqual(p.personalities[0].uid,old.personalities[0].uid);
    const next = ws.messages.findLast(m=>m.type==='state').game;
    assert.equal(next.matchId,game.matchId); assert.equal(next.rematch,undefined);
    assert.deepEqual(next.seriesWins,[1,0]);
    assert.equal(next.players[1-i].decklist,undefined);
    assert.doesNotMatch(JSON.stringify(next),/"token"|"learningCounts"|"learningSent"/);
    const response = await f.post('/api/room/'+f.id+'/resume',{},{Cookie:i?guestCookie:f.cookie});
    assert.deepEqual(await response.json(),{id:f.id,seat:i});
  }
  assert.equal((await send(host,request)).type,'error');
  assert.equal((await send(guest,request)).type,'error');
  assert.equal(f.room.game.matchId,game.matchId);
});

test('disconnects and replacement tabs withdraw the departing seat’s consent',async()=>{
  const {f,host,guest,guestCookie,send,vote} = await rematchTable();
  await send(guest,{type:'concede'});
  await send(host,vote());
  const replacement = await f.connect();
  assert.deepEqual(replacement.messages.at(-1).game.seriesWins,[1,0]);
  assert.deepEqual(guest.messages.at(-1).game.rematch.ready,[false,false]);
  await send(host,vote()); // a delayed command on the replaced socket
  await send(guest,vote());
  const stale = new Socket();
  stale.serializeAttachment(host.deserializeAttachment());
  assert.equal((await send(stale,vote())).action,'rematch');
  assert.deepEqual(replacement.messages.at(-1).game.rematch.ready,[false,true]);
  await f.room.webSocketClose(guest,1000);
  assert.deepEqual(replacement.messages.at(-1).game.rematch,{connected:[true,false],ready:[false,false]});
  assert.equal((await send(replacement,vote())).action,'rematch');
  const returned = await f.connect(guestCookie);
  assert.deepEqual(replacement.messages.at(-1).game.rematch,{connected:[true,true],ready:[false,false]});
  await send(returned,vote());
  await f.room.webSocketError(returned);
  assert.deepEqual(replacement.messages.at(-1).game.rematch,{connected:[true,false],ready:[false,false]});
  assert.equal(f.room.game.status,'finished');
});

test('a rematch finalizes a reversible win once and never carries a vote across Undo',async()=>{
  const {f,host,guest,send,vote,reports,storage} = await rematchTable();
  f.room.game.learningCounts={...physical};
  f.room.game.players[0].zones.deck.length=1;
  const lastMove = {type:'move',from:'deck',to:'removed'};
  await send(host,lastMove);
  const old = vote();
  await send(guest,old);
  assert.equal(reports.length,0);
  assert.deepEqual(f.room.snapshot(1).seriesWins,[0,1]);
  await send(host,{type:'undo'}); assert.equal(f.room.game.status,'playing');
  assert.deepEqual(f.room.snapshot(0).seriesWins,[0,0]);
  await send(host,lastMove);
  assert.deepEqual(host.messages.at(-1).game.rematch.ready,[false,false]);
  assert.equal((await send(guest,old)).action,'rematch');
  await send(host,vote());
  await send(guest,vote());
  assert.equal(f.room.game.status,'setup');
  assert.equal(storage.get('learningSent'),old.matchId);
  assert.deepEqual(f.room.snapshot(0).seriesWins,[0,1]);
  assert.equal(reports.length,1);
  for (const ws of [host,guest]) await send(ws,{type:'ready'});
  f.room.game.learningCounts={...mixed};
  await send(host,{type:'concede'});
  assert.equal(reports.length,2); assert.equal(storage.get('learningSent'),f.room.game.matchId);
  await f.wake();
  for (const seat of [0,1]) assert.deepEqual(f.room.snapshot(seat).seriesWins,[0,2]);
  await send(guest,vote()); await send(host,vote());
  assert.deepEqual(f.room.snapshot(1).seriesWins,[0,2]);
  await f.room.alarm();
  assert.equal(reports.length,2);
});

test('legacy sent markers protect only one game and incomplete or invalid decks keep the finished room',async()=>{
  const {f,host,guest,send,vote,reports,storage} = await rematchTable();
  await send(host,{type:'concede'});
  storage.get('game').learningCounts={...physical};
  storage.set('learningSent',true);
  await f.wake();
  assert.equal(storage.get('learningSent'),f.room.game.matchId);
  const game = f.room.game, original = game.decklists[1];
  delete game.decklists[1];
  assert.equal(f.room.snapshot(0).rematch,undefined);
  assert.equal((await send(host,vote())).type,'error');
  game.decklists[1]={...original,cards:[]};
  await send(host,vote());
  assert.equal((await send(guest,vote())).action,'rematch');
  assert.equal(f.room.game,game); assert.equal(game.status,'finished');
  game.decklists[1]=original;
  await send(guest,vote());
  assert.equal(reports.length,0);
  for (const ws of [host,guest]) await send(ws,{type:'ready'});
  f.room.game.learningCounts={...mixed};
  await send(guest,{type:'concede'});
  assert.equal(reports.length,1);
  host.serializeAttachment({...host.deserializeAttachment(),count:35,window:Date.now()});
  assert.equal((await send(host,vote())).action,'rematch');
});

test('practice learning accepts only small same-origin requests and exposes no multiplayer write route',async()=>{
  const {post,env,community}=await fixture();
  const start='/api/arena-learning/start', finish='/api/arena-learning/finish';
  const headers={'Content-Type':'application/json'};
  const format={format:'gt'};
  assert.equal((await post(start,format,{...headers,Origin:'https://other.test'})).status,403);
  assert.equal((await post(start,format)).status,415);
  assert.equal((await post(start,{format:'gt',player:'test'},headers)).status,400);
  assert.equal((await post(start,{format:'other'},headers)).status,400);
  const response=await post(start,format,headers);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal(response.headers.get('Set-Cookie'),null);
  const {ticket,memory}=await response.json();
  assert.deepEqual(memory,neutral);
  const sample={ticket,counts:mixed};
  assert.equal((await post(finish,{ticket,counts:{...mixed,deck:'private'}},headers)).status,400);
  assert.equal((await post(finish,{ticket,counts:'x'.repeat(512)},headers)).status,413);
  assert.equal((await post(finish,{...sample,source:'multiplayer'},headers)).status,400);
  assert.equal((await post('/api/arena-learning/multiplayer',sample,headers)).status,404);
  assert.equal((await post(finish,sample,headers)).status,200);
  assert.equal((await post(finish,sample,headers)).status,400); // Replay
  community.startArenaPractice=()=>{throw Error('unavailable');};
  assert.equal((await post(start,format,headers)).status,503);
  env.ROOM_LIMITER={limit:async()=>({success:false})};
  for (const path of [start,finish]) assert.equal((await post(path,format,headers)).status,429);
});

test('multiplayer learning follows the accepted outcome, Undo and both seats, once per finished room',async()=>{
  const {room,community,connect,join}=await fixture({format:'z'});
  const reports=[];
  community.recordArenaMatch=(counts,format)=>reports.push(structuredClone({counts,format}));
  const host=await connect();
  const guest=await connect((await join()).headers.get('Set-Cookie').split(';')[0]);
  const send=async (ws,action)=>{
    await room.webSocketMessage(ws,JSON.stringify(action));
    assert.equal(ws.messages.at(-1).type,'state',ws.messages.at(-1).error);
  };
  for(const ws of [host,guest]) await send(ws,{type:'load',deck:practiceDeck()});
  await send(host,{type:'start'});
  for(const ws of [host,guest]) await send(ws,{type:'ready'});
  const card=id=>({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
  const punch=card('saiyan-006-red-lunge-punch'), block=card('frieza-p9-red-blocking-hand');
  const energy=card('frieza-005-red-energy-disk');
  Object.assign(room.game,{turn:0,combatActor:0,phase:'Combat'});
  room.game.players[0].zones.hand=[punch];
  room.game.players[0].zones.deck=[card(punch.id)];
  room.game.players[1].zones.hand=[block,energy];
  room.game.players[1].stages=10;
  const attack=uid=>({type:'attack',from:'hand',uid});
  const take=()=>({type:'respond',choice:'take',attackVersion:room.game.pendingAttack.version});
  await send(host,attack(punch.uid));
  await room.webSocketMessage(guest,JSON.stringify({...take(),attackVersion:-1}));
  assert.equal(guest.messages.at(-1).type,'error');
  assert.equal(room.game.learningCounts,undefined);
  await send(guest,{...take(),choice:'card',from:'hand',uid:block.uid});
  assert.equal(room.game.learningCounts.physicalBlocked,1);
  assert.equal(room.game.learningCounts.choices.physicalBlocked,1);
  assert.equal(room.game.learningCounts.battle,'1');
  await send(guest,{type:'undo'});
  assert.equal(room.game.learningCounts,undefined);
  await send(guest,take());
  await send(guest,attack(energy.uid));
  await send(host,{...take(),learningCounts:{energy:128}});
  assert.equal(room.game.status,'finished');
  assert.equal(room.game.learningCounts.energy,1);
  assert.deepEqual(reports,[]);
  await send(host,{type:'undo'});
  assert.equal(room.game.learningCounts.energy,0);
  await send(host,take());
  for(const ws of [host,guest]) assert.doesNotMatch(JSON.stringify(ws.messages),/learningCounts|learningSent/);
  await room.webSocketClose(guest,1000);
  assert.deepEqual(reports,[]);
  await room.webSocketClose(host,1000);
  await room.alarm();
  assert.deepEqual(reports,[{format:'z',counts:{
    physical:1,energy:1,physicalFaced:1,physicalBlocked:0,energyFaced:1,energyBlocked:0,
    choices:{...empty,physicalFaced:1},battle:'06'
  }}]);
});

test('only the waiting host sees and changes the code, and a filled table releases it',async()=>{
  const f=await fixture();
  const ws=await f.connect();
  const original=ws.messages.at(-1).game.inviteCode;
  assert.match(original,/^[A-Z0-9]{6}$/);
  assert.equal(f.community.resolveArenaInvite(original),f.id);
  const code=original==='GOKU42'?'GOKU43':'GOKU42';
  assert.equal((await f.edit(code,'')).status,403);
  assert.equal((await f.edit('ABC12!')).status,400);
  assert.equal((await f.edit(null)).status,400);
  assert.equal((await f.edit(123456)).status,400);
  const other='a'.repeat(32);
  f.community.setArenaInvite(other,code);
  assert.equal((await f.edit(code)).status,409);
  assert.equal(f.community.resolveArenaInvite(original),f.id);
  f.community.clearArenaInvite(other);
  const edit=await f.edit(code.toLowerCase());
  assert.deepEqual(await edit.json(),{code});
  assert.equal(ws.messages.at(-1).game.inviteCode,code);
  assert.equal((await f.lookup(original)).status,404);
  const lookup=await f.lookup(code.toLowerCase());
  assert.equal(lookup.status,307);
  assert.equal(lookup.headers.get('Cache-Control'),'no-store');
  const url=new URL(lookup.headers.get('Location'));
  assert.equal(url.href,origin+'/api/room/'+f.id+'/join');
  assert.equal(f.room.game.players.length,1);
  const host=await f.post(url.pathname,{code},{Cookie:f.cookie});
  assert.equal((await host.json()).seat,0);
  assert.equal(f.room.game.players.length,1);
  const joined=await f.post(url.pathname,{code:code.toLowerCase(),name:'Guest'});
  assert.equal((await joined.json()).seat,1);
  const guestCookie=joined.headers.get('Set-Cookie').split(';')[0];
  const guest=await f.connect(guestCookie);
  assert.equal('inviteCode' in guest.messages[0].game,false);
  assert.equal('inviteCode' in ws.messages.at(-1).game,false);
  assert.equal((await f.lookup(code)).status,404);
  assert.equal((await f.edit('ABCDE1',guestCookie)).status,403);
  assert.equal((await f.edit('ABCDE1')).status,409);
});

test('code rotation invalidates an in-flight join, including during guest profile lookup',async()=>{
  const f=await fixture();
  await f.edit('001234');
  const lookup=await f.lookup('001234');
  f.community.fetch=async()=>{
    assert.equal((await f.edit('ABCDEF')).status,200);
    return Response.json({user:null});
  };
  const path=new URL(lookup.headers.get('Location')).pathname;
  assert.equal((await f.post(path,{code:'001234'})).status,404);
  assert.equal(f.room.game.players.length,1);
  await f.room.alarm();
  assert.equal((await f.lookup('ABCDEF')).status,404);
});

test('short codes follow the same origin, rate, size and public availability rules as joins',async()=>{
  const f=await fixture({visibility:'public'});
  await f.edit('123456');
  assert.equal((await f.lookup('A'.repeat(2049))).status,413);
  assert.equal((await f.lookup('12345!')).status,400);
  assert.equal((await f.post('/api/rooms/join',{code:'123456'},{Origin:'https://other.test'})).status,403);
  const result=await f.lookup('123456');
  const path=new URL(result.headers.get('Location')).pathname;
  assert.equal((await f.post(path,{code:'123456'})).status,409);
  f.env.ROOM_LIMITER={limit:async()=>({success:false})};
  assert.equal((await f.lookup('123456')).status,429);
  assert.equal((await f.edit('000000')).status,429);
  assert.equal(f.room.game.players.length,1);
});

test('a waiting invite survives a disconnect but Back to Lobby releases it for reuse',async()=>{
  const f=await fixture();
  const ws=await f.connect();
  await f.edit('ABC001');
  await f.room.webSocketClose(ws,1000);
  assert.equal((await f.lookup('ABC001')).status,307);
  const resumed=await f.connect();
  assert.equal(resumed.messages.at(-1).game.inviteCode,'ABC001');
  await f.room.webSocketClose(resumed,4002);
  assert.equal((await f.lookup('ABC001')).status,404);
  assert.equal(f.community.setArenaInvite('b'.repeat(32),'ABC001'),'ABC001');
  const restored=await f.connect();
  const replacement=restored.messages.at(-1).game.inviteCode;
  assert.match(replacement,/^[A-Z0-9]{6}$/);
  assert.notEqual(replacement,'ABC001');
  assert.equal(f.community.resolveArenaInvite(replacement),f.id);
});

test('private is the default and the invite works even without the host online',async()=>{
  const f=await fixture();
  assert.equal(f.format,'expanded');
  const ws=await f.connect();
  await f.room.webSocketMessage(ws,load);
  await f.room.webSocketMessage(ws,'listing');
  await f.room.webSocketClose(ws,1000);
  assert.equal((await f.join()).status,200);
  assert.deepEqual(await (await f.list()).json(),{tables:[]});
  assert.equal(f.updates.length,0);
});

test('public rooms require a connected host and a loaded deck, throttle refreshes, and delist on join',async()=>{
  const f=await fixture({visibility:'public',format:'z'});
  assert.equal((await f.join()).status,409);
  const ws=await f.connect();
  assert.equal((await f.join()).status,409);
  assert.deepEqual(await (await f.list()).json(),{tables:[]});
  await f.room.webSocketMessage(ws,load);
  const response=await f.list();
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  const {tables}=await response.json();
  assert.ok(Number.isSafeInteger(tables[0].openedAt));
  assert.deepEqual(tables,[{id:f.id,host:'Host',format:'z',avatarUrl:f.room.game.players[0].avatarUrl,openedAt:tables[0].openedAt}]);
  const version=f.room.game.version;
  for(let i=0;i<4;i++)await f.room.webSocketMessage(ws,'listing');
  assert.equal(f.updates.length,2);
  assert.equal(f.room.game.version,version);
  assert.equal((await f.join()).status,200);
  assert.deepEqual(await (await f.list()).json(),{tables:[]});
  assert.equal((await f.join()).status,409);
  assert.equal(f.room.game.players.length,2);
});

test('lobby seats receive only their own submitted decklist through setup, swaps and reconnect',async()=>{
  const f=await fixture({visibility:'public'});
  const host=await f.connect();
  const custom={id:'saiyan-057-red-round-kick',name:'Personal card',image:'https://example.org/art.webp'};
  const base=practiceDeck();
  const deck={...base, cards:[custom, ...base.cards, {...custom,qty:2}],
    senseiDeck:[{id:'saiyan-056-red-side-kick'}, {id:'saiyan-054-red-knee-strike',qty:2}]};
  await f.room.webSocketMessage(host,JSON.stringify({type:'load',deck}));
  const submitted=host.messages.at(-1).game.players[0].decklist;
  const single=({id})=>({id,qty:1});
  assert.deepEqual(submitted,{
    personalities:deck.personalities.map(single), mastery:single(deck.mastery), sensei:single(deck.sensei),
    backer:null, tokui:'',
    cards:[...base.cards.map(({id,qty=1})=>({id,qty})), {...custom,qty:3}].sort((a,b)=>a.id.localeCompare(b.id)),
    senseiDeck:[{id:'saiyan-054-red-knee-strike',qty:2},{id:'saiyan-056-red-side-kick',qty:1}]
  });
  const joined=await f.join();
  const guest=await f.connect(joined.headers.get('Set-Cookie').split(';')[0]);
  await f.room.webSocketMessage(guest,load);
  assert.equal(host.messages.at(-1).game.players[1].decklist,undefined);
  assert.equal(guest.messages.at(-1).game.players[0].decklist,undefined);
  assert.doesNotMatch(JSON.stringify(guest.messages),/saiyan-057-red-round-kick|Personal card|art\.webp|saiyan-056-red-side-kick|saiyan-054-red-knee-strike/);
  await f.room.webSocketMessage(host,JSON.stringify({type:'start'}));
  const uid=f.room.game.players[0].zones.senseiDeck[0].uid;
  await f.room.webSocketMessage(host,JSON.stringify({type:'senseiSwap',uids:[uid]}));
  assert.equal(f.room.game.players[0].senseiSwapped,true);
  await f.room.webSocketMessage(guest,JSON.stringify({type:'chat',text:'Hi',chatSeat:0}));
  const resumed=await f.connect();
  const state=resumed.messages.at(-1).game;
  assert.deepEqual(state.players[0].decklist,submitted);
  assert.equal(state.players[1].decklist,undefined);
  assert.equal(state.chat[0].chatSeat,1);
  assert.deepEqual(state.chat[0],state.log.at(-1));
  assert.deepEqual(state.chat,guest.messages.at(-1).game.chat);
});

test('a compact GT decklist retains the original Hi-Tech Backer and style',()=>{
  const game=newGame('gt');
  addPlayer(game,'a','Alice');
  const deck={personalities:['baby-278-baby','baby-279-baby','baby-280-baby'].map(id=>({id})),
    backer:{id:'super-17-092-red-essence-eruption-drill'},tokui:'Red',cards:gtPracticeDeck().cards};
  act(game,0,{type:'load',deck});
  const list=view(game,0).players[0].decklist;
  assert.deepEqual(list.backer,{id:deck.backer.id,qty:1});
  assert.equal(list.tokui,'Red');
  assert.equal(cardImage({...list.personalities[0],backerId:list.backer.id,backerTokui:list.tokui}),
    game.players[0].personalities[0].image);
  assert.throws(()=>act(game,0,{type:'load',deck:practiceDeck()}),/not eligible/);
  assert.deepEqual(view(game,0).players[0].decklist,list);
});

test('chat is bounded, distinguishes identical names, and survives a busy battle log and Undo',()=>{
  const g=newGame();
  for (const seat of [0,1]) {
    addPlayer(g,'token-'+seat,'Player');
    act(g,seat,{type:'load',deck:practiceDeck(!!seat)});
  }
  const submitted=view(g,0).players[0].decklist;
  act(g,0,{type:'start'});
  for (let i=0;i<51;i++) act(g,i%2,{type:'chat',text:'Message '+i});
  assert.equal(view(g,0).chat.length,50);
  assert.equal(g.chat[0].text,'Player : Message 1');
  assert.equal(g.chat[0].chatSeat,1);
  assert.equal(g.chat[1].chatSeat,0);
  for (let i=0;i<80;i++) log(g,'Action '+i);
  assert.equal(g.log.some(entry=>entry.chatSeat!==undefined),false);
  act(g,0,{type:'counter',counter:'stages',delta:-1});
  assert.equal(g.undo.state.chat,undefined);
  assert.equal(g.undo.state.decklists,undefined);
  act(g,1,{type:'chat',text:'Still here'});
  const restored=JSON.parse(JSON.stringify(g));
  act(restored,0,{type:'undo'});
  assert.deepEqual(view(restored,1).chat,g.chat);
  assert.equal(view(restored,0).chat.at(-1).text,'Player : Still here');
  assert.deepEqual(view(restored,0).players[0].decklist,submitted);
});

test('older rooms retain chat from the shared log and do not reconstruct private piles',()=>{
  const g=newGame();
  addPlayer(g,'a','Alice');
  delete g.chat;
  log(g,'Alice : Hello');
  assert.deepEqual(view(g,0).chat,[g.log.at(-1)]);
  assert.equal(view(g,0).players[0].decklist,undefined);
  act(g,0,{type:'chat',text:'Again'});
  assert.deepEqual(view(g,0).chat.map(entry=>entry.text),['Alice : Hello','Alice : Again']);
});

test('replacement sockets stay listed, disconnects delist, reconnects restore, and room expiry clears listings',async()=>{
  const f=await fixture({visibility:'public'});
  const first=await f.connect();
  await f.room.webSocketMessage(first,load);
  const second=await f.connect();
  await f.room.webSocketClose(first,4001);
  assert.equal((await (await f.list()).json()).tables.length,1);
  await f.room.webSocketError(second);
  assert.equal((await (await f.list()).json()).tables.length,0);
  assert.equal((await f.join()).status,409);
  const third=await f.connect();
  assert.equal((await (await f.list()).json()).tables.length,1);
  await f.room.webSocketClose(third,1000);
  assert.equal((await (await f.list()).json()).tables.length,0);
  await f.connect();
  await f.room.alarm();
  assert.equal((await (await f.list()).json()).tables.length,0);
  assert.equal(f.room.game,null);
});

test('public join checks the host again after the guest profile lookup',async()=>{
  const f=await fixture({visibility:'public'});
  const ws=await f.connect();
  await f.room.webSocketMessage(ws,load);
  f.community.fetch=async()=>{
    await f.room.webSocketClose(ws,1000);
    return Response.json({user:null});
  };
  assert.equal((await f.join()).status,409);
  assert.equal(f.room.game.players.length,1);
});

test('lobby outages do not block seats or game actions, and list reads have a separate rate limit',async()=>{
  const f=await fixture({visibility:'public'});
  f.community.setArenaTable=f.community.listArenaTables=async()=>{throw new Error('Unavailable');};
  const ws=await f.connect();
  await f.room.webSocketMessage(ws,load);
  assert.equal(f.room.game.players[0].loaded,true);
  assert.equal((await f.join()).status,200);
  assert.ok(ws.messages.every(message=>message.type==='state'));
  assert.equal((await f.list()).status,503);
  assert.equal((await f.list({Origin:'https://other.test'})).status,403);
  f.env.ROOM_LIMITER={limit:async({key})=>({success:key!=='arena-lobby:local'})};
  assert.equal((await f.list()).status,429);
});

test('shared counters skip stale prompts, hidden restrictions and computer decisions',()=>{
  const attack={type:'physical',owner:1}, result={version:10,blocked:true,owner:0};
  assert.equal(observeMatch(undefined,attack,null,10),undefined);
  assert.equal(observeMatch(undefined,attack,result,11),undefined);
  assert.equal(observeMatch(undefined,attack,{...result,owner:1},10),undefined);
  for (const restriction of ['masked','focused','unstoppable']) {
    const restricted={...attack,[restriction]:true};
    assert.deepEqual(observeMatch(undefined,restricted,result,10),physical);
    assert.equal(observeMatch(undefined,restricted,result,10,true),undefined);
  }
  assert.deepEqual(observeMatch(undefined,attack,result,10,true),{...empty,physicalFaced:1,physicalBlocked:1});
  assert.deepEqual(observeMatch(undefined,{...attack,owner:0},{...result,owner:1},10,true),physical);
  const full={...empty,physical:128,physicalFaced:128,physicalBlocked:42};
  assert.deepEqual(observeMatch(full,attack,result,10),full);
});

test('anonymous tendencies survive reinitialization and publish by format in batches of five', () => {
  const sql = new DatabaseSync(':memory:');
  const db = lobby(sql);
  for (let i=0; i<4; i++) assert.equal(recordMultiplayer(db,mixed,'expanded'),true);
  assert.deepEqual(readMemory(db,'expanded'),neutral);
  recordMultiplayer(db,mixed,'expanded');
  const expected = {physicalBias:.28, physicalStops:.56, energyStops:-.22};
  assert.deepEqual(readMemory(db,'expanded'),expected);
  // One short game and one very long game have the same weight.
  for (let i=0; i<4; i++) recordMultiplayer(db,{...empty,energy:128},'expanded');
  const reopened = lobby(sql);
  assert.deepEqual(startPractice(reopened,'expanded').memory,expected);
  assert.deepEqual(readMemory(reopened,'z'),neutral);
  assert.deepEqual(readMemory(reopened,'gt'),neutral);
  recordMultiplayer(reopened,{...empty,energy:1},'expanded');
  // Only the attack tendency had five more samples.
  assert.deepEqual(readMemory(reopened,'expanded'),{...expected,physicalBias:-.18});
  assert.equal(reopened.prepare('SELECT count(*) AS n FROM arena_learning').first('n'),3);
});

test('tickets are one-use, format-bound and valid from 15 seconds until 24 hours', () => {
  const db = lobby();
  const {ticket,memory} = startPractice(db,'gt',0);
  assert.deepEqual(memory,neutral);
  const abandoned = startPractice(db,'z',0).ticket;
  assert.notEqual(ticket,abandoned);
  assert.equal(finishPractice(db,crypto.randomUUID(),physical,15_000),false);
  assert.equal(finishPractice(db,ticket,physical,14_999),false);
  assert.equal(finishPractice(db,ticket,physical,15_000),true);
  assert.equal(finishPractice(db,ticket,physical,15_001),false);
  assert.equal(finishPractice(db,abandoned,physical,86_400_000),false);
  for (let i=0; i<4; i++) {
    const next = startPractice(db,'gt',86_400_000);
    assert.deepEqual(next.memory,neutral);
    assert.equal(finishPractice(db,next.ticket,physical,172_799_999),true);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM arena_practice_tickets').first('n'),0);
  assert.deepEqual(readMemory(db,'gt'),{...neutral,physicalBias:.14});
  assert.deepEqual(readMemory(db,'z'),neutral);
});

test('practice has limited influence even with many more reports than multiplayer', () => {
  const db = lobby();
  for (let i=0; i<5; i++) recordMultiplayer(db,physical,'z');
  const opposing = {...empty,energy:128,physicalFaced:1,physicalBlocked:1};
  for (let i=0; i<100; i++) {
    const {ticket} = startPractice(db,'z',0);
    assert.equal(finishPractice(db,ticket,opposing,20_000),true);
  }
  assert.deepEqual(readMemory(db,'z'),{physicalBias:.18,physicalStops:.24,energyStops:0});
  // A single defense sample remains private even with a hundred attack samples.
  const {ticket} = startPractice(db,'z',0);
  assert.equal(finishPractice(db,ticket,{...empty,energyFaced:1,energyBlocked:1},20_000),true);
  assert.equal(readMemory(db,'z').energyStops,0);
});

test('malformed, empty and inconsistent reports never train or consume a ticket', () => {
  const db = lobby();
  assert.throws(() => startPractice(db,'other'),RangeError);
  assert.equal(recordMultiplayer(db,physical,'other'),false);
  assert.equal(recordMultiplayer(db,{...physical,energyFaced:1},'z'),false);
  const {ticket} = startPractice(db,'z',0);
  for (const counts of [
    null, [], empty, {physical:1}, {...physical,deck:'private'}, {...physical,source:'multiplayer'},
    {...physical,physicalBlocked:1}, {...mixed,energyBlocked:2}, {...physical,energy:-1},
    {...physical,energy:2.5}, {...physical,physical:129}, {...physical,physical:'1'},
    {...physical,physical:Infinity}, {...physical,physical:NaN}
  ]) {
    assert.equal(finishPractice(db,ticket,counts,20_000),false);
    assert.equal(recordMultiplayer(db,counts,'z'),false);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM arena_learning').first('n'),0);
  assert.equal(finishPractice(db,ticket,mixed,20_000),true);
});

test('a failed write rolls back the whole match and ticket consumption together', () => {
  const db = lobby();
  const {ticket} = startPractice(db,'z',0);
  db.prepare(`CREATE TRIGGER fail_write BEFORE INSERT ON arena_learning
    WHEN NEW.tendency='physicalStops' BEGIN SELECT RAISE(ABORT,'write failure'); END`).run();
  assert.throws(() => finishPractice(db,ticket,mixed,20_000),/write failure/);
  assert.throws(() => recordMultiplayer(db,mixed,'z'),/write failure/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM arena_learning').first('n'),0);
  db.prepare('DROP TRIGGER fail_write').run();
  assert.equal(finishPractice(db,ticket,mixed,20_000),true);
});

test('voluntary choices publish independently of outcomes and each other', () => {
  const db = lobby();
  for (let i=0; i<5; i++) recordMultiplayer(db,physical,'gt'); // Earlier clients
  const prior = {...neutral,physicalBias:.56};
  for (let i=0; i<4; i++) assert.equal(recordMultiplayer(db,{...empty,choices:mixed},'gt'),true);
  assert.deepEqual(readMemory(db,'gt'),prior);
  recordMultiplayer(db,{...empty,choices:{...empty,physical:3,energy:1}},'gt');
  assert.deepEqual(readMemory(db,'gt'),{...prior,physicalChoice:.28});
  recordMultiplayer(db,{...empty,choices:{...mixed,physical:0,energy:0}},'gt');
  assert.deepEqual(readMemory(db,'gt'),{
    ...prior,physicalChoice:.28,physicalBlockChoice:.56,energyBlockChoice:-.56
  });
  assert.deepEqual(readMemory(db,'z'),neutral);
});

test('practice choices have limited weight and a published even split is explicitly neutral', () => {
  const db = lobby();
  const choices = {...empty,energy:1,physicalFaced:2,physicalBlocked:1};
  for (let i=0; i<5; i++) {
    const {ticket} = startPractice(db,'z',0);
    assert.equal(finishPractice(db,ticket,{...empty,choices},15_000),true);
  }
  assert.deepEqual(startPractice(db,'z').memory,{...neutral,physicalChoice:-.14,physicalBlockChoice:0});
});

test('choice reports allow exactly one optional set of six bounded counters', () => {
  const db = lobby(), {ticket} = startPractice(db,'z',0);
  for (const choices of [
    null, [], {physical:1}, {...mixed,choices:physical}, {...mixed,hand:['private']},
    {...mixed,energy:-1}, {...mixed,physical:129}, {...mixed,energy:1.5}, {...mixed,energyBlocked:2}
  ]) {
    const counts = {...physical,choices};
    assert.equal(finishPractice(db,ticket,counts,15_000),false);
    assert.equal(recordMultiplayer(db,counts,'z'),false);
  }
  assert.equal(finishPractice(db,ticket,{...empty,choices:empty},15_000),false);
  assert.equal(finishPractice(db,ticket,{...physical,choices:physical,extra:0},15_000),false);
  assert.equal(finishPractice(db,ticket,{...physical,choices:mixed},15_000),true);
});

test('follow-up tendencies use each attacker’s own prior result and publish in independent batches', () => {
  const db = lobby();
  // Alternating seats. Seat 0 plays 01230, seat 1 plays 67456.
  const counts = {physical:5,energy:5,physicalFaced:5,physicalBlocked:2,energyFaced:5,energyBlocked:2,
    battle:'0617243506'};
  for (let i=0; i<4; i++) assert.equal(recordMultiplayer(db,counts,'z'),true);
  assert.deepEqual(readMemory(db,'z'),neutral);
  recordMultiplayer(db,counts,'z');
  assert.deepEqual(startPractice(db,'z').memory,{
    physicalBias:0,physicalStops:.09,energyStops:.09,
    afterPhysicalHit:.56,afterPhysicalBlock:-.56,afterEnergyHit:-.56,afterEnergyBlock:.56
  });
  assert.deepEqual(readMemory(db,'gt'),neutral);
});

test('practice learns the human sequence without copying the computer’s attacks', () => {
  const db = lobby();
  for (let i=0; i<5; i++) {
    const {ticket} = startPractice(db,'gt',0);
    // Human 021, computer 774. Only the computer followed a blocked energy attack.
    assert.equal(finishPractice(db,ticket,{...empty,physical:2,energy:1,
      physicalFaced:1,energyFaced:2,energyBlocked:2,battle:'072714'},15_000),true);
  }
  const memory = readMemory(db,'gt');
  assert.equal(memory.afterPhysicalHit,-.14);
  assert.equal(memory.afterEnergyHit,.14);
  assert.equal(Object.hasOwn(memory,'afterEnergyBlock'),false);
  assert.equal(Object.hasOwn(memory,'battle'),false);
});

test('past follow-ups change which block the computer saves after the same public attack',()=>{
  const db=lobby(), g=newGame('z');
  for(const seat of [0,1]) {
    addPlayer(g,String(seat),'Player '+seat);
    act(g,seat,{type:'load',deck:practiceDeck(!!seat)});
  }
  act(g,0,{type:'start'});
  for(const seat of [0,1]) act(g,seat,{type:'ready'});
  Object.assign(g,{computerSeat:1,phase:'Discard',turn:1,combatActor:1,
    computerMemory:{physicalBias:.25},practiceCounts:{...physical,battle:'16'}});
  g.players[0].level=3;
  const card=id=>({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
  const punch=card('saiyan-054-red-knee-strike'), energy=card('saiyan-072-black-axe-heel-kick');
  g.players[1].zones.hand=[punch,energy];
  act(g,1,{type:'turnAction',expectedVersion:g.version});
  const saved=()=>{
    const match=structuredClone(g);
    match.practiceLearning=startPractice(db,'z');
    act(match,1,computerActions(view(match,1),1,decisionMemory(match))[0]);
    return match.players[1].zones.hand[0].uid;
  };
  assert.equal(saved(),punch.uid);
  // Equal numbers of both types. Seat 0 switches to energy after a physical
  // block, with an opposing energy attack in between. Seat 1 does the reverse.
  for(let i=0;i<500;i++) recordMultiplayer(db,{
    physical:2,energy:2,physicalFaced:2,physicalBlocked:1,energyFaced:2,energyBlocked:0,battle:'1624'
  },'z');
  assert.equal(readMemory(db,'z').physicalBias,0);
  assert.equal(readMemory(db,'z').afterPhysicalBlock,-.99);
  assert.equal(saved(),energy.uid);
  // Changes to the current player's private alternatives cannot change the play.
  g.practiceCounts.choices={...empty,physical:128};
  assert.equal(saved(),energy.uid);
});

test('only the latest 200 short logs per source and format survive, while totals persist', () => {
  const db = lobby();
  recordMultiplayer(db,{...physical,battle:'0'},'gt');
  for (let i=0; i<201; i++) {
    const counts = {...physical,battle:i === 0 ? '1' : '0'};
    recordMultiplayer(db,counts,'z');
    const {ticket} = startPractice(db,'z',0);
    finishPractice(db,ticket,counts,15_000);
  }
  const rows = db.prepare(`SELECT format,source,count(*) AS n, max(battle) AS maxBattle
    FROM arena_battle_memory GROUP BY format,source ORDER BY format,source`).all().results;
  assert.deepEqual(rows.map(row=>({...row})),[
    {format:'gt',source:'multiplayer',n:1,maxBattle:'0'},
    {format:'z',source:'multiplayer',n:200,maxBattle:'0'},
    {format:'z',source:'practice',n:200,maxBattle:'0'}
  ]);
  assert.equal(db.prepare("SELECT sum(matches) AS n FROM arena_learning WHERE format='z'").first('n'),402);
});

test('battle logs require counters and strictly bounded digits, and save atomically with the ticket', () => {
  const db = lobby(), {ticket} = startPractice(db,'z',0);
  for (const battle of [null,1,[],{},'','8','01\n','Player 1','１','0'.repeat(129)]) {
    assert.equal(finishPractice(db,ticket,{...physical,battle},15_000),false);
    assert.equal(recordMultiplayer(db,{...physical,battle},'z'),false);
  }
  assert.equal(finishPractice(db,ticket,{...empty,battle:'0'},15_000),false);
  assert.equal(finishPractice(db,ticket,{...physical,choices:{...mixed,battle:'0'}},15_000),false);
  assert.equal(finishPractice(db,ticket,{...physical,battle:'0',name:'Player'},15_000),false);
  const valid = {...physical,physical:128,choices:physical,battle:'0'.repeat(128)};
  db.prepare(`CREATE TRIGGER fail_transition BEFORE INSERT ON arena_learning
    WHEN NEW.tendency='afterPhysicalHit' BEGIN SELECT RAISE(ABORT,'transition failure'); END`).run();
  assert.throws(()=>finishPractice(db,ticket,valid,15_000),/transition failure/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM arena_battle_memory').first('n'),0);
  db.prepare('DROP TRIGGER fail_transition').run();
  assert.equal(finishPractice(db,ticket,valid,15_000),true);
  assert.equal(finishPractice(db,ticket,valid,15_000),false);
  assert.equal(db.prepare('SELECT count(*) AS n FROM arena_battle_memory').first('n'),1);
});

test('a fresh session uses winning Setup choices after the database reopens and old logs expire', async () => {
  const sql = new DatabaseSync(':memory:'), db = lobby(sql);
  const card = id => ({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
  const drill = card('cell-100-speaking-with-the-king-drill'), setup = card('frieza-p4-dragon-s-glare');
  const fresh = newGame('z');
  for (const seat of [0,1]) {
    addPlayer(fresh,String(seat),'Seat '+seat);
    act(fresh,seat,{type:'load',deck:playtestDeck(!!seat)});
  }
  act(fresh,0,{type:'start'});
  for (const seat of [0,1]) act(fresh,seat,{type:'ready'});
  Object.assign(fresh,{turn:1,phase:'Planning',computerSeat:1});
  fresh.players[1].zones.hand = [drill,setup];
  const first = () => computerActions(view(fresh,1),1,decisionMemory(fresh))[0].uid;
  assert.equal(first(),drill.uid);
  for (let i=0;i<5;i++) {
    const {room,community,connect,join} = await fixture({format:'z'});
    community.recordArenaMatch = (counts,format) => recordMultiplayer(db,counts,format);
    const host = await connect(), guest = await connect((await join()).headers.get('Set-Cookie').split(';')[0]);
    const send = async (ws,action) => {
      await room.webSocketMessage(ws,JSON.stringify(action));
      assert.equal(ws.messages.at(-1).type,'state',ws.messages.at(-1).error);
    };
    for (const [seat,ws] of [host,guest].entries()) await send(ws,{type:'load',deck:playtestDeck(!!seat)});
    await send(host,{type:'start'});
    for (const ws of [host,guest]) await send(ws,{type:'ready'});
    Object.assign(room.game,{turn:1,phase:'Planning'});
    room.game.players[1].zones.hand = structuredClone([drill,setup]);
    await send(guest,{type:'play',uid:setup.uid});
    assert.deepEqual(room.game.learningCounts.table,['','1']);
    await send(host,{type:'concede'});
    assert.equal(room.game.winner,1);
    assert.equal(readMemory(db,'z').table?.[0],i===4 ? -.56 : undefined);
  }
  for (let i=0;i<205;i++) recordMultiplayer(db,{...physical,battle:'0'},'z');
  const reopened = lobby(sql);
  fresh.practiceLearning = startPractice(reopened,'z');
  assert.equal(first(),setup.uid);
  fresh.practiceCounts = {...empty,table:['0'.repeat(64),'']};
  assert.equal(first(),setup.uid); // The current player's private alternatives are ignored.
  fresh.players[0].zones.drills.push(card(drill.id));
  assert.equal(first(),drill.uid); // No evidence for this board yet.
  assert.equal(readMemory(reopened,'gt').table,undefined);
  sql.close();
});

test('table decisions publish only normalized outcome votes, with a smaller penalty for defeats', async t => {
  const {post} = await fixture();
  const request = t.mock.method(globalThis,'fetch',(url,init) =>
    post(url,JSON.parse(init.body),init.headers));
  const learning = await startPracticeLearning('gt');
  const max = Object.fromEntries(Object.keys(empty).map(k => [k,128]));
  const table = ['13579bdfhjln'.repeat(5),'0'.repeat(64)];
  const match = {computerSeat:1,status:'finished',winner:0,practiceLearning:learning,
    practiceCounts:{...max,choices:max,battle:'0'.repeat(128),table}};
  await sharePractice(match);
  const body = request.mock.calls[1].arguments[1].body;
  assert.ok(Buffer.byteLength(body)<=512);
  assert.deepEqual(JSON.parse(body).counts.table,Array(tableContexts).fill(-100));
  assert.equal((await request.mock.calls[1].result).status,200);
  for (let i=1;i<5;i++) {
    match.practiceLearning = await startPracticeLearning('gt');
    await sharePractice(match);
  }
  const next = await startPracticeLearning('gt');
  assert.deepEqual(next.memory.table,Array(tableContexts).fill(-.14));
  assert.equal(tableVotes(['0'.repeat(64),'1'],1)[0],-62);
  assert.equal(tableVotes(['0',''],1)[0],-25);
  assert.equal(tableVotes(['','1'],1,true),undefined);
  assert.equal(tableVotes(['0',''],null),undefined);
  assert.equal(tableVotes(['x',''],0),undefined);
});

test('table votes reject malformed inputs and do not train from empty contexts',()=>{
  const db = lobby(), {ticket} = startPractice(db,'z',0);
  const missing = Array(tableContexts).fill(null);
  for (const table of [missing,[],{},'1',null,Array(13).fill(0),...[101,-101,1.5,'0',false].map(n=>missing.with(0,n))]) {
    assert.equal(finishPractice(db,ticket,{...empty,table},15000),false);
    assert.equal(recordMultiplayer(db,{...empty,table},'z'),false);
  }
  assert.equal(finishPractice(db,ticket,{...empty,table:missing.with(7,100)},15000),true);
  assert.equal(db.prepare('SELECT count(*) AS n FROM arena_learning').first('n'),1);
});

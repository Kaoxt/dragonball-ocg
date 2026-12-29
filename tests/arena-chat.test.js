import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { database } from '../src/community/database.js';
import { authSchema } from '../src/community/auth.js';
import { forumDb } from '../src/community/forum.js';
import { hash } from '../src/community/session.js';
import { arenaChatSchema, arenaChatRequest } from '../src/community/arena-chat.js';

const origin = 'https://arena.test';
const endpoint = origin + '/api/arena-lobby';
const session = 'dragon_session=' + 'a'.repeat(64);

async function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const DB = database({
    sql:{exec(query,...args) {
      const rows=sql.prepare(query).all(...args);
      return {toArray:()=>rows};
    }},
    transactionSync(fn) {
      sql.exec('BEGIN');
      try { const result=fn(); sql.exec('COMMIT'); return result; }
      catch(error) { sql.exec('ROLLBACK'); throw error; }
    }
  });
  const env = {DB};
  authSchema(DB);
  await forumDb(env);
  arenaChatSchema(DB);
  sql.exec(`
    INSERT INTO auth_accounts(id,username,password_hash,recovery_hash,created_at) VALUES('account','player','hash','recovery','now');
    INSERT INTO account_preferences(user_id,display_name,updated_at) VALUES('account','Player One','now');
    INSERT INTO forum_members(id,user_id,author,created_at) VALUES('forum-id','account','player','now');
    INSERT INTO account_avatars(user_id,id,updated_at) VALUES('account','12345678-1234-1234-1234-123456789abc','now');
  `);
  for (const token of ['a','b']) {
    sql.prepare('INSERT INTO auth_sessions(token_hash,user_id,password_version,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run(hash(token.repeat(64)),'account',1,Date.now()+86_400_000,Date.now());
  }
  const visitors = new Map();
  const request = (cookie='',data,headers={}) => {
    const post = data!==undefined;
    return arenaChatRequest(new Request(endpoint,{
      method:post?'POST':'GET',headers:{Cookie:cookie,...(post?{Origin:origin,'Content-Type':'application/json'}:{}),...headers},
      ...(post?{body:JSON.stringify(data)}:{})
    }),env,visitors);
  };
  return {sql,request,DB,visitors};
}

test('lobby presence counts each account or guest once and expires without disclosing identities',async t=>{
  const {request,visitors}=await fixture(t);
  const first = await request();
  const cookie = first.headers.get('Set-Cookie');
  assert.match(cookie,/Path=\/api\/arena-lobby; HttpOnly; SameSite=Strict; Secure/);
  assert.equal(first.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await first.json(),{messages:[],online:1,canPost:false,signedIn:false});
  const guest = cookie.split(';')[0];
  assert.equal((await (await request(guest)).json()).online,1);
  assert.equal((await (await request(guest+'; '+session)).json()).online,1);
  assert.equal((await (await request('dragon_session='+'b'.repeat(64))).json()).online,1);
  assert.equal((await (await request()).json()).online,2);
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+35_001);
  assert.equal((await (await request(guest)).json()).online,1);
  assert.equal(visitors.size,1);
});

test('lobby uses server-side identity and public profile data, with bans applied to existing messages',async t=>{
  const {request,sql,DB}=await fixture(t);
  const posted=await request(session,{text:'  Anyone\nfor  Expanded?  ',name:'Impostor',avatarUrl:'https://spoof.test/',room:'secret'});
  assert.equal(posted.status,200);
  const state=await posted.json();
  assert.equal(state.canPost,true);
  assert.equal(state.signedIn,true);
  const [message]=state.messages;
  assert.ok(Number.isSafeInteger(message.at));
  assert.deepEqual(message,{id:1,at:message.at,name:'Player One',avatarUrl:'/api/avatars/12345678-1234-1234-1234-123456789abc',text:'Anyone for Expanded?'});
  arenaChatSchema(DB);
  assert.deepEqual((await (await request()).json()).messages,state.messages);
  sql.exec("UPDATE account_preferences SET display_name='Updated name'; DELETE FROM account_avatars");
  assert.deepEqual((await (await request()).json()).messages,[{...message,name:'Updated name',avatarUrl:''}]);
  sql.exec('UPDATE forum_members SET banned=1');
  const banned=await (await request(session)).json();
  assert.equal(banned.canPost,false);
  assert.equal(banned.signedIn,true);
  assert.deepEqual(banned.messages,[]);
  assert.equal((await request(session,{text:'forbidden'})).status,403);
  sql.exec('UPDATE forum_members SET banned=0; UPDATE forum_settings SET posting_open=0');
  assert.equal((await (await request(session)).json()).canPost,false);
  assert.equal((await request(session,{text:'read only'})).status,409);
});

test('lobby rejects anonymous, foreign, empty, oversized and rate-limited sends',async t=>{
  const {request}=await fixture(t);
  const msg={text:'Hello'};
  assert.equal((await request('',msg)).status,401);
  assert.equal((await request(session,undefined,{Origin:'https://other.test'})).status,403);
  assert.equal((await request(session,msg,{Origin:'https://other.test'})).status,403);
  assert.equal((await request(session,msg,{'Content-Type':'text/plain'})).status,415);
  for(const text of [null,{},'  ','\u0000','a'.repeat(241)]) assert.equal((await request(session,{text})).status,400);
  assert.equal((await request(session,{text:'a'.repeat(33_000)})).status,413);
  const now = Date.now();
  t.mock.method(Date,'now',()=>now);
  for (let i=0;i<10;i++)assert.equal((await request(session,{text:'Send '+i})).status,200);
  assert.equal((await request('dragon_session='+'b'.repeat(64),msg)).status,429);
  assert.equal((await (await request()).json()).messages.length,10);
});

test('lobby history is limited to the newest 50 messages in chronological order and ages out after one day',async t=>{
  const {request,sql}=await fixture(t);
  const now=Date.now();
  for(let i=0;i<50;i++)sql.prepare('INSERT INTO arena_chat(member_id,body,created_at) VALUES(?,?,?)')
    .run('forum-id','Message '+i,now-1000+i);
  const {messages}=await (await request(session,{text:'a'.repeat(240)})).json();
  assert.deepEqual(messages.map(m=>m.id),Array.from({length:50},(_,i)=>i+2));
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM arena_chat').get().n,50);
  const later=Date.now()+86_400_001;
  t.mock.method(Date,'now',()=>later);
  assert.deepEqual((await (await request()).json()).messages,[]);
});

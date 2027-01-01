import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { database } from '../src/community/database.js';
import { authSchema } from '../src/community/auth.js';
import { forumDb } from '../src/community/forum.js';
import { onRequestGet, onRequestPost } from '../src/community/forum-api.js';
import { hash } from '../src/community/session.js';
import { arenaChatSchema, arenaChatRequest } from '../src/community/arena-chat.js';

const origin = 'https://arena.test';
const endpoint = origin + '/api/arena-lobby';
const session = 'dragon_session=' + 'a'.repeat(64);
const otherSession = 'dragon_session=' + 'c'.repeat(64);
const player = {name:'Player One',avatarUrl:'/api/avatars/12345678-1234-1234-1234-123456789abc'};
const taggablePlayer = {...player,memberId:'forum-id'};

function addOpponent(sql) {
  sql.exec(`
    INSERT INTO auth_accounts(id,username,password_hash,recovery_hash,created_at) VALUES('two','private_login','hash','recovery','now');
    INSERT INTO forum_members(id,user_id,author,created_at) VALUES('other-id','two','amber','now');
  `);
  sql.prepare('INSERT INTO auth_sessions(token_hash,user_id,password_version,expires_at,created_at) VALUES(?,?,?,?,?)')
    .run(hash('c'.repeat(64)),'two',1,Date.now()+86_400_000,Date.now());
}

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
  const request = (cookie='',data,headers={},query='') => {
    const post = data!==undefined;
    return arenaChatRequest(new Request(endpoint+query,{
      method:post?'POST':'GET',headers:{Cookie:cookie,...(post?{Origin:origin,'Content-Type':'application/json'}:{}),...headers},
      ...(post?{body:JSON.stringify(data)}:{})
    }),env,visitors);
  };
  const forum = async(cookie,query='view=notifications',data) => {
    const response = await (data ? onRequestPost : onRequestGet)({env,request:new Request(origin+'/api/forum?'+query,{
      method:data?'POST':'GET',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},
      ...(data?{body:JSON.stringify(data)}:{})
    })});
    assert.equal(response.status,200);
    return response.json();
  };
  return {sql,request,DB,visitors,forum};
}

test('lobby lists quiet members once per account, counts guests anonymously and expires inactive visitors',async t=>{
  const {request,visitors}=await fixture(t);
  const first = await request();
  const cookie = first.headers.get('Set-Cookie');
  assert.match(cookie,/Path=\/api\/arena-lobby; HttpOnly; SameSite=Strict; Secure/);
  assert.equal(first.headers.get('Cache-Control'),'no-store');
  const guestView={messages:[],members:[],guests:1,online:1,canPost:false,signedIn:false};
  assert.deepEqual(await first.json(),guestView);
  const guest = cookie.split(';')[0];
  assert.deepEqual(await (await request(guest)).json(),guestView);
  const memberView={messages:[],members:[taggablePlayer],guests:0,online:1,canPost:true,signedIn:true};
  assert.deepEqual(await (await request(guest+'; '+session)).json(),memberView);
  assert.deepEqual(await (await request('dragon_session='+'b'.repeat(64))).json(),memberView);
  assert.deepEqual(await (await request()).json(),{...guestView,members:[player],online:2});
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+35_001);
  assert.deepEqual(await (await request(guest)).json(),guestView);
  assert.equal(visitors.size,1);
});

test('lobby sorts by public name and stops showing revoked sessions, renamed profiles and banned accounts',async t=>{
  const {request,sql}=await fixture(t);
  addOpponent(sql);
  await request(session);
  await request('dragon_session='+'b'.repeat(64));
  await request(otherSession);
  const guest='arena_visitor=11111111-1111-1111-1111-111111111111';
  const poll=async()=> (await request(guest)).json();
  assert.deepEqual(await poll(),{
    messages:[],members:[{name:'amber',avatarUrl:''},player],guests:1,online:3,canPost:false,signedIn:false
  });
  sql.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hash('a'.repeat(64)));
  sql.exec("UPDATE account_preferences SET display_name='Ace'; DELETE FROM account_avatars");
  assert.deepEqual((await poll()).members,[{name:'Ace',avatarUrl:''},{name:'amber',avatarUrl:''}]);
  sql.exec("DELETE FROM auth_sessions WHERE user_id='account'");
  assert.deepEqual((await poll()).members,[{name:'amber',avatarUrl:''}]);
  sql.exec("UPDATE forum_members SET banned=1 WHERE user_id='two'");
  assert.deepEqual(await poll(),{messages:[],members:[],guests:1,online:1,canPost:false,signedIn:false});
});

test('lobby uses server-side identity and public profile data, with bans applied to existing messages',async t=>{
  const {request,sql,DB}=await fixture(t);
  const posted=await request(session,{text:'  Anyone\nfor  Expanded?  ',name:'Impostor',avatarUrl:'https://spoof.test/',room:'secret'});
  assert.equal(posted.status,200);
  const state=await posted.json();
  assert.equal(state.canPost,true);
  assert.equal(state.signedIn,true);
  assert.deepEqual(state.members,[taggablePlayer]);
  assert.equal(state.guests,0);
  assert.equal(state.online,1);
  const [{canEdit,...message}]=state.messages;
  assert.equal(canEdit,true);
  assert.ok(Number.isSafeInteger(message.at));
  assert.deepEqual(message,{id:1,at:message.at,name:'Player One',avatarUrl:'/api/avatars/12345678-1234-1234-1234-123456789abc',text:'Anyone for Expanded?'});
  arenaChatSchema(DB);
  assert.deepEqual((await (await request()).json()).messages,[message]);
  sql.exec("UPDATE account_preferences SET display_name='Updated name'; DELETE FROM account_avatars");
  assert.deepEqual((await (await request()).json()).messages,[{...message,name:'Updated name',avatarUrl:''}]);
  sql.exec('UPDATE forum_members SET banned=1');
  const banned=await (await request(session)).json();
  assert.equal(banned.canPost,false);
  assert.equal(banned.signedIn,true);
  assert.deepEqual(banned.messages,[]);
  assert.deepEqual(banned.members,[]);
  assert.equal((await request(session,{text:'forbidden'})).status,403);
  sql.exec('UPDATE forum_members SET banned=0; UPDATE forum_settings SET posting_open=0');
  const locked = await (await request(session)).json();
  assert.equal(locked.canPost,false);
  assert.equal(locked.members[0].memberId,undefined);
  assert.equal(locked.messages[0].canEdit,undefined);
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

test('presence-only requests set guest cookies and keep quiet viewers visible without reading chat',async t=>{
  const {request,sql}=await fixture(t);
  const visit = cookie => request(cookie,undefined,{},'?presence=1');
  const guest = await visit('');
  assert.equal(guest.status,204);
  assert.equal(await guest.text(),'');
  const cookie = guest.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await visit(cookie)).status,204);
  assert.equal((await visit(session)).status,204);
  assert.deepEqual((await (await request(cookie)).json()).members,[player]);
  assert.equal((await (await request(cookie)).json()).online,2);
  sql.exec('DROP TABLE arena_chat');
  assert.equal((await visit(session)).status,204);
  assert.equal((await request(session,undefined,{Origin:'https://other.test'},'?presence=1')).status,403);
});

test('lobby picker and typed tags share one forum alert each, with plain text and UTF-16 offsets',async t=>{
  const {request,sql,forum}=await fixture(t);
  addOpponent(sql);
  sql.exec("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('prefix','three','Player','now')");
  const text='  🐉  @Player One!  Hi @Player One and @amber.';
  const mentions=[text.indexOf('@'),text.lastIndexOf('@Player')].map(start=>({start,end:start+11,memberId:'forum-id'}));
  const post=await (await request(otherSession,{text,mentions})).json();
  assert.equal(post.messages[0].text,'🐉 @Player One! Hi @Player One and @amber.');
  assert.deepEqual(post.messages[0].mentions,[
    {start:3,end:14,memberId:'forum-id'},{start:19,end:30,memberId:'forum-id'},
    {start:35,end:41,memberId:'other-id'}
  ]);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM forum_notifications').get().n,1);
  const inbox=await forum(session);
  assert.equal(inbox.unreadCount,1);
  assert.equal(inbox.notifications.length,1);
  const [alert]=inbox.notifications;
  assert.equal(alert.reason,'mention');
  assert.equal(alert.actor.author,'amber');
  assert.equal(alert.topicTitle,'Arena Lobby Chat');
  assert.equal(alert.topicId,null);
  assert.equal(alert.replyId,null);
  assert.equal(alert.url,'/arena/?lobbyMessage=1');
  assert.doesNotMatch(JSON.stringify(inbox),/🐉|@Player|private_login/);
  assert.equal((await forum(session,'view=alerts')).notifications,1);
  assert.equal((await forum(otherSession)).unreadCount,0);
  await forum(otherSession,'',{action:'notificationsRead',ids:[alert.id]});
  assert.equal((await forum(session,'view=notifications&summary=1')).unreadCount,1);
  await forum(session,'',{action:'notificationsRead',ids:[alert.id]});
  assert.equal((await forum(session)).unreadCount,0);
  await request(session,{text:'@AMBER, ready? @amber'});
  const reverse=await forum(otherSession);
  assert.equal(reverse.notifications.length,1);
  assert.equal(reverse.notifications[0].url,'/arena/?lobbyMessage=2');
  sql.exec("UPDATE forum_members SET banned=1 WHERE id='other-id'");
  assert.deepEqual((await forum(session)).notifications,[]);
  assert.deepEqual((await forum(otherSession)).notifications,[]);
});

test('lobby ignores ambiguous, private, quoted, linked, escaped and banned handles and rejects forged ranges',async t=>{
  const {request,sql}=await fixture(t);
  addOpponent(sql);
  sql.exec(`INSERT INTO forum_members(id,user_id,author,banned,created_at) VALUES
    ('same1','three','same',0,'now'),('same2','four','SAME',0,'now'),('banned','five','gone',1,'now')`);
  const text='@player @private_login @same @gone x@amber.test https://example.com/@amber `@amber` \\@amber\n> @amber';
  assert.equal((await request(session,{text})).status,200);
  const tag={start:0,end:6,memberId:'other-id'};
  for (const mentions of [null,[null],[tag,tag],[{...tag,start:-1}],[{...tag,end:99}],[{...tag,memberId:'forum-id'}]]) {
    assert.equal((await request(session,{text:'@amber',mentions})).status,400);
  }
  assert.equal((await request(session,{text:'@gone',mentions:[{start:0,end:5,memberId:'banned'}]})).status,400);
  assert.equal((await request(session,{text:'@amberxyz',mentions:[tag]})).status,400);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM forum_notifications').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM arena_chat').get().n,1);
  const picked=await request(session,{text:'@same',mentions:[{start:0,end:5,memberId:'same1'}]});
  assert.equal(picked.status,200);
  assert.equal(sql.prepare('SELECT recipient_id FROM forum_notifications').get().recipient_id,'same1');
});

test('lobby rejects more than ten recipients and rolls back message and alerts together',async t=>{
  const {request,sql}=await fixture(t);
  const names=Array.from({length:11},(_,i)=>'player'+i);
  for(const name of names)sql.prepare('INSERT INTO forum_members(id,user_id,author,created_at) VALUES(?,?,?,?)').run(name,name,name,'now');
  assert.equal((await request(session,{text:'@'+names.join(' @')})).status,400);
  sql.exec("CREATE TRIGGER fail_alert BEFORE INSERT ON forum_notifications BEGIN SELECT RAISE(ABORT,'unavailable'); END");
  assert.equal((await request(session,{text:'@player1'})).status,503);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM arena_chat').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM forum_notifications').get().n,0);
});

test('case-insensitive typed mentions survive edits and selected tags cannot be hidden in links, email or code',async t=>{
  const {request,sql,forum}=await fixture(t);
  addOpponent(sql);
  const [original]=(await (await request(session,{text:'@AMBER'})).json()).messages;
  const edit={action:'edit',id:original.id,text:'@AMBER hi!',mentions:original.mentions};
  const [updated]=(await (await request(session,edit)).json()).messages;
  assert.equal(updated.text,edit.text);
  assert.deepEqual(updated.mentions,original.mentions);
  assert.equal((await forum(otherSession)).notifications.length,1);
  for (const text of ['https://example.test/@amber','mail@amber.test','`@amber`','> @amber']) {
    const start=text.indexOf('@');
    assert.equal((await request(session,{text,mentions:[{start,end:start+6,memberId:'other-id'}]})).status,400);
  }
  assert.equal((await forum(otherSession)).notifications.length,1);
});

test('only the author can edit and delete recent messages, with immediate alert changes and no repeat notifications',async t=>{
  const {request,sql,forum}=await fixture(t);
  addOpponent(sql);
  const post=await (await request(session,{text:'Hi @amber'})).json();
  const {id,at}=post.messages[0];
  const edit={action:'edit',id,text:'Are you ready, @amber?'}, remove={action:'delete',id};
  assert.equal((await (await request(otherSession)).json()).messages[0].canEdit,undefined);
  for (const data of [edit,remove]) {
    assert.equal((await request('',data)).status,401);
    assert.equal((await request(otherSession,data)).status,403);
    assert.equal((await request(session,{...data,id:String(id)})).status,400);
  }
  assert.equal((await request(session,{...edit,action:'other'})).status,400);
  const [alert]=(await forum(otherSession)).notifications;
  await forum(otherSession,'',{action:'notificationsRead',all:true});
  const [changed]=(await (await request(session,edit)).json()).messages;
  assert.equal(changed.text,edit.text);
  assert.equal(changed.at,at);
  assert.equal(changed.canEdit,true);
  assert.ok(changed.editedAt>=at);
  assert.equal((await forum(otherSession)).unreadCount,0);
  await request(session,{...edit,text:'Ready?'});
  assert.deepEqual((await forum(otherSession)).notifications,[]);
  await request(session,edit);
  const restored=await forum(otherSession);
  assert.equal(restored.notifications.length,1);
  assert.equal(restored.notifications[0].id,alert.id);
  assert.equal(restored.unreadCount,0);
  assert.deepEqual((await (await request(session,remove)).json()).messages,[]);
  assert.equal((await request(session,edit)).status,404);
  assert.deepEqual((await forum(otherSession)).notifications,[]);
});

test('lobby edits and deletions respect history expiry, size and rate limits',async t=>{
  const {request,sql}=await fixture(t);
  const now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const insert=sql.prepare('INSERT INTO arena_chat(member_id,body,created_at) VALUES(?,?,?)');
  insert.run('forum-id','expired',now-86_400_000);
  const remove=id=>request(session,{action:'delete',id});
  assert.equal((await remove(1)).status,404);
  for(let i=0;i<51;i++)insert.run('forum-id','Message '+i,now);
  assert.equal((await request(session,{action:'edit',id:2,text:'old'})).status,404);
  for(let i=0;i<8;i++)assert.equal((await request(session,{action:'edit',id:52,text:'new '+i})).status,200);
  assert.equal((await remove(52)).status,429);
});

test('lobby images must belong to the author, support standalone posts and survive edits until removed',async t=>{
  const {request,sql}=await fixture(t);
  addOpponent(sql);
  const imageId='12345678-1234-4234-9234-123456789abc',imageUrl='/api/forum/images/'+imageId;
  sql.prepare('INSERT INTO forum_images(id,user_id,size,created_at) VALUES(?,?,?,?)').run(imageId,'account',1024,'now');
  for(const value of ['https://other.test/'+imageId,imageUrl+'?other',imageUrl+'#other',{},'']) {
    assert.equal((await request(session,{text:'Hello',imageUrl:value})).status,400);
  }
  assert.equal((await request(otherSession,{imageUrl})).status,403);
  const [message]=(await (await request(session,{imageUrl})).json()).messages;
  assert.equal(message.text,'');
  assert.equal(message.imageUrl,imageUrl);
  assert.equal((await (await request()).json()).messages[0].imageUrl,imageUrl);
  const edit={action:'edit',id:message.id,text:'Caption'};
  assert.equal((await (await request(session,edit)).json()).messages[0].imageUrl,imageUrl);
  assert.equal((await request(session,{...edit,text:'',imageUrl:null})).status,400);
  assert.equal((await (await request(session,{...edit,imageUrl:null})).json()).messages[0].imageUrl,undefined);
  const other=await (await request(otherSession,{text:'Hi'})).json();
  assert.equal((await request(otherSession,{...edit,id:other.messages.at(-1).id,imageUrl})).status,403);
  assert.equal((await request(session,{action:'delete',id:message.id})).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM arena_chat WHERE image_id IS NOT NULL').get().n,0);
});

test('upgrading populated lobby and forum tables preserves alerts, cursors, read state, indexes and high-water IDs',async t=>{
  const {sql,DB,request,forum}=await fixture(t);
  addOpponent(sql);
  sql.exec(`
    DROP TABLE arena_chat;
    CREATE TABLE arena_chat (id INTEGER PRIMARY KEY AUTOINCREMENT,member_id TEXT NOT NULL REFERENCES forum_members(id),body TEXT NOT NULL,created_at INTEGER NOT NULL);
    DROP TABLE forum_notifications;
    CREATE TABLE forum_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT, recipient_id TEXT NOT NULL REFERENCES forum_members(id),
      actor_id TEXT NOT NULL REFERENCES forum_members(id), kind TEXT NOT NULL CHECK(kind IN ('topic','reply')),
      post_id INTEGER NOT NULL, topic_id INTEGER NOT NULL REFERENCES forum_topics(id),
      reply_id INTEGER REFERENCES forum_replies(id), created_at TEXT NOT NULL, read_at TEXT,
      active INTEGER NOT NULL DEFAULT 1, followed_category_id INTEGER REFERENCES forum_categories(id),
      reason TEXT, UNIQUE(recipient_id,kind,post_id));
    INSERT INTO forum_topics(id,member_id,category_id,title,body,created_at,updated_at)
      VALUES (1,'other-id',1,'Previous thread','Hello','then','then');
    INSERT INTO forum_replies(id,member_id,topic_id,body,created_at) VALUES(1,'other-id',1,'Hi','later');
    INSERT INTO forum_notifications VALUES
      (3,'forum-id','other-id','topic',1,1,NULL,'then','read',1,1,NULL),
      (7,'forum-id','other-id','reply',1,1,1,'later',NULL,1,NULL,'quote'),
      (15,'other-id','forum-id','topic',1,1,NULL,'then',NULL,0,1,NULL);
    DELETE FROM forum_notifications WHERE id=15;
  `);
  sql.prepare('INSERT INTO arena_chat(member_id,body,created_at) VALUES(?,?,?)').run('other-id','Old chat',Date.now());
  const prior=sql.prepare('SELECT * FROM forum_notifications ORDER BY id').all();
  // Simulate a failed worker startup after the copy and check the original tables.
  const failingDB={...DB,batch(statements){
    if (statements.some(statement=>statement.query?.includes('RENAME TO forum_notifications_legacy')))
      return DB.batch([...statements,DB.prepare('SELECT * FROM deliberately_missing_table')]);
    return DB.batch(statements);
  },prepare(query){return {...DB.prepare(query),query};}};
  await assert.rejects(forumDb({DB:failingDB}),/deliberately_missing_table/);
  assert.deepEqual(sql.prepare('SELECT * FROM forum_notifications ORDER BY id').all(),prior);
  assert.equal(sql.prepare("SELECT [notnull] AS required FROM pragma_table_info('forum_notifications') WHERE name='topic_id'").get().required,1);
  for(let i=0;i<2;i++) {
    await forumDb({DB:{...DB}});
    arenaChatSchema(DB);
  }
  assert.deepEqual(sql.prepare('SELECT * FROM forum_notifications ORDER BY id').all(),
    prior.map(row=>Object.assign(row,{in_list:1})));
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND name LIKE 'forum_notifications_%'").get().n,4);
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal((await (await request()).json()).messages[0].text,'Old chat');
  const mentions=[{start:0,end:11,memberId:'forum-id'}];
  assert.equal((await request(otherSession,{text:'@Player One',mentions})).status,200);
  const inbox=await forum(session);
  assert.equal(inbox.unreadCount,2);
  assert.deepEqual(inbox.notifications.map(n=>n.id),[16,7,3]);
  assert.deepEqual(inbox.notifications.map(n=>n.url),['/arena/?lobbyMessage=2','/forums/topic/1?reply=1','/forums/topic/1']);
  const earlier=await forum(session,'view=notifications&cursor=16');
  assert.deepEqual(earlier.notifications,inbox.notifications.slice(1));
  assert.equal(earlier.notifications[1].readAt,'read');
  sql.exec('UPDATE forum_topics SET hidden=1');
  assert.deepEqual((await forum(session)).notifications,[inbox.notifications[0]]);
});

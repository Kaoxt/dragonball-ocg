import { messageImageRequest } from '../src/community/message-images.js';
import { arenaReportsSchema, arenaReportsRequest } from '../src/community/arena-reports.js';
import {decksRequest} from '../src/community/decks-api.js';
import { coverRequest, COVER_LIMIT } from '../src/community/profile-cover.js';
import { avatarRequest, AVATAR_LIMIT } from '../src/community/avatar-upload.js';
import { forumImageRequest, FORUM_IMAGE_LIMIT } from '../src/community/forum-images.js';
import { arenaChatSchema, arenaChatRequest } from '../src/community/arena-chat.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { authSchema,authRequest } from '../src/community/auth.js';
import { forumDb } from '../src/community/forum.js';
import { onRequestGet,onRequestPost } from '../src/community/forum-api.js';
import { database } from '../src/community/database.js';
import { hash,previousLogin } from '../src/community/session.js';
import { migrateKurtUsername, migrateKaoxtIdentity, grantKaoxtAdministrator, grantJarrettAdministrator } from '../src/community/account-migrations.js';
import { recordTopicView } from '../src/community/topic-views.js';
function storage(){const db=new DatabaseSync(':memory:');return {sql:{exec(query,...args){const p=db.prepare(query);let values;try{values=p.all(...args);}catch(e){throw e;}return {toArray:()=>values,[Symbol.iterator]:()=>values.values()};}},transactionSync(fn){db.exec('SAVEPOINT tx');try{const r=fn();db.exec('RELEASE tx');return r;}catch(e){db.exec('ROLLBACK TO tx; RELEASE tx');throw e;}}};}
async function fixture(){const env={DB:database(storage()),OWNER_SETUP_HASH:hash('test-owner-code')};authSchema(env.DB);await forumDb(env);const cookies={};return {env,cookies,async auth(who,action,data,origin='https://dragonball.test'){const request=new Request('https://dragonball.test/api/auth/'+action,{method:data?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':who,Cookie:cookies[who]||''},...(data?{body:JSON.stringify(data)}:{})});const r=await authRequest(request,env);const cookie=r.headers.get('set-cookie');if(cookie)cookies[who]=cookie.split(';')[0];return {status:r.status,data:await r.json(),cookie};},async forum(who,data,params={},origin='https://dragonball.test'){const request=new Request('https://dragonball.test/api/forum?'+new URLSearchParams(params),{method:data?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookies[who]||''},...(data?{body:JSON.stringify(data)}:{})});const r=await(data?onRequestPost:onRequestGet)({env,request});return {status:r.status,data:await r.json()};},async register(who){const r=await this.auth(who,'register',{username:who,password:'My private password 123!',acceptedTerms:true});assert.equal(r.status,201,JSON.stringify(r));return r;}};}
const topic={action:'topic',categoryId:1,title:'My first Dragon Ball deck',body:'What do you think of this deck?'};
test('a private, single-use verification code is required to opt into notification mail',async()=>{
  const f=await fixture(), sent=[];
  const login={username:'Alice',email:'alice@example.test',password:'An excellent passphrase'};
  await f.auth('alice','register',{...login,acceptedTerms:true});
  await f.register('bob');
  const verify=(who,data)=>f.forum(who,{action:'notificationEmail',...data});
  const preferences=who=>f.forum(who,null,{view:'notificationPreferences'});
  const optIn={action:'notificationPreferences',channels:{mentions:{email:true}}};
  const address='alerts@example.test';
  assert.equal((await verify('alice',{address})).status,503);
  f.env.MAIL_SEND_ENABLED='true';
  f.env.MAIL_OUTBOUND={send:async message=>sent.push(message)};
  const initial=(await preferences('alice')).data;
  assert.equal(initial.address,login.email);
  assert.equal(initial.verified,false);
  assert.equal((await f.forum('alice',optIn)).status,400);
  assert.equal((await verify(null,{address})).status,401);
  assert.equal((await verify('alice',{address:'a@b.test\nbcc: bad@example.test'})).status,400);
  assert.deepEqual((await verify('alice',{address})).data,{sent:true,address});
  assert.equal((await verify('alice',{address})).status,429);
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,address);
  const code=sent[0].text.match(/\b\d{6}\b/)[0];
  assert.ok(sent[0].html.includes(code));
  const pending=(await preferences('alice')).data;
  assert.equal(pending.pendingAddress,address);
  assert.equal(pending.verified,false);
  assert.ok(!JSON.stringify(pending).includes(code));
  assert.equal((await verify('bob',{code})).status,400);
  assert.equal((await preferences('bob')).data.pendingAddress,null);
  const confirmed=(await verify('alice',{code})).data;
  assert.equal(confirmed.verified,true);
  assert.equal(confirmed.address,address);
  assert.equal(confirmed.pendingAddress,null);
  assert.equal(confirmed.channels.mentions.email,false);
  assert.equal((await verify('alice',{code})).status,400);
  assert.equal((await f.forum('alice',optIn)).data.channels.mentions.email,true);
  assert.equal(f.env.DB.prepare('SELECT email FROM auth_accounts WHERE username=?').bind('alice').first('email'),login.email);
});

test('expired codes, repeated guesses and provider failures cannot authorize notification mail',async()=>{
  const f=await fixture(),db=f.env.DB;
  await f.register('reader');
  const verify=data=>f.forum('reader',{action:'notificationEmail',...data});
  const address='alerts@example.test';
  f.env.MAIL_SEND_ENABLED='true';
  let code;
  f.env.MAIL_OUTBOUND={send:async message=>{code=message.text.match(/\b\d{6}\b/)[0];}};
  await verify({address});
  for(let i=0;i<5;i++)assert.equal((await verify({code:code==='000000'?'000001':'000000'})).status,400);
  assert.equal((await verify({code})).status,400);
  db.prepare("DELETE FROM auth_limits WHERE key LIKE 'verify:minute:%'").run();
  await verify({address});
  db.prepare('UPDATE notification_email SET expires_at=1').run();
  assert.equal((await verify({code})).status,400);
  db.prepare("DELETE FROM auth_limits WHERE key LIKE 'verify:minute:%'").run();
  f.env.MAIL_OUTBOUND.send=async()=>{throw Error('Untrusted details');};
  assert.equal((await verify({address})).status,503);
  const row=db.prepare('SELECT * FROM notification_email').first();
  assert.equal(row.address,null);
  assert.equal(row.code_hash,null);
});

test('card finish belongs to the account, survives a new session, and rejects foreign writes', async () => {
 const f=await fixture();await f.register('alice');await f.register('bob');
 const initial=await f.auth('alice','card-finish');
 assert.equal(initial.data.finish,'foil');
 const userId=initial.data.userId;
 assert.equal((await f.auth('alice','card-finish',{userId,finish:'regular'})).status,200);
 assert.equal((await f.auth('alice','card-finish')).data.finish,'regular');
 assert.equal((await f.auth('bob','card-finish')).data.finish,'foil');
 assert.equal((await f.auth('bob','card-finish',{userId,finish:'regular'})).status,409);
 assert.equal((await f.auth('guest','card-finish',{userId,finish:'regular'})).status,401);
 assert.equal((await f.auth('alice','card-finish',{userId,finish:'invalid'})).status,400);
 assert.equal((await f.auth('alice','card-finish',{userId,finish:'foil'},'https://evil.test')).status,403);
 await f.auth('new-device','login',{username:'alice',password:'My private password 123!'});
 assert.equal((await f.auth('new-device','card-finish')).data.finish,'regular');
 await f.auth('alice','profile',{displayName:'Alice updated'});
 assert.equal((await f.auth('alice','card-finish')).data.finish,'regular');
 authSchema(f.env.DB);
 assert.equal((await f.auth('alice','card-finish')).data.finish,'regular','schema is safe to repeat');
 await f.auth('new-device','card-finish',{userId,finish:'foil'});
 assert.equal((await f.auth('alice','card-finish')).data.finish,'foil');
 assert.deepEqual((await f.auth('guest','card-finish')).data,{userId:null,finish:'foil'});
});
test('Turnstile protects login and recovery before session or password changes',async t=>{
 const f=await fixture(),created=await f.register('alice');
 const oldCookie=f.cookies.alice;
 f.env.TURNSTILE_SITE_KEY='public-site-key';f.env.TURNSTILE_SECRET_KEY='private-server-key';
 let result={success:true,hostname:'dragonball.test',action:'login'};
 t.mock.method(globalThis,'fetch',async()=>Response.json(result));
 const login={username:'alice',password:'My private password 123!'};
 const recover={username:'alice',password:'Replacement password 123!',recoveryCode:created.data.recoveryCode};
 const before=f.env.DB.prepare('SELECT password_version FROM auth_accounts').first().password_version;
 for(const action of ['login','recover']){
  const data=action==='login'?login:recover;
  assert.equal((await f.auth(action+'missing',action,data)).status,400);
  result={success:true,hostname:'dragonball.test',action:'register'};
  assert.equal((await f.auth(action+'wrongaction',action,{...data,'cf-turnstile-response':'token'})).status,400);
  result={success:true,hostname:'other.test',action};
  assert.equal((await f.auth(action+'wronghost',action,{...data,'cf-turnstile-response':'token'})).status,400);
  result={success:false,'error-codes':['timeout-or-duplicate']};
  assert.equal((await f.auth(action+'replayed',action,{...data,'cf-turnstile-response':'token'})).status,400);
 }
 assert.equal(f.env.DB.prepare('SELECT password_version FROM auth_accounts').first().password_version,before);
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM auth_sessions').first().n,1);
 result={success:true,hostname:'dragonball.test',action:'login'};
 assert.equal((await f.auth('validlogin','login',{...login,'cf-turnstile-response':'token'})).status,200);
 result={success:true,hostname:'dragonball.test',action:'recover'};
 assert.equal((await f.auth('validrecover','recover',{...recover,'cf-turnstile-response':'token'})).status,200);
 f.cookies.alice=oldCookie;
 assert.equal((await f.auth('alice','session')).data.user,null);
 assert.equal(f.env.DB.prepare('SELECT password_version FROM auth_accounts').first().password_version,before+1);
});
test('topic views count visits, deduplicate refreshes, and ignore pagination and hidden topics',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const id=(await f.forum('alice',topic)).data.id;
 assert.equal((await f.forum(null,null,{view:'topic',id})).data.topic.view_count,1);
 assert.equal((await f.forum(null,null,{view:'topic',id})).data.topic.view_count,1);
 assert.equal((await f.forum('bob',null,{view:'topic',id,after:1})).data.topic.view_count,1);
 assert.equal((await f.forum('bob',null,{view:'topic',id})).data.topic.view_count,2);
 assert.equal((await f.forum(null,null,{view:'list'})).data.topics[0].view_count,2);
 const member=(await f.auth('bob','session')).data.user,request=new Request('https://dragonball.test/');
 assert.equal(recordTopicView(f.env.DB,request,member,id,Date.now()+1800001),3);
 await f.auth('alice','claim-owner',{code:'test-owner-code'});
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 assert.equal((await f.forum(null,null,{view:'topic',id})).status,404);
 assert.equal((await f.forum('alice',null,{view:'topic',id})).data.topic.view_count,3);
});
test('next unread topic stays in the current forum and respects visibility and read positions',async()=>{
  const f=await fixture(),db=f.env.DB;
  await f.register('alice');await f.register('bob');
  const create=async (who,categoryId=1)=>(await f.forum(who,{...topic,categoryId})).data.id;
  const id=await create('alice'),other=await create('alice');
  const next=async (who,params={})=>(await f.forum(who,null,{view:'topic',id,...params})).data.nextUnreadTopicId;
  await create('alice',3);
  await create('bob');
  const hidden=await create('alice');
  db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(hidden).run();
  assert.equal(await next(null),null);
  assert.equal(await next('bob',{after:1}),null);
  assert.equal(await next('bob'),other);
  assert.equal(await next('bob'),other);
  await f.forum('bob',null,{view:'topic',id:other});
  assert.equal(await next('bob'),null);
  await f.forum('alice',{action:'reply',id:other,body:'New reply'});
  assert.equal(await next('bob'),other);
  await f.forum('bob',{action:'markForumRead',id:1});
  assert.equal(await next('bob'),null);
});

test('forum NEW badges follow member reads and the last seven days of visible posts for guests',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('bob');
 const badge=async who=>(await f.forum(who,null,{view:'categories'})).data.categories.find(c=>c.id===1).has_new;
 const id=(await f.forum('alice',topic)).data.id;
 const daysAgo=n=>new Date(Date.now()-n*86400000).toISOString();
 db.prepare('UPDATE forum_topics SET created_at=? WHERE id=?').bind(daysAgo(6),id).run();
 assert.equal(await badge(null),1);
 // A recent edit or moderation timestamp does not make an old post new.
 db.prepare('UPDATE forum_topics SET created_at=? WHERE id=?').bind(daysAgo(8),id).run();
 assert.equal(await badge(null),0);
 assert.equal(await badge('alice'),0);
 assert.equal(await badge('bob'),1);
 await f.forum('bob',null,{view:'topic',id});
 assert.equal(await badge('bob'),0);
 const reply=(await f.forum('alice',{action:'reply',id,body:'One more idea.'})).data.id;
 assert.equal(await badge('alice'),0);
 assert.equal(await badge('bob'),1);
 assert.equal(await badge(null),1);
 db.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(reply).run();
 const hidden=(await f.forum('alice',topic)).data.id;
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(hidden).run();
 assert.equal(await badge('bob'),0);
 assert.equal(await badge(null),0);
});
test('subforum NEW badges agree across the index, section and parent listing',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const categories=async params=>(await f.forum('bob',null,params)).data.categories;
 const index={view:'categories'},parent={view:'list',category:6};
 const child=(await categories(index)).find(c=>c.parent_id===6);
 await f.forum('alice',{...topic,categoryId:child.id});
 const views=[index,{view:'section',id:child.section_id},parent];
 const badges=()=>Promise.all(views.map(async params=>(await categories(params)).find(c=>c.id===child.id).has_new));
 assert.deepEqual(await badges(),[1,1,1]);
 assert.equal((await categories(index)).find(c=>c.id===6).has_new,0);
 await f.forum('bob',{action:'markForumRead',id:child.id});
 assert.deepEqual(await badges(),[0,0,0]);
});
test('mark forum read applies to the account across pages and only to visible topics in that forum',async()=>{
 const f=await fixture(),db=f.env.DB;
 for(const user of ['alice','bob','carol'])await f.register(user);
 const reader=(await f.auth('bob','session')).data.user;
 const id=(await f.forum('alice',topic)).data.id;
 const other=(await f.forum('alice',{...topic,categoryId:2})).data.id;
 const hidden=(await f.forum('alice',topic)).data.id;
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(hidden).run();
 for(let i=0;i<25;i++)db.prepare(`INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at)
   SELECT member_id,category_id,title,body,created_at,updated_at FROM forum_topics WHERE id=?`).bind(id).run();
 for(const topicId of [id,other]){
   await f.forum('bob',{action:'follow',id:topicId,following:true});
   await f.forum('alice',{action:'reply',id:topicId,body:`Hello @[bob](member:${reader.memberId})`});
 }
 const list=async (who,category=1,page=1)=>(await f.forum(who,null,{view:'list',category,page})).data.topics;
 const follows=async ()=>(await f.forum('bob',null,{view:'self'})).data.follows.unread;
 const mark={action:'markForumRead',id:1};
 assert.equal((await f.forum(null,mark)).status,401);
 assert.equal((await f.forum('bob',mark,{},'https://evil.test')).status,403);
 assert.equal((await f.forum('bob',{...mark,id:99999})).status,404);
 assert.equal(await follows(),2);
 assert.ok((await list('bob')).every(t=>t.unread));
 assert.ok((await list('bob',1,2))[0].unread);
 assert.equal((await f.forum('bob',mark)).status,200);
 assert.equal((await f.forum('bob',mark)).status,200);
 assert.ok((await list('bob')).every(t=>!t.unread));
 assert.equal((await list('bob',1,2))[0].unread,0);
 assert.ok((await list('carol')).every(t=>t.unread));
 assert.ok((await list('bob',2))[0].unread);
 assert.equal(await follows(),1);
 assert.equal((await f.forum('bob',null,{view:'alerts'})).data.notifications,2);
 db.prepare('UPDATE forum_topics SET hidden=0 WHERE id=?').bind(hidden).run();
 await f.forum('alice',{action:'reply',id,body:'One more reply'});
 const next=(await f.forum('carol',topic)).data.id;
 const unread=(await f.forum('bob',null,{view:'list',category:1,filter:'unread',page:2})).data;
 assert.equal(unread.total,3);
 assert.equal(unread.page,1);
 assert.deepEqual(unread.topics.map(t=>t.id).sort(),[hidden,id,next].sort());
});
test('topic reads advance only through visible replies served, including accounts without a forum profile',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('bob');
 db.prepare("DELETE FROM forum_members WHERE author='bob'").run();
 const id=(await f.forum('alice',topic)).data.id;
 const unread=async who=>(await f.forum(who,null,{view:'list',category:1})).data.topics[0].unread;
 const read=async args=>(await f.forum('bob',null,{view:'topic',id,...args})).data;
 assert.equal(await unread('alice'),0);
 assert.equal(await unread('bob'),1);
 await read();
 assert.equal(await unread('bob'),0);
 for(let i=1;i<=22;i++)db.prepare(`INSERT INTO forum_replies(topic_id,member_id,body,created_at,hidden)
   SELECT id,member_id,body,created_at,? FROM forum_topics WHERE id=?`).bind(+(i===22),id).run();
 const first=await read();
 assert.equal(first.replies.length,20);
 assert.equal(await unread('bob'),1);
 await read({after:first.replies.at(-1).id});
 await read();
 assert.equal(await unread('bob'),0);
 assert.equal((await f.forum('bob',{action:'markForumRead',id:1})).status,200);
 db.prepare('UPDATE forum_replies SET hidden=0 WHERE topic_id=?').bind(id).run();
 assert.equal(await unread('bob'),1);
 assert.equal((await f.auth('bob','session')).data.user.memberId,null);
});
test('topic rows use the latest visible poster and preserve the original creation date',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const id=(await f.forum('alice',topic)).data.id;
 const original=(await f.forum(null,null,{view:'list'})).data.topics[0];
 assert.equal(original.latest_author,'alice');assert.equal(original.latest_reply_id,null);
 await f.auth('bob','profile',{displayName:'Bob',avatarUrl:'https://example.com/bob.png'});
 await f.forum('bob',{action:'reply',id,body:'Latest reply.'});
 const latest=(await f.forum(null,null,{view:'list'})).data.topics[0];
 assert.equal(latest.latest_author,'Bob');assert.equal(latest.latest_avatar_url,'https://example.com/bob.png');assert.ok(latest.latest_reply_id);
 assert.equal(latest.created_at,original.created_at);assert.equal(latest.author,'alice');
 f.env.DB.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(latest.latest_reply_id).run();
 const hidden=(await f.forum(null,null,{view:'list'})).data.topics[0];
 assert.equal(hidden.latest_author,'alice');assert.equal(hidden.latest_reply_id,null);
});
test('requested login rename preserves identity and credentials and runs only once',async()=>{
 const f=await fixture();await f.register('kaoxt');
 const before=(await f.auth('kaoxt','session')).data.user;
 f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',before.id).run();
 const credentials=f.env.DB.prepare('SELECT * FROM auth_accounts WHERE id=?').bind(before.id).first();
 const post=(await f.forum('kaoxt',topic)).data.id;
 assert.equal(migrateKurtUsername(f.env.DB),'renamed');
 assert.deepEqual({...f.env.DB.prepare('SELECT * FROM auth_accounts WHERE id=?').bind(before.id).first()},{...credentials,username:'Kurt'});
 assert.equal((await f.auth('kaoxt','session')).data.user.id,before.id);
 assert.equal((await f.forum('kaoxt',{action:'topicEdit',id:post,title:'Still my post',body:'Same account.'})).status,200);
 assert.equal((await f.auth('new-session','login',{username:'Kurt',password:'My private password 123!'})).status,200);
 assert.equal((await f.auth('old-name','login',{username:'kaoxt',password:'My private password 123!'})).status,401);
 assert.equal(migrateKurtUsername(f.env.DB),'completed');
});
test('login rename does not affect other identities or take an occupied username',async()=>{
 const f=await fixture();await f.register('kaoxt');await f.register('kurt');
 const account=(await f.auth('kaoxt','session')).data.user;
 f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',account.id).run();
 assert.equal(migrateKurtUsername(f.env.DB),'conflict');
 assert.equal((await f.auth('kaoxt','session')).data.user.username,'kaoxt');
 const other=await fixture();await other.register('kaoxt');
 assert.equal(migrateKurtUsername(other.env.DB),'not-applicable');
 assert.equal((await other.auth('kaoxt','session')).data.user.username,'kaoxt');
});
test('registration requires explicit terms acceptance without changing ordinary sign-in',async()=>{
 const f=await fixture(),credentials={username:'alice',password:'Three tiny paper lanterns'};
 for(const acceptedTerms of [undefined,false,null,'true','on',1,[true],{}]){
  const attempt=await f.auth('alice','register',{...credentials,acceptedTerms});
  assert.equal(attempt.status,400);
  assert.match(attempt.data.error,/accept the terms/i);
  assert.equal(attempt.cookie,null);
 }
 for(const table of ['auth_accounts','auth_sessions','forum_members']){
  assert.equal(f.env.DB.prepare('SELECT count(*) n FROM '+table).first('n'),0);
 }
 assert.equal((await f.auth('alice','register',{...credentials,acceptedTerms:true})).status,201);
 assert.equal((await f.auth('another-device','login',credentials)).status,200);
});
test('accounts: registration, secure cookie, login, no leaked password/recovery, logout',async()=>{
 const f=await fixture();const created=await f.register('alice');assert.match(created.data.recoveryCode,/^[a-f0-9]{64}$/);assert.match(created.cookie,/HttpOnly; SameSite=Lax/);assert.match(created.cookie,/Secure/);
 const self=await f.auth('alice','session');assert.equal(self.data.user.username,'alice');assert.equal(self.data.user.isAdmin,false);assert.ok(self.data.user.memberId);assert.doesNotMatch(JSON.stringify(self),/password|recovery_hash/);
 assert.equal((await f.auth('bob','login',{username:'alice',password:'bad'})).status,401);
 assert.equal((await f.auth('bob','register',{username:'ALICE',password:'My private password 123!',acceptedTerms:true})).status,409);
 const stolen=f.cookies.alice;await f.auth('alice','logout',{});f.cookies.bob=stolen;assert.equal((await f.auth('bob','session')).data.user,null);
 assert.equal((await f.auth('alice','login',{username:'alice',password:'My private password 123!'})).status,200);
});
test('previous login is private, survives logout and changes only on a successful sign-in',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('bob');
 const alice=(await f.auth('alice','session')).data.user,bob=(await f.auth('bob','session')).data.user;
 const first=db.prepare('SELECT created_at FROM auth_sessions WHERE user_id=?').bind(alice.id).first('created_at');
 const login={username:'alice',password:'My private password 123!'};
 assert.equal(await previousLogin(db,alice),null);
 await f.auth('alice','logout',{});
 assert.equal((await f.auth('alice','login',{...login,password:'wrong'})).status,401);
 assert.equal(await previousLogin(db,alice),null);
 assert.equal((await f.auth('alice','login',login)).status,200);
 const expected=new Date(first).toISOString();
 assert.equal(await previousLogin(db,alice),expected);
 assert.equal(await previousLogin(db,bob),null);
 assert.equal(await previousLogin(db,null),null);
 assert.deepEqual((await f.auth('alice','session')).data.user,alice);
 assert.equal((await f.auth('alice','password',{currentPassword:login.password,password:'My replacement password'})).status,200);
 authSchema(db);
 assert.equal(await previousLogin(db,alice),expected,'rotating the session is not a new sign-in');
});
test('login tracking upgrades existing sessions once and preserves the last known login',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('bob');
 const alice=(await f.auth('alice','session')).data.user,bob=(await f.auth('bob','session')).data.user;
 const first=db.prepare('SELECT created_at FROM auth_sessions WHERE user_id=?').bind(alice.id).first('created_at');
 await f.auth('other','login',{username:'alice',password:'My private password 123!'});
 db.prepare('DROP TABLE auth_login_history').run();
 authSchema(db);
 assert.equal(await previousLogin(db,alice),new Date(first).toISOString());
 assert.equal(await previousLogin(db,bob),null);
 await f.auth('alice','logout',{});
 authSchema(db);
 assert.equal(await previousLogin(db,alice),new Date(first).toISOString());
});
test('password recovery rotates code, revokes sessions, requires new password',async()=>{
 const f=await fixture(),r=await f.register('alice');const original=f.cookies.alice;
 assert.equal((await f.auth('bob','recover',{username:'alice',recoveryCode:'bad',password:'My replacement password'})).status,401);
 const recovered=await f.auth('bob','recover',{username:'alice',recoveryCode:r.data.recoveryCode,password:'My replacement password'});assert.equal(recovered.status,200);assert.notEqual(recovered.data.recoveryCode,r.data.recoveryCode);
 f.cookies.alice=original;assert.equal((await f.auth('alice','session')).data.user,null);
 assert.equal((await f.auth('carol','recover',{username:'alice',recoveryCode:r.data.recoveryCode,password:'Third private password'})).status,401);
 assert.equal((await f.auth('alice','login',{username:'alice',password:'My replacement password'})).status,200);
 const other=await f.auth('carol','login',{username:'alice',password:'My replacement password'});assert.equal(other.status,200);
 const changed=await f.auth('alice','password',{currentPassword:'My replacement password',password:'Third private password'});assert.equal(changed.status,200);assert.equal((await f.auth('carol','session')).data.user,null);assert.equal((await f.auth('alice','session')).data.user.username,'alice');
});
test('owner access is token-protected, one-time, and not assigned to first signup',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 assert.equal((await f.forum('alice',null,{view:'admin'})).status,403);
 assert.equal((await f.auth('alice','claim-owner',{code:'wrong'})).status,403);
 assert.equal((await f.auth('alice','claim-owner',{code:'test-owner-code'})).status,200);
 assert.equal((await f.auth('alice','session')).data.user.isAdmin,true);
 assert.equal((await f.auth('bob','claim-owner',{code:'test-owner-code'})).status,409);
 assert.equal((await f.forum('alice',null,{view:'admin'})).status,200);
});
test('CSRF, validation, and persistent brute-force limits',async t=>{
 // Keep all attempts in the same rate-limit window even on slow CI runners.
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T12:05:00Z')});
 const f=await fixture();assert.equal((await f.auth('alice','register',{username:'alice',password:'My private password 123!',acceptedTerms:true},'https://evil.test')).status,403);
 assert.equal((await f.auth('alice','register',{username:'alice',password:'short',acceptedTerms:true})).status,400);
 for(let i=0;i<10;i++)assert.equal((await f.auth('attacker','login',{username:'missing',password:'wrong'})).status,401);
 assert.equal((await f.auth('attacker','login',{username:'missing',password:'wrong'})).status,429);
});
test('posting, replies, likes, follows, profile, mentions and notification ownership',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 assert.equal((await f.forum(null,topic)).status,401);assert.equal((await f.forum('alice',topic,{},'https://evil.test')).status,403);
 const b=(await f.auth('bob','session')).data.user;
 const created=await f.forum('alice',{...topic,body:`Hello @[bob](member:${b.memberId})!`,author:'fake',role:'admin'});assert.equal(created.status,201,JSON.stringify(created));const id=created.data.id;
 const detail=await f.forum(null,null,{view:'topic',id});assert.equal(detail.data.topic.author,'alice');assert.doesNotMatch(JSON.stringify(detail),/password|user_id|recovery/);
 assert.equal((await f.forum('bob',{action:'reply',id,body:'Great deck!'})).status,201);
 assert.equal((await f.forum('bob',{action:'like',kind:'topic',id,liked:true})).status,200);assert.equal((await f.forum('alice',{action:'like',kind:'topic',id,liked:true})).status,403);
 const likedDetail=(await f.forum(null,null,{view:'topic',id})).data;
 assert.equal(likedDetail.topic.likes_received,1);assert.equal(likedDetail.topic.post_count,1);
 assert.equal(likedDetail.replies[0].likes_received,0);assert.equal(likedDetail.replies[0].post_count,1);
 const unliked=await f.forum('bob',{action:'like',kind:'topic',id,liked:false});
 assert.equal(unliked.data.likes_received,0);assert.equal((await f.forum(null,null,{view:'topic',id})).data.topic.likes_received,0);
 await f.forum('bob',{action:'follow',id,following:true});assert.equal((await f.forum('bob',null,{view:'followed'})).data.topics.length,1);
 const notices=await f.forum('bob',null,{view:'notifications'});assert.equal(notices.data.unreadCount,1);assert.match(notices.data.notifications[0].url,/^\/forums\/topic/);assert.equal((await f.forum('alice',null,{view:'notifications'})).data.unreadCount,0);
 await f.auth('bob','profile',{displayName:'Vegeta fan',about:'I play Saiyan decks.',avatarUrl:'https://example.com/avatar.webp'});
 const member=await f.forum(null,null,{view:'member',id:b.memberId});assert.equal(member.data.member.author,'Vegeta fan');assert.equal(member.data.member.reply_count,1);
 assert.equal((await f.auth('bob','profile',{displayName:'Bad avatar',avatarUrl:'javascript:alert(1)'})).status,400);
});
test('in-profile edits keep the existing avatar and reject changes after an account switch',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('bob');
 const alice=(await f.auth('alice','session')).data.user;
 const avatarUrl='https://example.com/portrait.webp';
 const changes={expectedMemberId:alice.memberId,displayName:'Alice Plays',about:'I play Red.'};
 assert.equal((await f.auth('alice','profile',changes)).status,200);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM account_avatars').first('n'),0);
 assert.equal((await f.auth('alice','profile',{displayName:'Alice',avatarUrl})).status,200);
 assert.equal((await f.auth('alice','profile',changes)).status,200);
 const profile=(await f.forum(null,null,{view:'member',id:alice.memberId,content:'recent'})).data.member;
 assert.deepEqual([profile.author,profile.about,profile.avatar_url],[changes.displayName,changes.about,avatarUrl]);
 assert.equal((await f.auth('bob','profile',{...changes,avatarUrl})).status,409);
 const bob=(await f.auth('bob','session')).data.user;
 assert.deepEqual([bob.displayName,bob.about,bob.avatarUrl],['bob','','']);
 assert.equal((await f.auth('alice','profile',{displayName:'Alice',avatarUrl:''})).status,200);
 assert.equal((await f.auth('alice','session')).data.user.avatarUrl,'');
});
test('profiles show only published forum activity, even to the author and administrators',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('bob');
 await f.auth('bob','claim-owner',{code:'test-owner-code'});
 await f.auth('bob','profile',{displayName:'Dragon fan'});
 const {memberId}= (await f.auth('alice','session')).data.user;
 const mine=(await f.forum('alice',topic)).data.id;
 const other=(await f.forum('bob',{...topic,title:'Another deck',categoryId:2})).data.id;
 const hidden=(await f.forum('alice',{...topic,title:'Private topic'})).data.id;
 const sent=(await f.forum('alice',{action:'reply',id:other,body:'Great deck!'})).data.id;
 const removed=(await f.forum('alice',{action:'reply',id:other,body:'Private reply'})).data.id;
 await f.forum('alice',{action:'reply',id:hidden,body:'Private parent'});
 await f.forum('bob',{action:'reply',id:other,body:'Another reply'});
 await f.forum('bob',{action:'messageSend',member:memberId,body:'Private message'});
 for(const id of [sent,removed])await f.forum('bob',{action:'like',kind:'reply',id,liked:true});
 db.prepare("UPDATE forum_topics SET hidden=1 WHERE id=?").bind(hidden).run();
 db.prepare("UPDATE forum_replies SET hidden=1 WHERE id=?").bind(removed).run();
 db.prepare("UPDATE forum_topics SET created_at='2026-01-01',updated_at='2026-12-31' WHERE id=?").bind(mine).run();
 db.prepare("UPDATE forum_replies SET created_at='2026-02-01' WHERE id=?").bind(sent).run();
 const params={view:'member',id:memberId};
 for(const viewer of [null,'alice','bob']){
   const {status,data}=await f.forum(viewer,null,{...params,content:'all'});
   assert.equal(status,200);
   const {member,activity,total}=data;
   assert.deepEqual([member.topic_count,member.reply_count,member.likes_received,total],[1,1,1,2]);
   assert.equal(member.last_post_at,'2026-02-01');
   assert.deepEqual(activity.map(p=>[p.kind,p.id,p.topic_id,p.like_count]),[['reply',sent,other,1],['topic',mine,mine,0]]);
   assert.deepEqual(activity[0],{kind:'reply',id:sent,topic_id:other,title:'Another deck',category_id:2,category_name:'Decks & Strategies',
     topic_author:'Dragon fan',created_at:'2026-02-01',body:'Great deck!',reply_count:2,like_count:1});
   assert.doesNotMatch(JSON.stringify(data),/Private|password|token_hash|user_id|banned|edited_at/);
 }
 const topics=(await f.forum(null,null,{...params,content:'topics'})).data;
 assert.equal(topics.total,1);
 assert.equal(topics.member.last_post_at,'2026-02-01');
 assert.equal(topics.activity[0].body,topic.body);
 const legacy=(await f.forum(null,null,params)).data;
 assert.deepEqual(legacy.topics.map(t=>t.id),[mine]);
 assert.equal(legacy.activity.length,2);
 assert.equal((await f.forum(null,null,{...params,content:'private'})).status,400);
 assert.equal((await f.forum(null,null,{...params,id:'unknown'})).status,404);
});

test('rank dates count only published topics and replies, including the first and last thresholds',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');await f.register('owner');
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 const id=(await f.auth('alice','session')).data.user.memberId;
 const at=n=>new Date(Date.UTC(2026,0,1,0,0,n)).toISOString();
 db.prepare('UPDATE forum_members SET created_at=? WHERE id=?').bind(at(0),id).run();
 const thread=(await f.forum('alice',topic)).data.id;
 const hidden=(await f.forum('alice',{...topic,title:'Hidden topic'})).data.id;
 db.prepare('UPDATE forum_topics SET created_at=?,hidden=(id=?)').bind(at(1),hidden).run();
 const insert=db.prepare('INSERT INTO forum_replies(topic_id,member_id,body,created_at,hidden) VALUES(?,?,?,?,?)');
 insert.bind(hidden,id,'Hidden parent',at(1),0).run();
 insert.bind(thread,id,'Removed reply',at(1),1).run();
 const add=(first,last)=>{
   for(let n=first;n<=last;n++)insert.bind(thread,id,'Public reply',at(n),0).run();
 };
 const ranks=async who=>{
   const {status,data}=await f.forum(who,null,{view:'member',id,content:'ranks'});
   assert.equal(status,200);
   assert.equal(data.activity,undefined);
   assert.equal(data.topics,undefined);
   return data;
 };
 add(2,49);
 assert.deepEqual((await ranks('alice')).rankDates,[at(0)]);
 add(50,50);
 const first=await ranks(null);
 assert.deepEqual([first.member.topic_count,first.member.reply_count],[1,49]);
 assert.deepEqual(first.rankDates,[at(0),at(50)]);
 add(51,1049);
 const milestones=[50,150,250,350,450,550,650,750,850,950,1050];
 assert.deepEqual((await ranks('owner')).rankDates,[at(0),...milestones.slice(0,-1).map(at)]);
 add(1050,1051);
 assert.deepEqual((await ranks('alice')).rankDates,[at(0),...milestones.map(at)]);
 db.prepare('UPDATE forum_replies SET hidden=1 WHERE created_at=?').bind(at(2)).run();
 assert.deepEqual((await ranks('owner')).rankDates,[at(0),...milestones.map(n=>at(n+1))]);
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(thread).run();
 assert.deepEqual((await ranks(null)).rankDates,[at(0)]);
});

test('recent profile visitors are authenticated, explicitly recorded, private and limited to five distinct members',async t=>{
 const f=await fixture(),db=f.env.DB,ids={};
 for(const name of ['alice','bob','carol','dave','emma','frank','grace']){
   await f.register(name);
   ids[name]=(await f.auth(name,'session')).data.user.memberId;
 }
 await f.auth('grace','claim-owner',{code:'test-owner-code'});
 const profile=async who=>(await f.forum(who,null,{view:'member',id:ids.alice,content:'recent'})).data;
 const visit=(who,extra={},origin)=>f.forum(who,{action:'profileVisit',id:ids.alice,expectedMemberId:ids[who],...extra},{},origin);
 await profile('bob');
 assert.equal((await visit(null)).status,401);
 assert.equal((await visit('bob',{},'https://evil.test')).status,403);
 assert.equal((await visit('bob',{expectedMemberId:ids.dave})).status,409);
 assert.equal((await visit('alice')).status,200);
 const initial=await profile('alice');
 assert.equal(initial.visitorsEnabled,true);
 assert.deepEqual(initial.recentVisitors,[]);
 const now=Date.now();
 t.mock.timers.enable({apis:['Date'],now});
 assert.deepEqual((await visit('bob',{visitorId:ids.dave,visited_at:'2000-01-01'})).data,{ok:true});
 const avatarUrl='https://example.com/avatar.png';
 await f.auth('bob','profile',{displayName:'Dragon fan',avatarUrl});
 assert.deepEqual((await profile('alice')).recentVisitors,[{
   member_id:ids.bob,author:'Dragon fan',avatar_url:avatarUrl,avatar_color:'#842a40',visited_at:new Date(now).toISOString()
 }]);
 for(const viewer of [null,'bob','grace']){
   const data=await profile(viewer);
   assert.equal(data.visitorsEnabled,undefined);
   assert.equal(data.recentVisitors,undefined);
   assert.doesNotMatch(JSON.stringify(data),/Dragon fan|visited_at|visitors_enabled/);
 }
 // Tied timestamps must still reflect arrival order, including return visits.
 for(const name of ['carol','dave','emma','frank','grace'])assert.equal((await visit(name)).status,200);
 const recent=async()=>(await profile('alice')).recentVisitors.map(v=>v.member_id);
 assert.deepEqual(await recent(),[ids.grace,ids.frank,ids.emma,ids.dave,ids.carol]);
 await visit('emma');
 assert.deepEqual(await recent(),[ids.emma,ids.grace,ids.frank,ids.dave,ids.carol]);
 t.mock.timers.tick(1000);
 await visit('bob');
 assert.deepEqual(await recent(),[ids.bob,ids.emma,ids.grace,ids.frank,ids.dave]);
 assert.equal((await profile('alice')).recentVisitors[0].visited_at,new Date(now+1000).toISOString());
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_profile_visits').first('n'),5);
});

test('profile visitor opt-out, bans and account or profile removal clear both directions',async()=>{
 const f=await fixture(),db=f.env.DB,ids={};
 for(const name of ['alice','bob','owner']){
   await f.register(name);
   ids[name]=(await f.auth(name,'session')).data.user.memberId;
 }
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 const visit=(who,target)=>f.forum(who,{action:'profileVisit',id:ids[target],expectedMemberId:ids[who]});
 const both=async()=>{
   for(const [who,target] of [['alice','bob'],['bob','alice']])
     assert.deepEqual((await visit(who,target)).data,{ok:true});
 };
 const count=()=>db.prepare('SELECT COUNT(*) AS n FROM forum_profile_visits').first('n');
 const profile=async who=>(await f.forum(who,null,{view:'member',id:ids.alice,content:'recent'})).data;
 const toggle=(enabled,who='alice')=>f.forum(who,{action:'profileVisitors',enabled,expectedMemberId:ids.alice});
 await both();
 assert.equal((await toggle(false,'owner')).status,409);
 assert.equal((await toggle('false')).status,400);
 assert.equal(count(),2);
 assert.equal((await toggle(false)).status,200);
 assert.equal(count(),0);
 assert.equal((await profile('alice')).visitorsEnabled,false);
 assert.deepEqual((await profile('alice')).recentVisitors,[]);
 assert.equal((await profile('bob')).visitorsEnabled,undefined);
 await both();
 assert.equal((await toggle(true)).status,200);
 assert.equal((await profile('alice')).visitorsEnabled,true);
 assert.equal(count(),0);
 await both();
 assert.equal(count(),2);
 const ban=banned=>f.forum('owner',{action:'memberModerate',id:ids.bob,banned,clearAbout:false});
 assert.equal((await ban(true)).status,200);
 assert.equal(count(),0);
 assert.equal((await visit('bob','alice')).status,403);
 assert.deepEqual((await visit('alice','bob')).data,{ok:true});
 assert.equal((await ban(false)).status,200);
 assert.equal(count(),0);
 await both();
 assert.equal(count(),2);
 await f.auth('bob','logout',{});
 db.prepare("DELETE FROM auth_accounts WHERE username='bob'").run();
 assert.equal(count(),0);
 await visit('alice','bob');
 assert.equal(count(),0,'orphaned profiles cannot collect visits');
 await visit('owner','alice');
 await visit('alice','owner');
 assert.equal(count(),2);
 db.prepare('DELETE FROM forum_members WHERE id=?').bind(ids.alice).run();
 assert.equal(count(),0);
 assert.equal((await visit('alice','owner')).status,409);
 assert.equal((await f.auth('alice','session')).data.user.memberId,null);
});

test('member activity previews five results and pages tied times without duplicates or missing posts',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');
 const id=(await f.auth('alice','session')).data.user.memberId;
 const profile=async(content,page=1)=>(await f.forum(null,null,{view:'member',id,content,page})).data;
 const empty=await profile('all');
 assert.equal(empty.member.last_post_at,null);
 assert.deepEqual(empty.activity,[]);
 assert.deepEqual([empty.total,empty.totalPages,empty.page,empty.hasMore],[0,1,1,false]);
 const thread=(await f.forum('alice',topic)).data.id;
 for(let i=1;i<=21;i++)db.prepare(`INSERT INTO forum_replies(topic_id,member_id,body,created_at)
   SELECT id,member_id,?,created_at FROM forum_topics WHERE id=?`).bind('Reply '+i,thread).run();
 const overview=await profile('recent');
 assert.equal(overview.topics,undefined);
 assert.equal(overview.total,22);
 assert.deepEqual(overview.activity.map(p=>p.body),['Reply 21','Reply 20','Reply 19','Reply 18','Reply 17']);
 const first=await profile('replies'),last=await profile('replies',999);
 assert.deepEqual([first.total,first.page,first.totalPages,first.pageSize,first.hasMore],[21,1,2,20,true]);
 assert.deepEqual([last.page,last.hasMore],[2,false]);
 assert.deepEqual([...first.activity,...last.activity].map(p=>p.body),Array.from({length:21},(_,i)=>'Reply '+(21-i)));
 assert.deepEqual((await profile('all',2)).activity.map(p=>p.body),['Reply 1',topic.body]);
});

test('forum profiles read current online state without exposing or recording site visit history',async()=>{
 const f=await fixture(),visitors=new Map();
 await f.register('alice');
 const id=(await f.auth('alice','session')).data.user.memberId;
 const profile=async()=>{
   const request=new Request('https://dragonball.test/api/forum?view=member&content=recent&id='+id);
   const data=await (await onRequestGet({env:f.env,visitors,request})).json();
   assert.doesNotMatch(JSON.stringify(data),/token_hash|session|last_visit|last_seen|password|user_id/);
   return data.member.online;
 };
 const visit=async()=>arenaChatRequest(new Request('https://dragonball.test/api/arena-lobby?presence=1',{headers:{Cookie:f.cookies.alice}}),f.env,visitors);
 assert.equal(await profile(),false);
 assert.equal((await visit()).status,204);
 assert.equal(await profile(),true);
 for(const key of visitors.keys())visitors.set(key,0);
 assert.equal(await profile(),false);
 await visit();
 f.env.DB.prepare('UPDATE forum_members SET banned=1').run();
 assert.equal(await profile(),false);
 f.env.DB.prepare('UPDATE forum_members SET banned=0').run();
 assert.equal(await profile(),true);
 await f.auth('alice','logout',{});
 assert.equal(await profile(),false);
});

test('edit notes show the actual editor after save and reload, including News comments',async()=>{
 const f=await fixture(),db=f.env.DB;
 for(const who of ['owner','helper','author'])await f.register(who);
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 db.prepare("UPDATE auth_accounts SET role='moderator' WHERE username='helper'").run();
 await f.auth('author','profile',{displayName:'Topic Starter'});
 await f.auth('helper','profile',{displayName:'Bonaparte'});
 const helper=(await f.auth('helper','session')).data.user;
 const id=(await f.forum('author',topic)).data.id;
 const news=(await f.forum('owner',{...topic,categoryId:4})).data.id;
 const respond=async id=>(await f.forum('author',{action:'reply',id,body:'First reply'})).data.id;
 const reply=await respond(id),comment=await respond(news);
 const read=async(view,id)=>(await f.forum(null,null,{view,id})).data;
 const posts=async()=>{
   const thread=await read('topic',id),article=await read('newsTopic',news);
   return [thread.topic,thread.replies[0],article.replies[0]];
 };
 const edits=[{action:'topicEdit',id,title:'Corrected title'},{action:'replyEdit',id:reply},{action:'replyEdit',id:comment}];
 const noEditorIds=data=>{
   const json=JSON.stringify(data);
   assert.doesNotMatch(json,/editor_id|edited_by_id/);
   assert.ok(!json.includes(helper.memberId)&&!json.includes(helper.id));
 };
 for(const [who,name] of [['author','Topic Starter'],['helper','Bonaparte']]){
   const saved=[];
   for(const edit of edits){
     const {status,data}=await f.forum(who,{...edit,body:'Edited by '+who,editor_id:'forged',edited_by:'Spoofed'});
     assert.equal(status,200);
     assert.equal(data.edited_by,name);
     assert.ok(Date.parse(data.edited_at));
     noEditorIds(data);
     saved.push(data.edited_at);
   }
   const current=await posts();
   noEditorIds(current);
   assert.deepEqual(current.map(post=>post.edited_at),saved);
   for(const post of current){
     assert.equal(post.author,'Topic Starter');
     assert.equal(post.edited_by,name);
   }
 }
 await f.auth('helper','profile',{displayName:'Updated Name'});
 for(const post of await posts())assert.equal(post.edited_by,'Updated Name');
 await f.forum('author',{action:'follow',id,following:true});
 for(const view of ['list','news','followed']){
   const {data}=await f.forum(view==='followed'?'author':null,null,{view});
   assert.ok((data.articles||data.topics).length);
   noEditorIds(data);
   assert.doesNotMatch(JSON.stringify(data),/edited_by|Updated Name/);
 }
 const move={action:'topicModerate',id,pinned:false,locked:false,hidden:false,categoryId:4};
 assert.equal((await f.forum('owner',move)).status,200);
 assert.equal((await read('newsTopic',id)).topic.edited_by,null);
 const announcement=await f.forum('owner',{...edits[0],id:news,body:'Updated News'});
 assert.equal(announcement.data.edit_hidden,1);
 assert.equal(announcement.data.edited_by,null);
 assert.equal((await read('newsTopic',news)).topic.edited_by,null);
 db.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(helper.memberId).run();
 assert.equal((await read('newsTopic',news)).replies[0].edited_by,null);
});

test('legacy edit timestamps survive the editor migration without guessing who edited',async()=>{
 const backing=storage(),db=database(backing);
 authSchema(db);
 await forumDb({DB:db});
 for(const table of ['forum_topics','forum_replies'])db.prepare(`ALTER TABLE ${table} DROP COLUMN editor_id`).run();
 db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('user','account','Original','2026-01-01')").run();
 db.prepare(`INSERT INTO forum_topics(id,member_id,category_id,title,body,created_at,updated_at,edited_at)
   VALUES(1,'user',1,'Discussion','Post','2026-01-01','2026-01-01','2026-01-02')`).run();
 db.prepare(`INSERT INTO forum_replies(topic_id,member_id,body,created_at,edited_at)
   VALUES(1,'user','Reply','2026-01-01','2026-01-03')`).run();
 for(let restart=0;restart<2;restart++){
   const request=new Request('https://dragonball.test/api/forum?view=topic&id=1');
   const {topic,replies}=await (await onRequestGet({env:{DB:database(backing)},request})).json();
   assert.deepEqual([topic.edited_at,replies[0].edited_at],['2026-01-02','2026-01-03']);
   assert.deepEqual([topic.edited_by,replies[0].edited_by],[null,null]);
 }
});

test('only authorized staff edits can hide the note and the next normal edit restores it',async()=>{
 const f=await fixture();
 for(const who of ['owner','helper','author'])await f.register(who);
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 f.env.DB.prepare("UPDATE auth_accounts SET role='moderator' WHERE username='helper'").run();
 const id=(await f.forum('author',topic)).data.id;
 const replyId=(await f.forum('helper',{action:'reply',id,body:'First reply'})).data.id;
 const edit={action:'topicEdit',id,title:'Title correction',body:'Corrected text',hideEdit:true};
 const replyEdit={action:'replyEdit',id:replyId,body:'A corrected reply',hideEdit:true};
 assert.equal((await f.forum('author',edit)).status,403);
 assert.equal((await f.forum('helper',{...edit,hideEdit:false})).data.edited_by,'helper');
 assert.equal((await f.forum('helper',edit)).data.edited_by,null);
 assert.equal((await f.forum('owner',edit)).status,200);
 assert.equal((await f.forum('helper',replyEdit)).status,200);
 const detail=async who=>(await f.forum(who,null,{view:'topic',id})).data;
 const {topic:post,replies,isStaff}=await detail('helper');
 assert.equal(isStaff,true);
 assert.equal((await detail('author')).isStaff,false);
 for(const item of [post,replies[0]]){
   assert.equal(item.edit_hidden,1);
   assert.equal(item.edited_by,null);
   assert.ok(Date.parse(item.edited_at));
 }
 const guest=await detail(null);
 assert.equal(guest.topic.edited_by,null);
 assert.equal(guest.replies[0].edited_by,null);
 assert.equal((await f.forum('author',{...edit,hideEdit:false})).status,200);
 assert.equal((await detail(null)).topic.edit_hidden,0);
 assert.equal((await detail(null)).topic.edited_by,'author');
 f.env.DB.prepare("UPDATE forum_members SET banned=1 WHERE author='helper'").run();
 assert.equal((await detail('helper')).isStaff,false);
 assert.equal((await f.forum('helper',replyEdit)).status,403);
});

test('moderators can edit visible discussions and replies beyond the author window, with news and hidden posts protected',async()=>{
 const f=await fixture(),db=f.env.DB;
 for(const who of ['owner','helper','author'])await f.register(who);
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 db.prepare("UPDATE auth_accounts SET role='moderator' WHERE username='helper'").run();
 const id=(await f.forum('author',topic)).data.id;
 const replyId=(await f.forum('author',{action:'reply',id,body:'Additional information'})).data.id;
 db.prepare("UPDATE forum_topics SET created_at='2020-01-01T00:00:00.000Z' WHERE id=?").bind(id).run();
 db.prepare("UPDATE forum_replies SET created_at='2020-01-01T00:00:00.000Z' WHERE id=?").bind(replyId).run();
 const view=async(who,key=id)=>(await f.forum(who,null,{view:'topic',id:key})).data;
 const edit={action:'topicEdit',id,title:'Staff update',body:'Updated text'};
 const fix={action:'replyEdit',id:replyId,body:'Updated reply'};
 for(const [who,allowed] of [['author',false],['helper',true],['owner',true]]){
  const {topic:post,replies}=await view(who);
  assert.equal(post.can_edit,allowed);
  assert.equal(replies[0].can_edit,allowed);
  for(const data of [edit,fix])assert.equal((await f.forum(who,data)).status,allowed?200:403);
 }
 const updated=await view(null);
 assert.equal(updated.topic.title,edit.title);
 assert.equal(updated.topic.body,edit.body);
 assert.equal(updated.replies[0].body,fix.body);
 assert.equal(updated.replies[0].author,'author');
 assert.equal((await f.forum('helper',{action:'topicDelete',id})).status,403);
 assert.equal((await f.forum('helper',{...edit,releaseUrl:''})).status,403);
 const news=(await f.forum('owner',{...topic,categoryId:4})).data.id;
 assert.equal((await view('helper',news)).topic.can_edit,false);
 assert.equal((await f.forum('helper',{...edit,id:news})).status,403);
 assert.equal((await f.forum('owner',{...edit,id:news})).status,200);
 db.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(replyId).run();
 assert.equal((await f.forum('helper',fix)).status,403);
 assert.equal((await f.forum('owner',fix)).status,200);
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 assert.equal((await f.forum('helper',edit)).status,403);
 assert.equal((await f.forum('helper',fix)).status,404);
 assert.equal((await f.forum('owner',edit)).status,200);
 db.prepare('UPDATE forum_topics SET hidden=0 WHERE id=?').bind(id).run();
 db.prepare("UPDATE forum_members SET banned=1 WHERE author='helper'").run();
 assert.equal((await view('helper')).topic.can_edit,false);
 assert.equal((await f.forum('helper',edit)).status,403);
});

test('member ownership, 24-hour editing, admin-only delete, moderation and locked replies',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');await f.register('owner');await f.auth('owner','claim-owner',{code:'test-owner-code'});
 assert.equal((await f.forum('alice',{...topic,categoryId:4})).status,403);
 const id=(await f.forum('alice',topic)).data.id;
 const edit={action:'topicEdit',id,title:'Updated deck title',body:'Updated explanation'};
 assert.equal((await f.forum('bob',edit)).status,403);assert.equal((await f.forum('alice',edit)).status,200);
 f.env.DB.prepare('UPDATE forum_topics SET created_at=? WHERE id=?').bind(new Date(Date.now()-90000000).toISOString(),id).run();assert.equal((await f.forum('alice',edit)).status,403);assert.equal((await f.forum('owner',edit)).status,200);
 assert.equal((await f.forum('alice',{action:'topicDelete',id})).status,403);
 const mod={action:'topicModerate',id,categoryId:1,pinned:true,locked:true,hidden:false};assert.equal((await f.forum('owner',mod)).status,200);assert.equal((await f.forum('bob',{action:'reply',id,body:'Blocked'})).status,409);
 await f.forum('owner',{...mod,hidden:true});assert.equal((await f.forum(null,null,{view:'topic',id})).status,404);
 assert.equal((await f.forum('owner',{action:'topicDelete',id})).status,200);
});
test('SQL batch rollback and 25-topic pagination',async()=>{
 const f=await fixture();await f.register('alice');const m=(await f.auth('alice','session')).data.user.memberId;
 assert.throws(()=>f.env.DB.batch([f.env.DB.prepare("INSERT INTO auth_settings(key,value) VALUES('rollback','yes')"),f.env.DB.prepare('INSERT INTO nonexistent_table VALUES(1)')]));assert.equal(f.env.DB.prepare("SELECT value FROM auth_settings WHERE key='rollback'").first(),null);
 for(let i=0;i<26;i++)f.env.DB.prepare('INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at) VALUES(?,1,?,?,?,?)').bind(m,'Topic '+i,'A body',new Date().toISOString(),new Date().toISOString()).run();
 assert.equal((await f.forum(null,null,{view:'list'})).data.topics.length,25);assert.equal((await f.forum(null,null,{view:'list',page:2})).data.topics.length,1);
});

test('Turnstile registration: config privacy, fail-closed verification, hostname/action, replay and outage',async t=>{
 const f=await fixture();
 assert.deepEqual((await f.auth('guest','config')).data.turnstile,{required:false,ready:false,siteKey:''});
 f.env.TURNSTILE_SITE_KEY='public-site-key';
 const registration={username:'protected',password:'A private registration password',acceptedTerms:true};
 assert.equal((await f.auth('partial','register',registration)).status,503);
 f.env.TURNSTILE_SECRET_KEY='private-server-key';
 const config=await f.auth('guest','config');assert.deepEqual(config.data.turnstile,{required:true,ready:true,siteKey:'public-site-key'});assert.doesNotMatch(JSON.stringify(config),/private-server-key/);
 let calls=0,result={success:true,hostname:'dragonball.test',action:'register'};
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls++;assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  const data=JSON.parse(options.body);assert.equal(data.secret,'private-server-key');assert.equal(data.response,'challenge-token');assert.ok(options.signal);
  return Response.json(result);
 });
 assert.equal((await f.auth('missing','register',registration)).status,400);
 assert.equal((await f.auth('oversize','register',{...registration,'cf-turnstile-response':'a'.repeat(2049)})).status,400);assert.equal(calls,0);
 const verified={...registration,'cf-turnstile-response':'challenge-token'};
 const declined=await f.auth('declined','register',{...verified,acceptedTerms:false});
 assert.match(declined.data.error,/accept the terms/i);
 assert.equal(calls,0);
 result={success:false,'error-codes':['timeout-or-duplicate']};assert.equal((await f.auth('invalid','register',verified)).status,400);
 result={success:true,hostname:'evil.test',action:'register'};assert.equal((await f.auth('wronghost','register',verified)).status,400);
 result={success:true,hostname:'dragonball.test',action:'login'};assert.equal((await f.auth('wrongaction','register',verified)).status,400);
 assert.equal(f.env.DB.prepare('SELECT count(*) AS n FROM auth_accounts').first().n,0);
 result={success:true,hostname:'dragonball.test',action:'register'};assert.equal((await f.auth('valid','register',verified)).status,201);
 result={success:false,'error-codes':['timeout-or-duplicate']};assert.equal((await f.auth('replay','register',{...verified,username:'replayed'})).status,400);
 t.mock.method(globalThis,'fetch',async()=>{throw Error('network down');});
 assert.equal((await f.auth('outage','register',{...verified,username:'outage'})).status,503);
 assert.equal(f.env.DB.prepare('SELECT count(*) AS n FROM auth_accounts').first().n,1);
 assert.equal((await f.auth('valid','login',{username:'protected',password:registration.password})).status,400);
});

test('profile covers are owner-only writes, publicly readable and replaced atomically',async()=>{
 const f=await fixture(),db=f.env.DB,origin='https://dragonball.test';
 await f.register('alice');await f.register('bob');
 const alice=(await f.auth('alice','session')).data.user.memberId;
 const bob=(await f.auth('bob','session')).data.user.memberId;
 // A JPEG frame header and scan for testing the bounds of the crop.
 const jpeg=Buffer.from('ffd8ffe000040001ffc0001108021c070803012200021101031101ffda000c03010002110311003f00aaffd9','hex');
 const call=(who,id,body=jpeg,headers={})=>{
   const remove=body===null;
   const path=remove?'/api/auth/cover-remove':'/api/auth/cover';
   return coverRequest(new Request(origin+path+(id?'?member='+id:''),{method:'POST',
     headers:{Cookie:f.cookies[who]||'',Origin:origin,'Content-Type':remove?'application/json':'image/jpeg',...headers},
     body:remove?'{}':body}),f.env);
 };
 const profile=async id=>(await f.forum(null,null,{view:'member',id})).data.member;
 const read=(url,method='GET')=>coverRequest(new Request(origin+url,{method}),f.env);
 assert.equal((await profile(alice)).cover_url,'');
 assert.equal((await call(null,alice)).status,401);
 assert.equal((await call('alice',alice,jpeg,{Origin:'https://evil.test'})).status,403);
 assert.equal((await call('alice',null)).status,409);
 assert.equal((await call('bob',alice)).status,409);
 assert.equal((await call('alice',alice,jpeg,{'Content-Type':'image/svg+xml'})).status,415);
 const {coverUrl}=await (await call('alice',alice)).json();
 assert.match(coverUrl,/^\/api\/covers\/[a-f0-9-]{36}$/);
 const image=await read(coverUrl);
 assert.equal(image.headers.get('Content-Type'),'image/jpeg');
 assert.equal(image.headers.get('X-Content-Type-Options'),'nosniff');
 assert.match(image.headers.get('Content-Security-Policy'),/sandbox/);
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),jpeg);
 const head=await read(coverUrl,'HEAD');
 assert.equal(head.body,null);assert.equal(head.headers.get('Content-Length'),String(jpeg.length));
 assert.equal((await read(coverUrl+'/other')).status,404);
 assert.equal((await call('bob',alice,null)).status,409);
 assert.equal((await call('bob',bob,null)).status,200);
 assert.equal((await profile(bob)).cover_url,'');
 assert.equal((await call('alice',alice,jpeg,{'Content-Length':String(COVER_LIMIT+1)})).status,413);
 assert.equal((await call('alice',alice,Buffer.alloc(COVER_LIMIT+1))).status,413);
 const wrongSize=Buffer.from(jpeg);wrongSize[16]--;
 for(const bad of [wrongSize,jpeg.subarray(0,-2),Buffer.from('<svg/>'),Buffer.from('ffd8ffe0ffffffd9','hex')])
   assert.equal((await call('alice',alice,bad)).status,400);
 assert.equal((await profile(alice)).cover_url,coverUrl);
 const replacement=(await (await call('alice',alice)).json()).coverUrl;
 assert.notEqual(replacement,coverUrl);
 assert.equal((await read(coverUrl)).status,404);
 assert.equal((await profile(alice)).cover_url,replacement);
 assert.equal(db.prepare('SELECT count(*) AS n FROM forum_covers').first('n'),1);
 db.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(alice).run();
 assert.equal((await call('alice',alice)).status,403);
 assert.equal((await call('alice',alice,null)).status,403);
 db.prepare('UPDATE forum_members SET banned=0 WHERE id=?').bind(alice).run();
 assert.equal((await (await call('alice',alice,null)).json()).coverUrl,'');
 assert.equal((await profile(alice)).cover_url,'');
 assert.equal((await read(replacement)).status,404);
 assert.equal(db.prepare('SELECT count(*) AS n FROM forum_covers').first('n'),0);
});
test('avatar uploads enforce size, ownership and origin and appear in profiles',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=','base64');
 const upload=(who,bytes=png,origin='https://dragonball.test')=>avatarRequest(new Request('https://dragonball.test/api/auth/avatar',{method:'POST',headers:{Origin:origin,Cookie:f.cookies[who]||'','Content-Type':'image/png'},body:bytes}),f.env);
 assert.equal((await upload(null)).status,401);
 assert.equal((await upload('alice',png,'https://evil.test')).status,403);
 assert.equal((await upload('alice',Buffer.from('<svg onload="alert(1)"/>'))).status,400);
 assert.equal((await upload('alice',Buffer.alloc(AVATAR_LIMIT+1))).status,413);
 const response=await upload('alice');assert.equal(response.status,200);const {avatarUrl}=await response.json();
 const image=await avatarRequest(new Request('https://dragonball.test'+avatarUrl),f.env);
 assert.equal(image.headers.get('Content-Type'),'image/png');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
 assert.equal((await f.auth('alice','session')).data.user.avatarUrl,avatarUrl);
 const id=(await f.forum('alice',topic)).data.id;
 const guest=(await f.forum(null,null,{view:'topic',id})).data;
 assert.equal(guest.topic.avatar_url,avatarUrl);
 assert.equal(guest.replyAuthor,null);
 assert.equal((await f.forum('alice',null,{view:'topic',id})).data.replyAuthor.avatar_url,avatarUrl);
 const bob=(await f.auth('bob','session')).data.user;
 assert.deepEqual((await f.forum('bob',null,{view:'topic',id})).data.replyAuthor,{author:bob.displayName,avatar_url:bob.avatarUrl});
 await f.auth('alice','profile',{displayName:'Alice',about:'Hello',avatarUrl:''});
 assert.equal((await f.auth('alice','session')).data.user.avatarUrl,avatarUrl);
 const member=(await f.auth('alice','session')).data.user.memberId;
 f.env.DB.prepare("UPDATE forum_members SET avatar_url='https://example.com/old.png' WHERE id=?").bind(member).run();
 const remove=(who,query='')=>avatarRequest(new Request('https://dragonball.test/api/auth/avatar-remove'+query,{method:'POST',headers:{Origin:'https://dragonball.test',Cookie:f.cookies[who]}}),f.env);
 await remove('bob');assert.equal((await f.auth('alice','session')).data.user.avatarUrl,avatarUrl);
 const headers={Origin:'https://dragonball.test',Cookie:f.cookies.alice};
 const save=id=>avatarRequest(new Request('https://dragonball.test/api/auth/avatar?member='+id,{method:'POST',headers,body:png}),f.env);
 assert.equal((await save(bob.memberId)).status,409);
 assert.equal((await remove('alice','?member='+bob.memberId)).status,409);
 assert.equal((await f.auth('alice','session')).data.user.avatarUrl,avatarUrl);
 assert.equal((await remove('alice','?member='+member)).status,200);
 assert.equal((await f.auth('alice','session')).data.user.avatarUrl,'');
 assert.equal((await f.forum(null,null,{view:'member',id:member})).data.member.avatar_url,'');
 assert.equal((await avatarRequest(new Request('https://dragonball.test'+avatarUrl),f.env)).status,404);
 assert.equal((await save(member)).status,200);
});

test('account decks are private, persistent, origin-checked and versioned',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const call=async(who,data,origin='https://dragonball.test')=>{const r=await decksRequest(new Request('https://dragonball.test/api/decks',{method:data?'POST':'GET',headers:{Cookie:f.cookies[who]||'',Origin:origin,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),f.env);return {status:r.status,data:await r.json()};};
 assert.equal((await call(null)).status,401);
 const first=(await call('alice')).data;assert.equal(first.version,0);
 const deck={id:'test-deck',name:'My deck',tokui:'Black',personalities:[null,null,null,null,null],cards:[],senseiDeck:[],mastery:null,sensei:null};
 const {catalog}=await import('../public/cards/catalog.js');
 const mastery=catalog.find(c=>c.type==='Mastery'&&c.style==='Black');
 deck.mastery={id:mastery.id,name:mastery.name,type:mastery.type};
 deck.coverCardId=mastery.id;deck.createdAt='2026-12-04T12:00:00.000Z';deck.updatedAt=deck.createdAt;
 const payload={userId:first.userId,version:0,data:{decks:[deck],active:deck.id}};
 assert.equal((await call(null,payload)).status,401);
 f.cookies.expired='dragon_session='+'a'.repeat(64);
 assert.equal((await call('expired',payload)).status,401);
 assert.equal((await call('alice',payload,'https://evil.test')).status,403);
 assert.equal((await call('bob',payload)).status,409);
 assert.equal((await call('alice',payload)).status,200);
 assert.equal((await call('alice')).data.data.decks[0].name,'My deck');
 const restored=(await call('alice')).data.data.decks[0];
 assert.equal(restored.coverCardId,mastery.id);assert.equal(restored.createdAt,deck.createdAt);assert.equal(restored.updatedAt,deck.updatedAt);
 assert.equal((await call('bob')).data.data.decks.length,0);
 assert.equal((await call('alice',payload)).status,409);
 assert.equal((await call('alice',{...payload,version:1,data:{decks:[],active:null}})).status,200);
 assert.equal((await call('alice')).data.data.decks.length,0);
});

test('Arena accessories save, change and reset per deck without accepting arbitrary artwork', async () => {
 const {createDeck, exportDeck} = await import('../public/decks/store.js');
 const f = await fixture();
 await f.register('alice');
 const request = async body => {
  const options = {headers:{Cookie:f.cookies.alice, Origin:'https://dragonball.test', 'Content-Type':'application/json'}};
  if (body) Object.assign(options, {method:'POST', body:JSON.stringify(body)});
  const response = await decksRequest(new Request('https://dragonball.test/api/decks', options), f.env);
  assert.equal(response.status, 200);
  return response.json();
 };
 const {userId} = await request();
 const first = createDeck(), second = {...createDeck(), cardBack:'ocg', coin:'one-star'};
 let version = 0;
 const save = async choices => {
  const data = {decks:[{...first,...choices}, second], active:first.id};
  version = (await request({userId,version,data})).version;
  const {data:{decks}} = await request();
  assert.deepEqual(decks[1], second);
  return decks[0];
 };
 for (const choices of [
  {cardBack:'score-gt', coin:'four-star', playmat:'gohan-storm'},
  {cardBack:'shenron-z', coin:'majin', playmat:'buu-candy'},
  {cardBack:'ocg', coin:'one-star'},
  {}
 ]) {
  const restored = await save(choices);
  assert.deepEqual(restored, {...first,...choices});
  assert.deepEqual(exportDeck(restored), {...exportDeck(first),...choices});
 }
 const invalid = await save({cardBack:'https://example.test/track', coin:{id:'majin'}, playmat:['gohan-storm']});
 assert.deepEqual(invalid, {...first, cardBack:'default', coin:'default', playmat:'classic'});
 assert.deepEqual(exportDeck(invalid), exportDeck(first));
});

test('My Decks saves 100 full decks and rejects a 101st without changing the library',async()=>{
 const {createDeck,addCard}=await import('../public/decks/store.js');
 const {collection}=await import('../src/community/official-deck-lists.js');
 const {catalog}=await import('../public/cards/catalog.js');
 const byId=new Map(catalog.map(card=>[card.id,card]));
 const template=collection.find(d=>d.name==='Orange Aura Supreme West Kai');
 const deck={...createDeck(),tokui:template.tokui,advancement:template.advancement};
 for(const id of template.starting)addCard(deck,byId.get(id));
 for(const [zone,pile] of [['cards',template.life],['senseiDeck',template.side]]){
  for(const [id,qty] of pile)for(let i=0;i<qty;i++)addCard(deck,byId.get(id),zone);
 }
 const f=await fixture();
 await f.register('reader');
 const call=async body=>{
  const headers={Cookie:f.cookies.reader,Origin:'https://dragonball.test','Content-Type':'application/json'};
  return decksRequest(new Request('https://dragonball.test/api/decks',{
   headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})
  }),f.env);
 };
 const load=async()=>await (await call()).json();
 const {userId}=await load();
 const decks=Array.from({length:100},(_,i)=>({...deck,id:crypto.randomUUID(),name:'List '+(i+1)}));
 const save=(version,items)=>call({userId,version,data:{decks:items,active:items.at(-1).id}});
 assert.ok(Buffer.byteLength(JSON.stringify(decks))>1024*1024);
 assert.equal((await save(0,decks.slice(0,99))).status,200);
 assert.equal((await save(1,decks)).status,200);
 const full=await load();
 assert.equal(full.version,2);
 assert.equal(full.data.active,decks[99].id);
 assert.deepEqual(full.data.decks,decks);
 assert.equal((await save(2,[...decks,createDeck()])).status,400);
 assert.equal((await save(2,[{...deck,name:'x'.repeat(4*1024*1024)}])).status,413);
 assert.deepEqual(await load(),full);
 assert.equal((await save(2,[deck])).status,200);
 assert.deepEqual((await load()).data.decks,[deck]);
});

test('private messages require login, isolate conversations, and mark only received messages read',async()=>{
 const f=await fixture();for(const name of ['alice','bob','charlie'])await f.register(name);
 const member=async who=>(await f.auth(who,'session')).data.user.memberId;
 const a=await member('alice'),b=await member('bob'),c=await member('charlie');
 assert.equal((await f.forum(null,null,{view:'messages'})).status,401);
 for(const action of ['messageSend','messageOptions','messagesRead']){
   const stale=await f.forum('alice',{action,expectedMemberId:c,member:b,body:'Stale tab',muted:true,through:1});
   assert.equal(stale.status,409);
 }
 const sent=await f.forum('alice',{action:'messageSend',member:b,body:'Private deck advice'});assert.equal(sent.status,201,JSON.stringify(sent));
 assert.equal((await f.forum('bob',null,{view:'alerts'})).data.messages,1);
 assert.equal((await f.forum('alice',null,{view:'messages'})).data.conversations[0].member_id,b);
 assert.equal((await f.forum('bob',null,{view:'messages',member:a})).data.messages[0].body,'Private deck advice');
 assert.equal((await f.forum('charlie',null,{view:'messages',member:a})).data.messages.length,0);
 assert.equal((await f.forum('charlie',null,{view:'messages',member:b})).data.messages.length,0);
 await f.forum('charlie',{action:'messagesRead',member:a,through:sent.data.id});
 assert.equal((await f.forum('bob',null,{view:'alerts'})).data.messages,1);
 await f.forum('bob',{action:'messagesRead',member:a,through:sent.data.id});
 assert.equal((await f.forum('bob',null,{view:'alerts'})).data.messages,0);
 assert.equal((await f.forum('alice',{action:'messageSend',member:a,body:'Self'})).status,400);
 f.env.DB.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(c).run();
 assert.equal((await f.forum('alice',{action:'messageSend',member:c,body:'Blocked'})).status,404);
 assert.equal((await f.forum('charlie',{action:'messageSend',member:a,body:'Blocked'})).status,403);
 assert.equal((await f.forum('alice',{action:'messageSend',member:b,body:'Bad origin'},{},'https://evil.test')).status,403);
});
test('private messages show public participant profiles and read times only for that conversation',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const alice=(await f.auth('alice','session')).data.user,bob=(await f.auth('bob','session')).data.user;
 const a=alice.memberId,b=bob.memberId;
 await f.auth('alice','profile',{displayName:'Alice Plays',avatarUrl:'https://example.com/alice.webp'});
 f.env.DB.prepare('INSERT INTO account_avatars(user_id,id,updated_at) VALUES(?,?,?)').bind(bob.id,'bob-photo',new Date().toISOString()).run();
 const thread=async()=>(await f.forum('bob',null,{view:'messages',member:a})).data;
 const empty=await thread();
 assert.equal(empty.latestId,null);
 assert.equal(empty.myMemberId,b);
 assert.deepEqual(empty.me,{member_id:b,author:'bob',avatar_color:'#842a40',avatar_url:'/api/avatars/bob-photo'});
 assert.deepEqual(empty.member,{member_id:a,author:'Alice Plays',avatar_color:'#842a40',avatar_url:'https://example.com/alice.webp',banned:0,messengerDisabled:false});
 const first=await f.forum('alice',{action:'messageSend',member:b,body:'First'});
 const second=await f.forum('alice',{action:'messageSend',member:b,body:'Second'});
 const inbox=(await f.forum('alice',null,{view:'messages'})).data;
 assert.equal(inbox.myMemberId,a);
 assert.equal(inbox.conversations[0].avatar_url,empty.me.avatar_url);
 assert.equal(inbox.conversations[0].avatar_color,empty.me.avatar_color);
 assert.equal((await thread()).latestId,second.data.id);
 assert.deepEqual((await thread()).messages.map(row=>row.read_at),[null,null]);
 await f.forum('bob',{action:'messagesRead',member:a,through:first.data.id});
 const read=(await thread()).messages[0].read_at;
 assert.ok(Number.isFinite(Date.parse(read)));
 assert.deepEqual((await f.forum('alice',null,{view:'messages',member:b})).data.messages.map(row=>row.read_at),[read,null]);
});

test('message folders and mute persist per member without clearing unread counts or hiding other alerts',async()=>{
 const f=await fixture();for(const name of ['alice','bob','carol'])await f.register(name);
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const list=async(who,folder='inbox')=>(await f.forum(who,null,{view:'messages',folder})).data.conversations;
 const alerts=async()=>(await f.forum('bob',null,{view:'alerts'})).data.messages;
 const update=async data=>assert.equal((await f.forum('bob',{action:'messageOptions',member:a,...data})).status,200);
 await f.forum('alice',{action:'messageSend',member:b,body:'Hello Bob'});
 await f.forum('carol',{action:'messageSend',member:b,body:'From Carol'});
 assert.equal(await alerts(),2);
 await update({folder:'new'});await update({muted:true});
 await f.forum('alice',{action:'messageSend',member:b,body:'Still muted'});
 assert.equal(await alerts(),1);
 assert.deepEqual((await list('bob')).map(r=>r.author),['carol']);
 assert.deepEqual((await list('bob','all')).map(r=>r.body),['Still muted','From Carol']);
 await f.auth('phone','login',{username:'bob',password:'My private password 123!'});
 const [moved]=await list('phone','new');
 assert.deepEqual([moved.member_id,moved.folder,moved.muted,moved.unread],[a,'new',true,2]);
 const [other]=await list('alice');
 assert.deepEqual([other.member_id,other.folder,other.muted,other.unread],[b,'inbox',false,0]);
 await update({folder:'drafts'});
 const thread=(await f.forum('bob',null,{view:'messages',member:a})).data;
 assert.deepEqual([thread.folder,thread.muted],['drafts',true]);
 assert.equal((await list('bob','new')).length,0);
 await update({muted:false});
 assert.equal(await alerts(),3);
 assert.equal((await list('bob','drafts'))[0].muted,false);
 await update({folder:'inbox'});
 assert.equal((await f.forum('bob',null,{view:'messages'})).data.conversations.length,2);
});

test('deleting a conversation hides only my history through the selected message, even with a newer reply',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const update=data=>f.forum('bob',{action:'messageOptions',member:a,...data});
 const send=async body=>(await f.forum('alice',{action:'messageSend',member:b,body})).data.id;
 const thread=async params=>(await f.forum('bob',null,{view:'messages',member:a,...params})).data;
 const all=async()=>(await f.forum('bob',null,{view:'messages',folder:'all'})).data.conversations;
 const alerts=async()=>(await f.forum('bob',null,{view:'alerts'})).data.messages;
 const first=await send('Original');
 const sent=(await f.forum('bob',{action:'messageSend',member:a,body:'Reply'})).data.id;
 await update({folder:'drafts'});await update({muted:true});
 assert.equal((await thread({before:sent})).latestId,sent);
 const raced=await send('Arrived during confirmation');
 assert.equal((await update({deleteThrough:sent})).status,200);
 assert.equal(await alerts(),1);
 const [visible]=await all();
 assert.deepEqual([visible.id,visible.unread,visible.folder,visible.muted],[raced,1,'inbox',false]);
 assert.deepEqual((await thread()).messages.map(m=>m.id),[raced]);
 assert.deepEqual((await thread({before:raced})).messages,[]);
 assert.equal((await update({deleteThrough:first})).status,404);
 assert.equal((await update({deleteThrough:raced})).status,200);
 assert.deepEqual(await all(),[]);
 assert.equal((await thread()).latestId,null);
 assert.equal(await alerts(),0);
 const next=await send('Fresh start');
 assert.deepEqual((await thread()).messages.map(m=>m.id),[next]);
 assert.equal((await all())[0].unread,1);
 await f.forum('bob',{action:'messagesRead',member:a,through:next});
 assert.equal(await alerts(),0);
 const theirs=(await f.forum('alice',null,{view:'messages',member:b})).data.messages;
 assert.deepEqual(theirs.map(m=>m.id),[first,sent,raced,next]);
 assert.deepEqual(theirs.map(m=>!!m.read_at),[false,false,false,true]);
});

test('message start order and starter filters use each participant’s first visible message',async()=>{
 const f=await fixture();for(const name of ['alice','bob','carol'])await f.register(name);
 const [a,b]=await Promise.all(['alice','bob'].map(async who=>(await f.auth(who,'session')).data.user.memberId));
 const send=async(who,member,body)=>(await f.forum(who,{action:'messageSend',member,body})).data.id;
 const list=async(params,who='alice')=>(await f.forum(who,null,{view:'messages',...params})).data.conversations.map(r=>r.author);
 const original=await send('alice',b,'Original');
 await send('carol',a,'Another conversation');
 await send('bob',a,'Matching reply');
 assert.deepEqual(await list({sort:'recent'}),['bob','carol']);
 assert.deepEqual(await list({sort:'start'}),['carol','bob']);
 assert.deepEqual(await list({filter:'started',scope:'messages',q:'Matching'}),['bob']);
 assert.deepEqual(await list({filter:'others'}),['carol']);
 assert.deepEqual(await list({filter:'others',q:'Matching'}),[]);
 assert.equal((await f.forum('alice',{action:'messageOptions',member:b,deleteThrough:original})).status,200);
 assert.deepEqual(await list({sort:'start',filter:'others'}),['bob','carol']);
 assert.deepEqual(await list({filter:'started'}),[]);
 assert.deepEqual(await list({filter:'others',q:'Original'}),[]);
 assert.deepEqual(await list({filter:'others',q:'Original'},'bob'),['alice']);
 assert.equal((await f.forum('alice',{action:'messageOptions',member:b,folder:'new'})).status,200);
 assert.deepEqual(await list({filter:'others'}),['carol']);
 assert.deepEqual(await list({folder:'new',filter:'others',scope:'members',q:'Bob'}),['bob']);
});

test('message pages apply folder and deletion filters before limiting results',async()=>{
 const f=await fixture(),db=f.env.DB;await f.register('alice');
 const a=(await f.auth('alice','session')).data.user.memberId;
 const send=peer=>db.prepare("INSERT INTO forum_messages(sender_id,recipient_id,body,created_at) VALUES(?,?,'Hello','2026-12-24')").bind(peer,a).run().meta.last_row_id;
 for(let i=0;i<51;i++){
  const peer='peer-'+i;
  db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES(?,?,?,'2026-12-24')").bind(peer,peer,peer).run();
  send(peer);
 }
 const messages=async params=>(await f.forum('alice',null,{view:'messages',...params})).data;
 const member='peer-50';
 const update=data=>f.forum('alice',{action:'messageOptions',member,...data});
 assert.equal((await messages()).hasMore,true);
 assert.equal((await messages({page:2})).conversations[0].member_id,'peer-0');
 await update({folder:'new'});
 const inbox=await messages();
 assert.equal(inbox.conversations.length,50);
 assert.equal(inbox.hasMore,false);
 assert.equal((await messages({folder:'all'})).hasMore,true);
 const ids=Array.from({length:51},()=>send(member));
 const latest=await messages({member});
 assert.equal(latest.hasMore,true);
 assert.deepEqual(latest.messages.map(m=>m.id),ids.slice(1));
 const older=await messages({member,before:latest.messages[0].id});
 assert.equal(older.latestId,ids.at(-1));
 assert.equal(older.messages.length,2);
 await update({deleteThrough:ids[0]});
 assert.equal((await messages({member})).hasMore,false);
 assert.deepEqual((await messages({member,before:ids[1]})).messages,[]);
});

test('custom message folders require the current account and have private unique names',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const create=(name,who='alice',expectedMemberId=a,origin)=>f.forum(who,{action:'messageFolder',operation:'create',expectedMemberId,name},{},origin);
 assert.equal((await create('Work',null)).status,401);
 assert.equal((await create('Work','alice',a,'https://evil.test')).status,403);
 assert.equal((await create('Work','bob')).status,409);
 assert.equal((await create('Work','alice',null)).status,409);
 for(const name of [null,7,{},' ','x'.repeat(41),'two\nlines','bad\0name','INBOX','New','drafts','ALL','All  Messages'])
  assert.equal((await create(name)).status,400);
 const result=await create('  Deck ideas  ');
 assert.equal(result.status,201);
 const {folder}=result.data;
 assert.match(folder.id,/^custom-[1-9]\d*$/);
 assert.equal(folder.name,'Deck ideas');
 assert.equal((await create('deck  IDEAS')).status,409);
 const other=(await create('Deck ideas','bob',b)).data.folder;
 assert.notEqual(other.id,folder.id);
 await f.auth('phone','login',{username:'alice',password:'My private password 123!'});
 const empty=(await f.forum('phone',null,{view:'messages',folder:folder.id})).data;
 assert.deepEqual(empty.customFolders,[folder]);
 assert.deepEqual(empty.folderCounts,{inbox:0,new:0,drafts:0,all:0,[folder.id]:0});
 assert.equal((await create('x'.repeat(40))).status,201);
 assert.equal((await create('Z')).status,201);
 f.env.DB.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(a).run();
 assert.equal((await create('Banned')).status,403);
});

test('custom message folders isolate moves, visible conversation counts, snapshots and cutoffs per participant',async()=>{
 const f=await fixture();for(const name of ['alice','bob','carol'])await f.register(name);
 const [a,b,c]=await Promise.all(['alice','bob','carol'].map(async name=>(await f.auth(name,'session')).data.user.memberId));
 const view=async(params={},who='alice')=>(await f.forum(who,null,{view:'messages',...params})).data;
 const send=async who=>(await f.forum(who,{action:'messageSend',member:a,body:'Hello'})).data.id;
 const options=(member,data)=>f.forum('alice',{action:'messageOptions',expectedMemberId:a,member,...data});
 const folderAction=(operation,folder,summary)=>f.forum('alice',{action:'messageFolder',expectedMemberId:a,operation,folder,...summary});
 const create=async name=>(await folderAction('create',undefined,{name})).data.folder;
 const first=await send('bob'),last=await send('bob'),other=await send('carol');
 const work=await create('Work'),notes=await create('Notes');
 const foreign=(await f.forum('bob',{action:'messageFolder',operation:'create',name:'Private',expectedMemberId:b})).data.folder;
 assert.equal((await options(b,{muted:true})).status,200);
 assert.equal((await options(b,{folder:work.id})).status,200);
 const workView=await view({folder:work.id});
 assert.deepEqual(workView.customFolders,[notes,work]);
 assert.deepEqual(workView.folderCounts,{inbox:1,new:0,drafts:0,all:2,[work.id]:1,[notes.id]:0});
 assert.deepEqual(workView.conversations.map(r=>[r.folder,r.unread,r.muted]),[[work.id,2,true]]);
 const thread=await view({member:b});
 assert.equal(thread.folder,work.id);
 assert.deepEqual(thread.folderCounts,workView.folderCounts);
 assert.deepEqual(thread.customFolders,workView.customFolders);
 const filtered=await view({folder:'all',q:'absent'});
 assert.equal(filtered.conversations.length,0);
 assert.deepEqual(filtered.folderCounts,workView.folderCounts);
 const theirs=await view({member:a},'bob');
 assert.deepEqual(theirs.customFolders,[foreign]);
 assert.equal(theirs.folder,'inbox');
 const bulk=(folder,through=other)=>f.forum('alice',{action:'messageBulk',operation:'move',expectedMemberId:a,
  conversations:[{member:b,through:last},{member:c,through}],folder});
 for(const folder of [foreign.id,'custom-0','custom-01','custom-1e0','custom-1a']){
  assert.equal((await f.forum('alice',null,{view:'messages',folder})).status,400);
  assert.equal((await options(b,{folder})).status,400);
  assert.equal((await bulk(folder)).status,400);
  assert.equal((await folderAction('empty',folder,workView.folderSummary)).status,400);
 }
 assert.equal((await bulk(notes.id,first)).status,404);
 assert.deepEqual((await view()).folderCounts,workView.folderCounts);
 assert.equal((await bulk('drafts')).status,200);
 assert.equal((await view()).folderCounts.drafts,2);
 assert.equal((await bulk(notes.id)).status,200);
 assert.equal((await folderAction('empty',work.id,workView.folderSummary)).status,409);
 assert.equal((await view({member:b})).muted,true);
 const notesView=await view({folder:notes.id});
 assert.equal(notesView.folderSummary.count,2);
 assert.equal(notesView.folderSummary.unread,3);
 assert.equal((await folderAction('read',notes.id,notesView.folderSummary)).status,200);
 assert.equal((await view({folder:notes.id})).folderSummary.unread,0);
 await options(c,{folder:'new'});
 assert.equal((await folderAction('empty',notes.id,notesView.folderSummary)).status,409);
 assert.equal((await folderAction('empty',notes.id,(await view({folder:notes.id})).folderSummary)).status,200);
 assert.deepEqual((await view()).folderCounts,{inbox:0,new:1,drafts:0,all:1,[work.id]:0,[notes.id]:0});
 assert.equal((await view({member:a},'bob')).messages.length,2);
 const fresh=await send('bob');
 assert.deepEqual((await view()).conversations.map(r=>[r.id,r.folder,r.muted]),[[fresh,'inbox',false]]);
 await options(b,{folder:work.id});
 await options(b,{deleteThrough:fresh});
 assert.equal((await view({member:b})).folder,'inbox');
 await options(c,{folder:work.id});
 assert.equal((await folderAction('empty','all',(await view({folder:'all'})).folderSummary)).status,200);
 assert.equal((await view()).folderCounts.all,0);
 assert.equal((await view({member:c})).folder,'inbox');
});

test('message folder actions span pages and ignore filters while respecting ownership, folders and deleted history',async()=>{
 const f=await fixture(),db=f.env.DB;await f.register('alice');await f.register('bob');
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const list=async(folder='inbox',options={})=>(await f.forum('alice',null,{view:'messages',folder,...options})).data;
 const act=(folder,operation,summary)=>f.forum('alice',{action:'messageFolder',expectedMemberId:a,folder,operation,...summary});
 const update=(member,data)=>f.forum('alice',{action:'messageOptions',member,...data});
 const send=(from,to)=>db.prepare("INSERT INTO forum_messages(sender_id,recipient_id,body,created_at) VALUES(?,?,'Hello','2026-12-24')").bind(from,to).run().meta.last_row_id;
 const hidden=send(b,a);
 await update(b,{deleteThrough:hidden});
 send(b,a);send(b,a);send(a,b);
 await update(b,{muted:true});
 for(let i=0;i<51;i++){
  const peer='peer-'+i;
  db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES(?,?,?,'2026-12-24')").bind(peer,peer,peer).run();
  send(peer,a);
 }
 await update('peer-50',{folder:'drafts'});
 const {folderSummary:inbox,folderCounts,conversations}=await list('inbox',{q:'bob',filter:'muted'});
 assert.deepEqual(folderCounts,{inbox:51,new:0,drafts:1,all:52});
 assert.equal(conversations.length,1);
 assert.equal(inbox.count,51);
 assert.equal(inbox.unread,52);
 assert.deepEqual((await list('inbox',{page:2})).folderSummary,inbox);
 assert.deepEqual((await list('inbox',{q:'absent'})).folderSummary,inbox);
 assert.equal((await act('inbox','read',inbox)).status,200);
 assert.equal((await list()).folderSummary.unread,0);
 assert.equal((await list('drafts')).folderSummary.unread,1);
 assert.equal(db.prepare('SELECT read_at FROM forum_messages WHERE id=?').bind(hidden).first('read_at'),null);
 assert.equal((await act('inbox','empty',inbox)).status,200);
 const empty=(await list()).folderSummary;
 assert.deepEqual([empty.count,empty.unread,empty.through],[0,0,0]);
 assert.equal((await list('drafts')).folderSummary.unread,1);
 const theirs=(await f.forum('bob',null,{view:'messages',member:a})).data.messages;
 assert.equal(theirs.length,4);
 assert.deepEqual(theirs.map(m=>!!m.read_at),[false,true,true,false]);
 const next=send(b,a);
 const [fresh]=(await list()).conversations;
 assert.deepEqual([fresh.id,fresh.unread,fresh.muted,fresh.reply_count],[next,1,false,0]);
 const all=(await list('all')).folderSummary;
 assert.equal(all.count,2);
 assert.equal((await act('all','read',all)).status,200);
 assert.equal((await list('all')).folderSummary.unread,0);
 assert.equal((await act('all','empty',all)).status,200);
 assert.equal((await list('all')).folderSummary.count,0);
});

test('message folder actions reject stale snapshots, swapped conversations and unauthorized requests',async()=>{
 const f=await fixture();for(const name of ['alice','bob','carol','dave'])await f.register(name);
 const [a,b,c]=await Promise.all(['alice','bob','carol'].map(async name=>(await f.auth(name,'session')).data.user.memberId));
 const list=async()=>(await f.forum('alice',null,{view:'messages'})).data.folderSummary;
 const move=(member,folder)=>f.forum('alice',{action:'messageOptions',member,folder});
 const send=name=>f.forum(name,{action:'messageSend',member:a,body:'Hello'});
 await send('bob');await send('carol');await send('dave');
 await move(b,'new');
 const original=await list();
 const act=(data={},who='alice',origin)=>f.forum(who,{action:'messageFolder',operation:'empty',expectedMemberId:a,folder:'inbox',...original,...data},{},origin);
 assert.equal((await act({},null)).status,401);
 assert.equal((await act({},'alice','https://evil.test')).status,403);
 assert.equal((await act({},'bob')).status,409);
 assert.equal((await act({expectedMemberId:undefined})).status,409);
 for(const change of [{folder:'other'},{folder:undefined},{operation:'move'},{through:0},{count:'2'},{snapshot:undefined}]){
  assert.equal((await act(change)).status,400);
 }
 for(const change of [{folder:'all'},{through:original.through+1},{count:1}]){
  assert.equal((await act(change)).status,409);
 }
 await move(c,'drafts');await move(b,'inbox');
 const swapped=await list();
 assert.deepEqual([swapped.count,swapped.through],[original.count,original.through]);
 assert.equal((await act()).status,409);
 await send('bob');
 assert.equal((await act(swapped)).status,409);
 assert.equal((await act({...swapped,operation:'read'})).status,409);
 const latest=await list();
 assert.deepEqual([latest.count,latest.unread],[2,3]);
 f.env.DB.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(a).run();
 assert.equal((await act(latest)).status,403);
});

test('message options require a same-origin active participant and a valid operation and cutoff',async()=>{
 const f=await fixture();for(const name of ['alice','bob','carol'])await f.register(name);
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const first=(await f.forum('alice',{action:'messageSend',member:b,body:'Hello'})).data.id;
 const c=(await f.auth('carol','session')).data.user.memberId;
 const unrelated=(await f.forum('alice',{action:'messageSend',member:c,body:'Different recipient'})).data.id;
 const update=(who,data,origin)=>f.forum(who,{action:'messageOptions',member:a,...data},{},origin);
 assert.equal((await update(null,{muted:true})).status,401);
 assert.equal((await update('bob',{muted:true},'https://evil.test')).status,403);
 assert.equal((await update('bob',{member:c,muted:true})).status,404);
 assert.equal((await update('bob',{deleteThrough:unrelated})).status,404);
 assert.equal((await update('carol',{deleteThrough:first})).status,404);
 for(const data of [{},{folder:'all'},{folder:'bogus'},{muted:1},{folder:'new',muted:false},{deleteThrough:0},{deleteThrough:1.5},{deleteThrough:'1'},{member:b,muted:true}]){
  assert.equal((await update('bob',data)).status,400);
 }
 assert.equal((await f.forum('bob',null,{view:'messages',folder:'bogus'})).status,400);
 assert.equal((await f.forum('bob',null,{view:'messages',member:a,before:-1})).status,400);
 assert.equal((await f.forum('bob',null,{view:'alerts'})).data.messages,1);
 f.env.DB.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(b).run();
 assert.equal((await update('bob',{deleteThrough:first})).status,403);
 assert.equal((await f.forum('bob',null,{view:'messages',member:a})).status,403);
});
test('following a forum notifies members of new topics and respects read state and unfollow',async()=>{
 const f=await fixture();
 for(const name of ['alice','bob','carol'])await f.register(name);
 const follow=(name,following=true)=>f.forum(name,{action:'categoryFollow',id:1,following});
 const inbox=async name=>(await f.forum(name,null,{view:'notifications'})).data;
 const alerts=async name=>(await f.forum(name,null,{view:'alerts'})).data.notifications;
 await f.forum('alice',topic);
 await follow('alice');await follow('bob');await follow('bob');
 await f.forum('alice',{...topic,categoryId:2});
 assert.equal(await alerts('bob'),0);
 const {data:{id}}=await f.forum('alice',topic);
 assert.equal(await alerts('alice'),0);
 assert.equal(await alerts('carol'),0);
 assert.equal(await alerts('bob'),1);
 const notices=await inbox('bob');
 assert.equal(notices.unreadCount,1);
 const [notice]=notices.notifications;
 assert.equal(notice.followedForum,'General');
 assert.equal(notice.reason,null);
 assert.equal(notice.actor.author,'alice');
 assert.equal(notice.topicTitle,topic.title);
 assert.equal(notice.url,`/forums/topic/${id}`);
 assert.equal(notice.replyId,null);
 await f.forum('carol',{action:'notificationsRead',ids:[notice.id]});
 assert.equal(await alerts('bob'),1);
 const read=await f.forum('bob',{action:'notificationsRead',ids:[notice.id]});
 assert.equal(read.data.unreadCount,0);
 await f.forum('alice',{action:'reply',id,body:'A reply, not a new topic.'});
 await follow('bob',false);
 await f.forum('alice',topic);
 assert.equal(await alerts('bob'),0);
 const history=await inbox('bob');
 assert.equal(history.notifications.length,1);
 assert.ok(history.notifications[0].readAt);
});

test('forum alerts survive mention edits, respect bans and disappear for hidden or deleted topics',async()=>{
 const f=await fixture();
 for(const name of ['owner','alice','bob','carol'])await f.register(name);
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 for(const name of ['alice','bob','carol'])await f.forum(name,{action:'categoryFollow',id:4,following:true});
 const alice=(await f.auth('alice','session')).data.user.memberId;
 f.env.DB.prepare("UPDATE forum_members SET banned=1 WHERE author='carol'").run();
 const created=await f.forum('owner',{...topic,action:'news',body:`Hello @[alice](member:${alice})!`});
 assert.equal(created.status,201);
 const id=created.data.id;
 const inbox=async name=>(await f.forum(name,null,{view:'notifications'})).data;
 const mentioned=await inbox('alice');
 assert.equal(mentioned.notifications.length,1);
 assert.equal(mentioned.notifications[0].reason,'mention');
 assert.equal(mentioned.notifications[0].followedForum,'Announcements');
 assert.equal((await inbox('bob')).notifications[0].followedForum,'Announcements');
 f.env.DB.prepare("UPDATE forum_members SET banned=0 WHERE author='carol'").run();
 assert.equal((await inbox('carol')).notifications.length,0);
 assert.equal((await f.forum('owner',{...topic,action:'topicEdit',id})).status,200);
 const followed=await inbox('alice');
 assert.equal(followed.unreadCount,1);
 assert.equal(followed.notifications[0].reason,null);
 assert.equal(followed.notifications[0].id,mentioned.notifications[0].id);
 assert.equal((await inbox('bob')).unreadCount,1);
 const moderate={action:'topicModerate',id,categoryId:4,pinned:false,locked:false};
 await f.forum('owner',{...moderate,hidden:true});
 assert.equal((await inbox('bob')).notifications.length,0);
 assert.equal((await inbox('bob')).unreadCount,0);
 await f.forum('owner',{...moderate,hidden:false});
 assert.equal((await inbox('bob')).unreadCount,1);
 assert.equal((await f.forum('owner',{action:'topicDelete',id})).status,200);
 assert.equal((await inbox('bob')).notifications.length,0);
});

test('plain tags resolve exact public names, deduplicate notifications and survive reply edits',async()=>{
 const f=await fixture();
 for(const name of ['alice','player','bob'])await f.register(name);
 await f.auth('player','profile',{displayName:'Kaoxt'});
 const player=(await f.auth('player','session')).data.user;
 const tag=name=>`@[${name}](member:${player.memberId})`;
 const inbox=async name=>(await f.forum(name,null,{view:'notifications'})).data.notifications;
 const created=await f.forum('alice',{...topic,body:'Hi @kaoxt! @Kaoxt, any ideas?'});
 assert.equal(created.status,201);
 const id=created.data.id,detail=async()=>(await f.forum(null,null,{view:'topic',id})).data;
 assert.equal((await detail()).topic.body,`Hi ${tag('kaoxt')}! ${tag('Kaoxt')}, any ideas?`);
 const notices=await inbox('player');
 assert.equal(notices.length,1);
 assert.equal(notices[0].reason,'mention');
 assert.equal(notices[0].url,`/forums/topic/${id}`);
 const reply=await f.forum('bob',{action:'reply',id,body:'@KAOXT and @bob'});
 assert.equal(reply.status,201);
 assert.ok((await detail()).replies[0].body.startsWith(tag('KAOXT')+' and '));
 const [notice]=await inbox('player');
 assert.equal(notice.reason,'mention');
 assert.equal(notice.url,`/forums/topic/${id}?reply=${reply.data.id}`);
 assert.deepEqual(await inbox('bob'),[],'self tag');
 assert.deepEqual(await inbox('alice'),[],'topic owner was not tagged');
 const edit=body=>f.forum('bob',{action:'replyEdit',id:reply.data.id,body});
 assert.equal((await edit('Removing the tag')).status,200);
 assert.deepEqual(await inbox('player'),notices);
 assert.equal((await edit('Thanks @Kaoxt!')).status,200);
 assert.equal((await detail()).replies[0].body,`Thanks ${tag('Kaoxt')}!`);
 assert.deepEqual((await inbox('player')).map(n=>n.id),[notice.id,notices[0].id]);
 assert.equal((await edit('Thanks @Kaoxt and @alice!')).status,200);
 assert.deepEqual((await inbox('alice')).map(n=>[n.reason,n.url]),[['mention',notice.url]]);
});

test('ambiguous, unknown and banned tags remain plain text and send no notifications',async()=>{
 const f=await fixture();
 for(const name of ['alice','bob','carol','dave'])await f.register(name);
 await f.auth('bob','profile',{displayName:'Kaoxt'});
 await f.auth('carol','profile',{displayName:'kaoxt'});
 f.env.DB.prepare("UPDATE forum_members SET banned=1 WHERE author='dave'").run();
 const body='Hi @Kaoxt, @unknown, @bob and @dave!';
 const created=await f.forum('alice',{...topic,body});
 assert.equal(created.status,201);
 assert.equal((await f.forum(null,null,{view:'topic',id:created.data.id})).data.topic.body,body);
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM forum_notifications').first().n,0);
});

test('copied text, literal examples and partial names do not create tags or quote alerts',async()=>{
 const f=await fixture();await f.register('alice');await f.register('kaoxt');
 const id=(await f.forum('kaoxt',topic)).data.id;
 const body=[
  '> @Kaoxt in a quote', '`@Kaoxt` and \\@Kaoxt', 'mail@Kaoxt.com', 'https://example.com/@Kaoxt',
  '[profile](https://example.com/@Kaoxt)', '@kaoxt_extra', '```md', '@Kaoxt',
  `> [On Dec 21, 2026, 8:37 PM, kaoxt wrote:](/forums/topic/${id})`, '> Another example', '```'
 ].join('\n');
 assert.equal((await f.forum('alice',{action:'reply',id,body})).status,201);
 assert.equal((await f.forum(null,null,{view:'topic',id})).data.replies[0].body,body);
 assert.deepEqual((await f.forum('kaoxt',null,{view:'notifications'})).data.notifications,[]);
});

test('quoting a topic or a reply alerts its author and skips nested quotations',async()=>{
 const f=await fixture();
 for(const name of ['alice','bob','carol'])await f.register(name);
 const id=(await f.forum('alice',topic)).data.id;
 const inbox=async name=>(await f.forum(name,null,{view:'notifications'})).data.notifications;
 const quote=(name,url,body)=>`> [On Dec 21, 2026, 8:37 PM, ${name} wrote:](${url})\n${body.split('\n').map(line=>'> '+line).join('\n')}`;
 const url=`/forums/topic/${id}`;
 const body=quote('alice',url,topic.body)+'\n\nGreat deck!';
 const first=await f.forum('bob',{action:'reply',id,body});
 assert.equal(first.status,201);
 const second=await f.forum('carol',{action:'reply',id,body:quote('bob',url+'?reply='+first.data.id,body)+'\n\nAgreed!'});
 assert.equal(second.status,201);
 for(const [name,reply] of [['alice',first],['bob',second]]){
  const notices=await inbox(name);
  assert.equal(notices.length,1);
  assert.equal(notices[0].reason,'quote');
  assert.equal(notices[0].url,url+'?reply='+reply.data.id);
 }
});

test('linked quotes notify the original author, deduplicate mentions, and skip hidden sources',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const t=(await f.forum('alice',topic)).data.id;
 const a=(await f.auth('alice','session')).data.user.memberId;
 const body=`> [alice wrote:](/forums/topic/${t})\n> What do you think?\n\nGood idea @[alice](member:${a})`;
 const r=await f.forum('bob',{action:'reply',id:t,body});assert.equal(r.status,201,JSON.stringify(r));
 const n=(await f.forum('alice',null,{view:'notifications'})).data;
 assert.equal(n.unreadCount,1);assert.equal(n.notifications[0].replyId,r.data.id);
 assert.equal(n.notifications[0].reason,'quote');
 assert.equal(n.notifications[0].url,`/forums/topic/${t}?reply=${r.data.id}`);
 const self=await f.forum('alice',{action:'reply',id:t,body});assert.equal(self.status,201);
 assert.equal((await f.forum('alice',null,{view:'notifications'})).data.unreadCount,1);
 const other=(await f.forum('bob',topic)).data.id;
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(t).run();
 await f.forum('bob',{action:'reply',id:other,body:`> [alice wrote:](/forums/#topic/${t})\n> Hidden post\n\nTest`});
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM forum_notifications').first().n,1);
});


test('News imports the three original articles as Kurt once and shares announcement replies',async()=>{
 const f=await fixture();
 assert.equal((await f.forum(null,null,{view:'news'})).data.articles.length,0);
 await f.register('kaoxt');await f.auth('kaoxt','claim-owner',{code:'test-owner-code'});
 const account=(await f.auth('kaoxt','session')).data.user;
 f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',account.id).run();
 await f.auth('kaoxt','profile',{displayName:'Kurt'});
 const news=(await f.forum(null,null,{view:'news'})).data.articles;
 assert.equal(news.length,3);assert.ok(news.every(t=>t.author==='Kurt'));
 assert.equal(news[0].title,'A place to build your next deck.');
 assert.equal((await f.forum(null,null,{view:'news'})).data.articles.length,3);
 await f.register('reader');
 assert.equal((await f.forum('reader',{action:'topic',categoryId:4,title:'Unauthorized announcement',body:'No.'})).status,403);
 assert.equal((await f.forum(null,{action:'reply',id:news[0].id,body:'Anonymous comment'})).status,401);
 assert.equal((await f.forum('reader',{action:'reply',id:news[0].id,body:'Shared comment from News'})).status,201);
 const detail=(await f.forum(null,null,{view:'newsTopic',id:news[0].id})).data;
 assert.equal(detail.replies[0].body,'Shared comment from News');
 assert.equal((await f.forum(null,null,{view:'topic',id:news[0].id})).data.replies[0].id,detail.replies[0].id);
 const fresh=await f.forum('kaoxt',{action:'topic',categoryId:4,title:'A new announcement',body:'Automatically in News.'});
 assert.equal((await f.forum(null,null,{view:'news'})).data.articles[0].id,fresh.data.id);
 await f.forum('kaoxt',{action:'topicDelete',id:news[1].id});
 assert.equal((await f.forum(null,null,{view:'news'})).data.articles.length,3);
 assert.equal((await f.forum(null,null,{view:'news'})).data.articles.some(t=>t.id===news[1].id),false);
 await f.forum('kaoxt',{action:'topicModerate',id:fresh.data.id,categoryId:4,hidden:true,locked:false,pinned:false});
 assert.equal((await f.forum(null,null,{view:'news'})).data.articles.some(t=>t.id===fresh.data.id),false);
});

test('News loads five visible stories per batch and only offers more when another exists',async()=>{
 const f=await fixture();await f.register('alice');
 const member=f.env.DB.prepare('SELECT id FROM forum_members').first().id;
 const add=(title,hidden=0)=>f.env.DB.prepare('INSERT INTO forum_topics(member_id,category_id,title,body,hidden,created_at,updated_at) VALUES(?,4,?,?,?, ?,?)').bind(member,title,'News body',hidden,'2026-10-27T12:00:00.000Z','2026-10-27T12:00:00.000Z').run().meta.last_row_id;
 const ids=Array.from({length:5},(_,i)=>add('News story '+(i+1)));
 add('Hidden announcement',1);
 let first=(await f.forum(null,null,{view:'news'})).data;
 assert.equal(first.articles.length,5);assert.equal(first.hasMore,false);assert.equal(first.page,1);
 ids.push(add('Sixth news story'));
 first=(await f.forum(null,null,{view:'news'})).data;
 const second=(await f.forum(null,null,{view:'news',page:2})).data;
 assert.equal(first.articles.length,5);assert.equal(first.hasMore,true);
 assert.equal(second.articles.length,1);assert.equal(second.hasMore,false);assert.equal(second.page,2);
 assert.deepEqual([...first.articles,...second.articles].map(t=>t.id),[...ids].reverse());
 for(let i=7;i<=11;i++)ids.push(add('News story '+i));
 const batches=await Promise.all([1,2,3].map(async page=>(await f.forum(null,null,{view:'news',page})).data));
 assert.deepEqual(batches.map(d=>d.articles.length),[5,5,1]);
 assert.deepEqual(batches.map(d=>d.hasMore),[true,true,false]);
 assert.deepEqual(batches.flatMap(d=>d.articles.map(t=>t.id)),[...ids].reverse());
 assert.equal((await f.forum(null,null,{view:'latestNews'})).data.article.id,ids.at(-1));
 assert.deepEqual((await f.forum(null,null,{view:'news',page:4})).data.articles,[]);
});

test('public deck links expose only opted-in decks and are revoked on privacy changes or deletion',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const call=async(who,data,share)=>{const r=await decksRequest(new Request('https://dragonball.test/api/decks'+(share?'?share='+encodeURIComponent(share):''),{method:data?'POST':'GET',headers:{Cookie:f.cookies[who]||'',Origin:'https://dragonball.test','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),f.env);return {status:r.status,data:await r.json()};};
 const owner=(await call('alice')).data;
 const deck={id:'share-test',name:'Public test',visibility:'private',tokui:'',personalities:[null,null,null,null,null],cards:[],senseiDeck:[],mastery:null,sensei:null};
 let version=0;const save=async decks=>{const r=await call('alice',{userId:owner.userId,version,data:{decks,active:decks[0]?.id||null}});assert.equal(r.status,200);version=r.data.version;return r.data;};
 assert.deepEqual((await save([deck])).shares,{});
 assert.equal((await call(null,null,deck.id)).status,404);
 deck.visibility='public';const id=(await save([deck])).shares[deck.id];assert.ok(id);
 const publicResult=await call(null,null,id);assert.equal(publicResult.status,200);assert.equal(publicResult.data.deck.name,deck.name);assert.deepEqual(Object.keys(publicResult.data),['deck']);
 assert.equal((await call('bob',{userId:owner.userId,version,data:{decks:[],active:null}})).status,409);
 deck.name='Updated public deck';assert.equal((await save([deck])).shares[deck.id],id);assert.equal((await call(null,null,id)).data.deck.name,deck.name);
 deck.visibility='private';await save([deck]);assert.equal((await call(null,null,id)).status,404);
 deck.visibility='public';const newId=(await save([deck])).shares[deck.id];assert.notEqual(newId,id);
 await save([]);assert.equal((await call(null,null,newId)).status,404);
});

test('restore Kaoxt login and public name once without changing credentials or ownership',async()=>{
 const f=await fixture();await f.register('kurt');const user=(await f.auth('kurt','session')).data.user;
 f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',user.id).run();
 const before=f.env.DB.prepare('SELECT * FROM auth_accounts WHERE id=?').bind(user.id).first();
 const post=(await f.forum('kurt',topic)).data.id;
 assert.equal(migrateKaoxtIdentity(f.env.DB),'renamed');
 assert.deepEqual({...f.env.DB.prepare('SELECT * FROM auth_accounts WHERE id=?').bind(user.id).first()},{...before,username:'Kaoxt'});
 const session=(await f.auth('kurt','session')).data.user;assert.equal(session.id,user.id);assert.equal(session.username,'Kaoxt');assert.equal(session.displayName,'Kaoxt');
 assert.equal((await f.forum(null,null,{view:'topic',id:post})).data.topic.author,'Kaoxt');
 assert.equal((await f.auth('new','login',{username:'Kaoxt',password:'My private password 123!'})).status,200);
 assert.equal(migrateKaoxtIdentity(f.env.DB),'completed');
});
test('Kaoxt restore never renames unrelated members or takes an occupied login',async()=>{
 const f=await fixture();await f.register('kurt');assert.equal(migrateKaoxtIdentity(f.env.DB),'not-applicable');
 const user=(await f.auth('kurt','session')).data.user;f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',user.id).run();
 await f.register('kaoxt');assert.equal(migrateKaoxtIdentity(f.env.DB),'conflict');assert.equal((await f.auth('kurt','session')).data.user.username,'kurt');
});


test('requested Kaoxt admin grant is tied to the established identity and applies only once',async()=>{
 const f=await fixture();await f.register('kaoxt');await f.register('other');
 const user=(await f.auth('kaoxt','session')).data.user;
 f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',user.id).run();
 assert.equal(grantKaoxtAdministrator(f.env.DB),'not-applicable');
 assert.equal(migrateKaoxtIdentity(f.env.DB),'renamed');
 const before=f.env.DB.prepare('SELECT * FROM auth_accounts WHERE id=?').bind(user.id).first();
 const sessions=f.env.DB.prepare('SELECT * FROM auth_sessions WHERE user_id=?').bind(user.id).all().results;
 f.env.DB.prepare("INSERT INTO auth_settings(key,value) VALUES('owner_claimed','existing-owner')").run();
 assert.equal(grantKaoxtAdministrator(f.env.DB),'granted');
 assert.deepEqual({...f.env.DB.prepare('SELECT * FROM auth_accounts WHERE id=?').bind(user.id).first()},{...before,role:'admin'});
 assert.deepEqual(f.env.DB.prepare('SELECT * FROM auth_sessions WHERE user_id=?').bind(user.id).all().results,sessions);
 assert.equal((await f.auth('kaoxt','session')).data.user.isAdmin,true);
 assert.equal((await f.auth('other','session')).data.user.isAdmin,false);
 assert.equal((await f.forum('kaoxt',null,{view:'admin'})).status,200);
 assert.equal(f.env.DB.prepare("SELECT value FROM auth_settings WHERE key='owner_claimed'").first().value,'existing-owner');
 f.env.DB.prepare("UPDATE auth_accounts SET role='member' WHERE id=?").bind(user.id).run();
 assert.equal(grantKaoxtAdministrator(f.env.DB),'completed');
 assert.equal((await f.auth('kaoxt','session')).data.user.isAdmin,false);
});

test('Kaoxt admin grant rejects a matching username without the established member identity',async()=>{
 const f=await fixture();await f.register('kaoxt');const user=(await f.auth('kaoxt','session')).data.user;
 f.env.DB.prepare('INSERT INTO auth_settings(key,value) VALUES(?,?)').bind('2026-10-10-restore-kaoxt-identity',user.id).run();
 assert.equal(grantKaoxtAdministrator(f.env.DB),'not-applicable');
 assert.equal((await f.auth('kaoxt','session')).data.user.isAdmin,false);
 f.env.DB.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind('7bb24f5c-1f13-4bfc-af60-c153f980e9af',user.id).run();
 f.env.DB.prepare("UPDATE auth_accounts SET username='different' WHERE id=?").bind(user.id).run();
 assert.equal(grantKaoxtAdministrator(f.env.DB),'not-applicable');
 assert.equal(f.env.DB.prepare('SELECT role FROM auth_accounts WHERE id=?').bind(user.id).first().role,'member');
});


test('Jarrett admin grant requires both identifiers and respects a subsequent demotion', async () => {
 const f = await fixture();
 await f.register('jarrett');
 await f.register('other');
 const db = f.env.DB;
 const user = (await f.auth('jarrett', 'session')).data.user;
 const other = (await f.auth('other', 'session')).data.user;
 const assignMemberId = (memberId, userId) => db.prepare('UPDATE forum_members SET id=? WHERE user_id=?').bind(memberId, userId).run();
 const verifiedMember = '60196cdb-d734-40df-9ddc-43925fcf11c1';
 assignMemberId(verifiedMember, other.id);
 assert.equal(grantJarrettAdministrator(db), 'not-applicable');
 assert.equal((await f.auth('other', 'session')).data.user.isAdmin, false);
 assert.equal((await f.auth('jarrett', 'session')).data.user.isAdmin, false);
 assignMemberId(other.memberId, other.id);
 assignMemberId(verifiedMember, user.id);
 assert.equal(grantJarrettAdministrator(db), 'applied');
 const publicGroup = async memberId => (await f.forum(null, null, {view:'member', id:memberId})).data.member.member_group;
 assert.equal(await publicGroup(verifiedMember), 'Administrator');
 assert.equal(await publicGroup(other.memberId), 'Member');
 assert.equal((await f.auth('jarrett', 'session')).data.user.isAdmin, true);
 assert.equal((await f.forum('jarrett', null, {view:'admin'})).status, 200);
 assert.equal((await f.auth('other', 'session')).data.user.isAdmin, false);
 db.prepare("UPDATE auth_accounts SET role='member' WHERE id=?").bind(user.id).run();
 assert.equal(grantJarrettAdministrator(db), 'completed');
 assert.equal(await publicGroup(verifiedMember), 'Member');
 assert.equal((await f.auth('jarrett', 'session')).data.user.isAdmin, false);
});

async function imageFixture() {
 const f=await fixture(),objects=new Map();
 arenaChatSchema(f.env.DB);
 f.env.UPLOADS={async put(key,bytes){objects.set(key,Buffer.from(bytes));},async get(key){return objects.has(key)?{body:objects.get(key)}:null;}};
 const jpeg=Buffer.from([255,216,255,224,0,2,255,217]);
 f.upload=(who,bytes=jpeg,origin='https://dragonball.test',type='image/jpeg')=>forumImageRequest(new Request('https://dragonball.test/api/forum/images',{method:'POST',headers:{Origin:origin,Cookie:f.cookies[who]||'','Content-Type':type},body:bytes}),f.env);
 f.image=(url,who)=>forumImageRequest(new Request('https://dragonball.test'+url,{headers:{Cookie:f.cookies[who]||''}}),f.env);
 return f;
}
test('message images stay private to participants and respect per-reader deletion',async()=>{
 const f=await imageFixture();
 await f.register('alice');
 const sender=(await f.auth('alice','session')).data.user.memberId;
 await f.register('bobby');
 const peer=(await f.auth('bobby','session')).data.user.memberId;
 await f.register('staff');
 const admin=(await f.auth('staff','session')).data.user.memberId;
 const db=f.env.DB;
 db.prepare("UPDATE auth_accounts SET role='admin' WHERE id=(SELECT user_id FROM forum_members WHERE id=?)").bind(admin).run();
 const endpoint='https://dragonball.test/api/forum/message-images';
 const jpeg=Buffer.from([255,216,255,224,0,2,255,217]);
 const upload=(who,member,bytes=jpeg,origin='https://dragonball.test')=>messageImageRequest(new Request(endpoint,{
   method:'POST',headers:{Origin:origin,Cookie:f.cookies[who]||'','Content-Type':'image/jpeg','X-Forum-Member':member},body:bytes
 }),f.env);
 const get=(who,id)=>messageImageRequest(new Request(endpoint+'/'+id,{headers:{Cookie:f.cookies[who]||''}}),f.env);
 assert.equal((await upload(null,sender)).status,401);
 assert.equal((await upload('alice',peer)).status,409);
 assert.equal((await upload('alice',sender,jpeg,'https://other.test')).status,403);
 assert.equal((await upload('alice',sender,Buffer.alloc(FORUM_IMAGE_LIMIT+1))).status,413);
 assert.equal((await upload('alice',sender,Buffer.from('<svg>'))).status,400);
 const uploaded=await upload('alice',sender);
 assert.equal(uploaded.status,201);
 const {id}=await uploaded.json();
 assert.equal((await get('bobby',id)).status,404);
 assert.equal((await f.image('/api/forum/images/'+id,'staff')).status,404);
 const send=await f.forum('alice',{action:'messageSend',expectedMemberId:sender,member:peer,body:'A play',subject:'Deck advice',attachments:[id]});
 assert.equal(send.status,201);
 for(const who of ['alice','bobby']){
   const view=await get(who,id);
   assert.equal(view.status,200);
   assert.equal(view.headers.get('Cache-Control'),'private, no-store');
   assert.equal(view.headers.get('Content-Type'),'image/jpeg');
   assert.deepEqual(Buffer.from(await view.arrayBuffer()),jpeg);
 }
 assert.equal((await get('staff',id)).status,404);
 assert.equal((await get(null,id)).status,401);
 assert.equal((await f.forum('bobby',{action:'messageOptions',member:sender,deleteThrough:send.data.id})).status,200);
 assert.equal((await get('bobby',id)).status,404);
 assert.equal((await get('alice',id)).status,200);
 db.prepare("UPDATE forum_members SET banned=1 WHERE id=?").bind(sender).run();
 assert.equal((await get('alice',id)).status,403);
});

test('message attachment uploads reclaim stale drafts and roll back storage failures',async()=>{
 const f=await imageFixture();
 await f.register('alice');
 const owner=(await f.auth('alice','session')).data.user.memberId;
 const upload=()=>messageImageRequest(new Request('https://dragonball.test/api/forum/message-images',{
   method:'POST',headers:{Origin:'https://dragonball.test',Cookie:f.cookies.alice,'Content-Type':'image/jpeg','X-Forum-Member':owner},
   body:Buffer.from([255,216,255,224,0,2,255,217])
 }),f.env);
 const {id}=await (await upload()).json();
 const deleted=[];
 f.env.UPLOADS.delete=async keys=>deleted.push(...keys);
 f.env.DB.prepare("UPDATE forum_message_images SET created_at='2020-01-01'").run();
 f.env.UPLOADS.put=async()=>{throw new Error('offline')};
 assert.equal((await upload()).status,503);
 assert.deepEqual(deleted,['message-images/'+id]);
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM forum_message_images').first().n,0);
});

test('post image uploads require an active account, same origin, bounded JPEG bytes, and posting permission',async()=>{
 const f=await imageFixture();await f.register('alice');
 assert.equal((await f.upload(null)).status,401);
 assert.equal((await f.upload('alice',undefined,'https://evil.test')).status,403);
 assert.equal((await f.upload('alice',Buffer.from('<script>bad</script>'))).status,400);
 assert.equal((await f.upload('alice',undefined,undefined,'image/svg+xml')).status,415);
 assert.equal((await f.upload('alice',Buffer.alloc(FORUM_IMAGE_LIMIT+1))).status,413);
 f.env.DB.prepare('UPDATE forum_members SET banned=1').run();
 assert.equal((await f.upload('alice')).status,403);
 f.env.DB.prepare('UPDATE forum_members SET banned=0').run();
 f.env.DB.prepare('UPDATE forum_settings SET posting_open=0').run();
 assert.equal((await f.upload('alice')).status,409);
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM forum_images').first().n,0);
});
test('image drafts are private and published images follow topic and reply visibility',async()=>{
 const f=await imageFixture();await f.register('alice');await f.register('bob');
 const uploaded=await f.upload('alice');assert.equal(uploaded.status,201);const {url}=await uploaded.json();
 assert.equal((await f.image(url)).status,404);assert.equal((await f.image(url,'bob')).status,404);
 const own=await f.image(url,'alice');assert.equal(own.status,200);assert.equal(own.headers.get('Content-Type'),'image/jpeg');assert.equal(own.headers.get('Cache-Control'),'private, no-store');
 const id=(await f.forum('alice',{...topic,body:'My deck\n![Deck]('+url+')'})).data.id;
 assert.equal((await f.image(url)).status,200);
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 assert.equal((await f.image(url)).status,404);
 f.env.DB.prepare('UPDATE forum_topics SET hidden=0,body=? WHERE id=?').bind('Image removed',id).run();
 assert.equal((await f.image(url)).status,404);
 const reply=await f.forum('alice',{action:'reply',id,body:'![Deck]('+url+')'});assert.equal(reply.status,201);
 assert.equal((await f.image(url)).status,200);
 f.env.DB.prepare('UPDATE forum_replies SET hidden=1 WHERE topic_id=?').bind(id).run();
 assert.equal((await f.image(url)).status,404);
 f.env.DB.prepare('UPDATE forum_replies SET hidden=0 WHERE topic_id=?').bind(id).run();
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 assert.equal((await f.image(url)).status,404);
});
test('chat attachments are only public during the lifetime of a visible message',async()=>{
 const f=await imageFixture();await f.register('alice');
 const {url}=await (await f.upload('alice')).json();
 const send=body=>arenaChatRequest(new Request('https://dragonball.test/api/arena-lobby',{
  method:'POST',headers:{Cookie:f.cookies.alice,Origin:'https://dragonball.test','Content-Type':'application/json'},
  body:JSON.stringify(body)
 }),f.env,new Map());
 assert.equal((await f.image(url)).status,404);
 const posted=await send({text:'',imageUrl:url});
 assert.equal(posted.status,200);
 const {id}=(await posted.json()).messages[0];
 assert.equal((await f.image(url)).status,200);
 f.env.DB.prepare('UPDATE forum_members SET banned=1').run();
 assert.equal((await f.image(url)).status,404);
 f.env.DB.prepare('UPDATE forum_members SET banned=0').run();
 assert.equal((await send({action:'edit',id,text:'No attachment',imageUrl:null})).status,200);
 assert.equal((await f.image(url)).status,404);
 assert.equal((await send({action:'edit',id,text:'New caption',imageUrl:url})).status,200);
 assert.equal((await f.image(url)).status,200);
 assert.equal((await send({action:'delete',id})).status,200);
 assert.equal((await f.image(url)).status,404);
 assert.equal((await send({text:'Another message',imageUrl:url})).status,200);
 f.env.DB.prepare('UPDATE arena_chat SET created_at=0').run();
 assert.equal((await f.image(url)).status,404);
});
test('failed object storage writes remove image records and repeated uploads are rate limited',async()=>{
 const f=await imageFixture();await f.register('alice');
 f.env.UPLOADS.put=async()=>{throw new Error('storage unavailable');};
 assert.equal((await f.upload('alice')).status,503);
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM forum_images').first().n,0);
 const owner=f.env.DB.prepare('SELECT user_id FROM forum_members').first().user_id;
 f.env.DB.prepare("UPDATE forum_rate_limits SET count=20 WHERE user_id=? AND scope='image-upload'").bind(owner).run();
 assert.equal((await f.upload('alice')).status,429);
});

test('the approved news image serves the V3 asset only after normal visibility checks',async()=>{
 const f=await imageFixture();await f.register('alice');
 const imageId='58cafd4e-c156-48fc-a53d-96b3ce890d89',url='/api/forum/images/'+imageId;
 const owner=f.env.DB.prepare('SELECT user_id FROM forum_members').first().user_id;
 const original=Buffer.from([255,216,255,224,0,2,255,217]);
 await f.env.UPLOADS.put('forum-images/'+imageId,original);
 f.env.DB.prepare('INSERT INTO forum_images(id,user_id,size,created_at) VALUES(?,?,?,?)').bind(imageId,owner,original.length,new Date().toISOString()).run();
 let assetReads=0,available=true;
 f.env.ASSETS={async fetch(request){
  assetReads++;assert.equal(new URL(request.url).pathname,'/assets/news/build-your-next-deck-v3.webp');
  return available?new Response('approved-v3',{headers:{'Content-Length':'11'}}):new Response(null,{status:404});
 }};
 assert.equal((await f.image(url)).status,404);assert.equal(assetReads,0);
 const id=(await f.forum('alice',{...topic,body:'![Deck]('+url+')'})).data.id;
 const body=f.env.DB.prepare('SELECT body FROM forum_topics WHERE id=?').bind(id).first().body;
 const response=await f.image(url);
 assert.equal(response.status,200);assert.equal(await response.text(),'approved-v3');
 assert.equal(response.headers.get('Content-Type'),'image/webp');
 assert.equal(response.headers.get('Content-Length'),'11');
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.equal(f.env.DB.prepare('SELECT body FROM forum_topics WHERE id=?').bind(id).first().body,body);
 available=false;
 const fallback=await f.image(url);assert.equal(fallback.headers.get('Content-Type'),'image/jpeg');
 assert.deepEqual(Buffer.from(await fallback.arrayBuffer()),original);
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 const before=assetReads;assert.equal((await f.image(url)).status,404);assert.equal(assetReads,before);
});

test('forum sections migrate existing forums without changing IDs or later assignments',async()=>{
 const backing=storage(),db=database(backing);
 authSchema(db);
 db.prepare("CREATE TABLE forum_categories (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL COLLATE NOCASE UNIQUE,description TEXT NOT NULL DEFAULT '',position INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0,read_only INTEGER NOT NULL DEFAULT 0)").run();
 db.prepare("INSERT INTO forum_categories(id,name,position,archived) VALUES(25,'Existing custom forum',37,1)").run();
 await forumDb({DB:db});
 assert.equal(db.prepare('SELECT section_id FROM forum_categories WHERE id=25').first().section_id,1);
 db.prepare("UPDATE forum_sections SET name='Community' WHERE id=1").run();
 db.prepare("INSERT INTO forum_sections(id,name,position) VALUES(2,'Card Games',-10)").run();
 db.prepare('UPDATE forum_categories SET section_id=2 WHERE id=25').run();
 await forumDb({DB:database(backing)});
 assert.deepEqual({...db.prepare('SELECT id,name,position,archived,section_id FROM forum_categories WHERE id=25').first()},{id:25,name:'Existing custom forum',position:37,archived:1,section_id:2});
 assert.equal(db.prepare('SELECT name FROM forum_sections WHERE id=1').first().name,'Community');
});

test('existing feedback forums gain one bug subforum without changing existing content or later edits',async()=>{
 const backing=storage(),db=database(backing);
 authSchema(db);
 await forumDb({DB:db});
 // Recreate the earlier schema with a custom forum at 6 and Feedback in another section.
 db.prepare('DELETE FROM forum_categories WHERE parent_id IS NOT NULL').run();
 db.prepare('ALTER TABLE forum_categories DROP COLUMN parent_id').run();
 db.prepare("UPDATE forum_categories SET name='Custom forum' WHERE id=6").run();
 db.prepare("INSERT INTO forum_sections(id,name) VALUES(3,'Community')").run();
 db.prepare("INSERT INTO forum_categories(id,name,section_id) VALUES(14,'Feedback and Suggestions',3)").run();
 db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('u','u','Member','2026-12-01')").run();
 db.prepare("INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at) VALUES('u',14,'Existing topic','Text','2026-12-02','2026-12-02')").run();
 db.prepare("INSERT INTO forum_category_follows(category_id,member_id) VALUES(14,'u')").run();
 await forumDb({DB:database(backing)});
 const child=db.prepare('SELECT * FROM forum_categories WHERE parent_id=14').first();
 assert.equal(child.section_id,3);
 assert.equal(child.name,'Game Bugs and Issues');
 assert.equal(db.prepare('SELECT name FROM forum_categories WHERE id=6').first().name,'Custom forum');
 assert.equal(db.prepare('SELECT category_id FROM forum_topics').first().category_id,14);
 assert.equal(db.prepare('SELECT category_id FROM forum_category_follows').first().category_id,14);
 db.prepare("UPDATE forum_categories SET name='Bug reports',archived=1 WHERE id=?").bind(child.id).run();
 await forumDb({DB:database(backing)});
 assert.deepEqual(db.prepare('SELECT id,name,archived FROM forum_categories WHERE parent_id=14').all().results.map(r=>({...r})),[{id:child.id,name:'Bug reports',archived:1}]);
});

test('bug reports are separate topics and stay attached when the feedback forum moves',async()=>{
 const f=await fixture();await f.register('owner');await f.register('reader');
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 const list=async category=>(await f.forum(null,null,{view:'list',category})).data;
 const bugs=(await list(6)).categories.find(c=>c.parent_id===6);
 assert.equal(bugs.name,'Game Bugs and Issues');
 const report=await f.forum('reader',{...topic,categoryId:bugs.id,title:'Cannot leave table after match'});
 assert.equal(report.status,201);
 assert.equal((await list(6)).topics.length,0);
 assert.equal((await list(bugs.id)).topics[0].id,report.data.id);
 await f.forum('owner',{action:'section',name:'Support',position:10});
 const move={action:'category',sectionId:2,position:1,readOnly:false,archived:false};
 assert.equal((await f.forum('owner',{...move,id:bugs.id,name:bugs.name})).status,400);
 assert.equal((await f.forum('owner',{...move,id:6,name:'Feedback'})).status,200);
 const moved=(await list(bugs.id)).categories.find(c=>c.id===bugs.id);
 assert.equal(moved.parent_id,6);
 assert.equal(moved.section_id,2);
});

test('only admins can manage sections; forum moves keep topics and hierarchy intact',async()=>{
 const f=await fixture();await f.register('owner');await f.register('reader');
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 const section={action:'section',name:'Dragon Ball Z TCG',description:'Card game discussions',position:-5};
 assert.equal((await f.forum(null,section)).status,401);
 assert.equal((await f.forum('reader',section)).status,403);
 assert.equal((await f.forum('owner',section,{},'https://evil.test')).status,403);
 assert.equal((await f.forum('owner',section)).status,200);
 let admin=(await f.forum('owner',null,{view:'admin'})).data;
 const id=admin.sections.find(s=>s.name===section.name).id;
 assert.equal(admin.sections[0].id,id);
 assert.equal((await f.forum('owner',{...section,name:section.name.toLowerCase()})).status,400);
 assert.equal((await f.forum('owner',{...section,name:'',position:1})).status,400);
 assert.equal((await f.forum('owner',{...section,name:'Test',position:0.5})).status,400);
 assert.equal((await f.forum('owner',{...section,id:99999})).status,404);
 const topicId=(await f.forum('reader',topic)).data.id;
 const category={action:'category',id:1,name:'Gameplay',description:'Discuss gameplay',position:15,archived:false,readOnly:false,sectionId:id};
 assert.equal((await f.forum('reader',category)).status,403);
 assert.equal((await f.forum('owner',{...category,sectionId:99999})).status,400);
 assert.equal((await f.forum('owner',category)).status,200);
 let detail=(await f.forum(null,null,{view:'topic',id:topicId})).data;
 assert.equal(detail.topic.category_id,1);assert.equal(detail.topic.body,topic.body);
 assert.equal(detail.categories.find(c=>c.id===1).section_id,id);
 let grouped=(await f.forum(null,null,{view:'section',id})).data;
 assert.equal(grouped.section.name,section.name);assert.deepEqual(grouped.categories.map(c=>c.id),[1]);
 assert.equal(grouped.categories[0].topic_count,1);
 assert.equal((await f.forum(null,null,{view:'section',id:99999})).status,404);
 assert.equal((await f.forum(null,null,{view:'section',id:'invalid'})).status,404);
 assert.equal((await f.forum('owner',{...section,id,name:'Renamed section',position:10})).status,200);
 assert.equal((await f.forum(null,null,{view:'topic',id:topicId})).data.sections.find(s=>s.id===id).name,'Renamed section');
 // An older open admin tab must not silently move a forum back to the default group.
 const {sectionId,...legacyCategory}=category;
 assert.equal((await f.forum('owner',legacyCategory)).status,200);
 assert.equal((await f.forum(null,null,{view:'list',category:1})).data.categories.find(c=>c.id===1).section_id,id);
 assert.equal((await f.forum('owner',{...category,id:null,name:'New forum',position:30})).status,200);
 assert.equal((await f.forum('owner',{...category,id:2,name:'Decks',position:-20})).status,200);
 let ordered=(await f.forum(null,null,{view:'section',id})).data.categories;
 assert.deepEqual(ordered.map(c=>c.name),['Decks','Gameplay','New forum']);
 assert.equal((await f.forum('owner',{...category,position:-30})).status,200);
 ordered=(await f.forum(null,null,{view:'section',id})).data.categories;
 assert.deepEqual(ordered.map(c=>c.name),['Gameplay','Decks','New forum']);
 assert.deepEqual((await f.forum('owner',null,{view:'admin'})).data.sections.map(s=>s.id),[1,id]);
 assert.equal((await f.forum('owner',{...category,id:4,name:'Announcements',readOnly:false})).status,200);
 assert.equal((await f.forum('reader',{...topic,categoryId:4})).status,403);
 assert.equal((await f.forum('owner',{...category,archived:true})).status,200);
 assert.equal((await f.forum('reader',topic)).status,400);
 assert.equal((await f.forum(null,null,{view:'topic',id:topicId})).status,200);
});



test('account saves reject new Hi-Tech Allies while existing invalid decks remain repairable',async()=>{
 const {catalog}=await import('../public/cards/catalog.js');
 const {createDeck,snapshot}=await import('../public/decks/store.js');
 const f=await fixture();await f.register('alice');
 const call=async data=>{const r=await decksRequest(new Request('https://dragonball.test/api/decks',{method:data?'POST':'GET',headers:{Cookie:f.cookies.alice,Origin:'https://dragonball.test','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),f.env);return {status:r.status,data:await r.json()};};
 const owner=(await call()).data;
 const ht=catalog.find(c=>c.rarity==='Hi-Tech'),deck=createDeck();
 let version=0;
 const save=async decks=>{const r=await call({userId:owner.userId,version,data:{decks,active:decks[0]?.id||null}});if(r.status===200)version=r.data.version;return r;};
 for(const zone of ['cards','senseiDeck']){
  deck[zone]=[{id:ht.id,name:ht.name,type:'Setup',qty:1}];
  const rejected=await save([deck]);assert.equal(rejected.status,400);assert.match(rejected.data.error,/Hi-Tech.*cannot be used as Allies/);
  deck[zone]=[];
 }
 deck.personalities[1]=snapshot(ht);assert.equal((await save([deck])).status,200);
 // Simulate a deck saved before this restriction, without silently deleting cards.
 deck.cards=[{id:ht.id,name:ht.name,qty:2}];
 f.env.DB.prepare('UPDATE account_decks SET data=? WHERE user_id=?').bind(JSON.stringify({decks:[deck],active:deck.id}),owner.userId).run();
 const other=createDeck();assert.equal((await save([deck,other])).status,200);
 deck.cards.push({id:ht.id,name:ht.name,qty:1});assert.equal((await save([deck,other])).status,400);deck.cards.pop();
 deck.cards[0].qty=1;assert.equal((await save([deck,other])).status,200);
 deck.cards[0].qty=2;assert.equal((await save([deck,other])).status,400);deck.cards[0].qty=1;
 const duplicate={...structuredClone(deck),id:'copied-invalid-deck'};assert.equal((await save([deck,other,duplicate])).status,400);
 deck.cards=[];assert.equal((await save([deck,other])).status,200);
 assert.equal((await call()).data.data.decks[0].cards.length,0);
});

test('account saves enforce Deceptive Moves in both zones before publishing a deck', async () => {
 const {catalog} = await import('../public/cards/catalog.js');
 const {createDeck, snapshot} = await import('../public/decks/store.js');
 const card = catalog.find(card => card.id === 'majin-buu-p4-deceptive-moves');
 const deck = createDeck();
 deck.visibility = 'public';
 const f = await fixture();
 await f.register('alice');
 const request = async body => {
  const options = {headers:{Cookie:f.cookies.alice, Origin:'https://dragonball.test', 'Content-Type':'application/json'}};
  if (body) Object.assign(options, {method:'POST', body:JSON.stringify(body)});
  const response = await decksRequest(new Request('https://dragonball.test/api/decks', options), f.env);
  return {status:response.status, data:await response.json()};
 };
 const {data:owner} = await request();
 const save = version => request({userId:owner.userId, version, data:{decks:[deck], active:deck.id}});
 deck.tokui = 'Red';
 for (const zone of ['cards','senseiDeck']) {
  deck[zone] = [snapshot(card)];
  const rejected = await save(0);
  assert.equal(rejected.status, 400);
  assert.match(rejected.data.error, /Deceptive Moves.*Red Tokui-Waza/);
  assert.equal((await request()).data.version, 0);
  deck[zone] = [];
 }
 deck.tokui = 'Blue';
 deck.cards = [snapshot(card)];
 const allowed = await save(0);
 assert.equal(allowed.status, 200);
 assert.ok(allowed.data.shares[deck.id]);
});

test('GT Backer survives account and public saves; forged fields and invalid selections never persist',async()=>{
 const {gtFixture}=await import('./support/gt-backer-fixture.js');
 const {createBackerSystem}=await import('../public/cards/gt-backers.js');
 const f=await fixture(),gt=gtFixture(),backers=createBackerSystem(gt.catalog);await f.register('gtplayer');
 const call=async(body,share)=>{const response=await decksRequest(new Request('https://dragonball.test/api/decks'+(share?'?share='+share:''),{method:body?'POST':'GET',headers:{Cookie:share?'':f.cookies.gtplayer,Origin:'https://dragonball.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{backers});return {status:response.status,data:await response.json()};};
 const owner=(await call()).data;
 gt.deck.backer={id:gt.backer.id,name:'Forged name',image:'javascript:alert(1)',gtBacker:{pur:99}};
 const payload={userId:owner.userId,version:0,data:{decks:[gt.deck],active:gt.deck.id}};
 const saved=await call(payload);assert.equal(saved.status,200,JSON.stringify(saved));
 const stored=(await call()).data.data.decks[0];assert.equal(stored.backer.name,gt.backer.name);assert.equal(stored.backer.image,gt.backer.image);assert.equal(stored.backer.gtBacker,undefined);
 const shared=await call(null,saved.data.shares[gt.deck.id]);assert.deepEqual(shared.data.deck.backer,stored.backer);
 payload.version=1;gt.deck.backer.id='unknown';assert.equal((await call(payload)).status,400);assert.equal((await call()).data.version,1);
 gt.deck.backer=null;assert.equal((await call(payload)).status,200); // Incomplete drafts remain editable.
});

test('card view is saved across sessions, scoped to the account, and independent of finish',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const session=async who=>(await f.auth(who,'session')).data.user;
 const alice=await session('alice');assert.equal(alice.cardView,'v3');
 assert.equal((await f.auth('alice','card-view',{userId:alice.id,cardView:'classic'})).status,200);
 await f.auth('tablet','login',{username:'alice',password:'My private password 123!'});
 assert.equal((await session('tablet')).cardView,'classic');
 assert.equal((await session('bob')).cardView,'v3');
 assert.equal((await f.auth('alice','card-finish')).data.finish,'foil');
 assert.equal((await f.auth('bob','card-view',{userId:alice.id,cardView:'classic'})).status,409);
 assert.equal((await f.auth('guest','card-view',{userId:alice.id,cardView:'classic'})).status,401);
 assert.equal((await f.auth('alice','card-view',{userId:alice.id,cardView:'other'})).status,400);
 assert.equal((await f.auth('alice','card-view',{userId:alice.id,cardView:'v3'},'https://other.test')).status,403);
 await f.auth('tablet','card-view',{userId:alice.id,cardView:'v3'});
 assert.equal((await session('alice')).cardView,'v3');
});

test('account decks require exact gatefold partners and preserve older stacks for repair', async()=>{
 const {createDeck,addCard,snapshot}=await import('../public/decks/store.js');
 const {catalog}=await import('../public/cards/catalog.js');
 const byNumber=n=>catalog.find(c=>c.set==='Majin Buu Saga' && c.number===String(n));
 const f=await fixture();await f.register('alice');
 const call=async data=>decksRequest(new Request('https://dragonball.test/api/decks',{method:data?'POST':'GET',headers:{Cookie:f.cookies.alice,Origin:'https://dragonball.test','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),f.env);
 const owner=await (await call()).json();
 const deck=createDeck(),data={active:deck.id,decks:[deck]};
 let version=owner.version;
 const save=async()=>{const response=await call({userId:owner.userId,version,data});const json=await response.json();if(response.ok)version=json.version;return {status:response.status,json};};
 deck.personalities[0]=snapshot(byNumber(197));deck.personalities[1]=snapshot(byNumber(200));
 assert.equal((await save()).status,400);
 // A pre-rule private deck must stay readable; other decks can still sync.
 f.env.DB.prepare('INSERT INTO account_decks(user_id,data,version,updated_at) VALUES(?,?,?,?)').bind(owner.userId,JSON.stringify(data),version,new Date().toISOString()).run();
 data.decks.push(createDeck());assert.equal((await save()).status,200);
 deck.visibility='public';assert.equal((await save()).status,400);
 deck.visibility='private';deck.personalities[1]=null;assert.equal((await save()).status,200);
 addCard(deck,byNumber(198));deck.visibility='public';assert.equal((await save()).status,200);
});

test('public link previews exclude hidden topics, restrict news to announcements, and do not count a view',async()=>{
 const {publicTopic}=await import('../src/community/topic-page.js');
 const f=await fixture();await f.register('reader');
 const post=(await f.forum('reader',topic)).data;
 const db=f.env.DB;
 assert.equal(publicTopic(db,post.id,false).title,topic.title);
 assert.equal(publicTopic(db,post.id,true),null);
 assert.equal(db.prepare('SELECT view_count FROM forum_topics WHERE id=?').bind(post.id).first().view_count,0);
 db.prepare('UPDATE forum_topics SET category_id=4 WHERE id=?').bind(post.id).run();
 assert.equal(publicTopic(db,post.id,true).title,topic.title);
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(post.id).run();
 assert.equal(publicTopic(db,post.id,false),null);assert.equal(publicTopic(db,post.id,true),null);
});

test('post reports are private staff alerts with an optional message and individual read state', async()=>{
 const f=await fixture();
 for(const user of ['owner','reader','helper','author'])await f.register(user);
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 const setRole=role=>f.env.DB.prepare('UPDATE auth_accounts SET role=? WHERE username=?').bind(role,'helper').run();
 setRole('moderator');
 const id=(await f.forum('author',topic)).data.id;
 const reply=(await f.forum('author',{action:'reply',id,body:'A reply'})).data.id;
 const report={action:'report',kind:'reply',id:reply,message:'Please review this reply.'};
 const before=await f.forum(null,report);assert.equal(before.status,401);
 assert.equal((await f.forum('reader',report)).status,200);
 assert.equal((await f.forum('reader',report)).status,200);
 assert.equal((await f.forum('reader',{action:'report',kind:'topic',id})).status,200);
 for(const who of ['owner','helper']){
   const alerts=await f.forum(who,null,{view:'alerts'});assert.equal(alerts.data.notifications,2);
   const list=(await f.forum(who,null,{view:'reports'})).data.reports;
   assert.equal(list.length,2);assert.equal(list[0].message,'');
   assert.equal(list[1].message,report.message);assert.equal(list[1].reporter,'reader');assert.equal(list[1].topic_id,id);assert.equal(list[1].reply_id,reply);
 }
 for(const who of ['reader','author',null])assert.equal((await f.forum(who,null,{view:'reports'})).status,403);
 const rid=(await f.forum('owner',null,{view:'reports'})).data.reports[0].id;
 assert.equal((await f.forum('reader',{action:'reportRead',id:rid})).status,403);
 assert.equal((await f.forum('owner',{action:'reportRead',id:rid})).status,200);
 assert.equal((await f.forum('owner',null,{view:'notifications'})).data.unreadReports,1);
 assert.equal((await f.forum('owner',null,{view:'notifications',summary:1})).data.unreadCount,1);
 assert.equal((await f.forum('owner',{action:'notificationsRead',all:true})).status,200);
 assert.equal((await f.forum('owner',null,{view:'alerts'})).data.notifications,0);
 assert.equal((await f.forum('helper',null,{view:'alerts'})).data.notifications,2);
 setRole('member');
 assert.equal((await f.forum('helper',null,{view:'reports'})).status,403);
 assert.equal((await f.forum('helper',null,{view:'alerts'})).data.notifications,0);
 f.env.DB.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(reply).run();
 assert.equal((await f.forum('author',report)).status,404);
 assert.equal((await f.forum('owner',{action:'topicDelete',id})).status,200);
 assert.deepEqual((await f.forum('owner',null,{view:'reports'})).data.reports,[]);
});

test('forum sorting keeps pins first and uses visible posts, topic likes and the current member',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T12:00:00Z')});
 const f=await fixture(),db=f.env.DB;
 const members={};
 for(const name of ['alice','bob','carol']){
   await f.register(name);
   members[name]=(await f.auth(name,'session')).data.user.memberId;
 }
 const {alice,bob,carol}=members;
 const daysAgo=n=>new Date(Date.now()-n*86400000).toISOString();
 for(const [id,author,title,age,views] of [[1,carol,'Welcome',100,0],[2,alice,'Gamma',20,80],[3,bob,'Beta',1,10],[4,alice,'alpha',14,30]]){
   db.prepare('INSERT INTO forum_topics(id,member_id,category_id,title,body,created_at,updated_at,pinned,view_count) VALUES(?,?,1,?,?,?,?,?,?)')
     .bind(id,author,title,'Post',daysAgo(age),daysAgo(age),Number(id===1),views).run();
 }
 for(const [id,author,age,hidden] of [[4,alice,10,0],[4,carol,8,0],[2,bob,0.25,0],[3,alice,0,1]]){
   db.prepare('INSERT INTO forum_replies(topic_id,member_id,body,created_at,hidden) VALUES(?,?,?,?,?)').bind(id,author,'Reply',daysAgo(age),hidden).run();
   db.prepare('UPDATE forum_topics SET updated_at=? WHERE id=?').bind(daysAgo(age),id).run();
 }
 for(const [kind,id,member] of [['topic',3,alice],['topic',3,carol],['topic',2,bob],['reply',4,bob]]){
   db.prepare('INSERT INTO forum_likes(kind,post_id,member_id) VALUES(?,?,?)').bind(kind,id,member).run();
 }
 db.prepare('INSERT INTO forum_follows(topic_id,member_id) VALUES(4,?)').bind(bob).run();
 const ids=async(params,who=null)=>{
   const {status,data}=await f.forum(who,null,{view:'list',category:1,...params});
   assert.equal(status,200,data.error);
   assert.equal(data.total,data.topics.length);
   return data.topics.map(row=>row.id);
 };
 for(const [sort,expected] of Object.entries({
   updated:[1,2,3,4],title:[1,4,3,2],start:[1,3,4,2],views:[1,2,4,3],helpful:[1,3,2,4],replies:[1,4,2,3]
 }))assert.deepEqual(await ids({sort}),expected,sort);
 assert.deepEqual(await ids({sort:'title',direction:'desc'}),[1,2,3,4]);
 assert.deepEqual(await ids({sort:'views',direction:'asc',filter:'all'}),[1,3,4,2]);
 assert.deepEqual(await ids({filter:'unanswered'}),[1,3]);
 assert.deepEqual(await ids({filter:'mine'},'bob'),[3]);
 assert.deepEqual(await ids({filter:'participated'},'bob'),[2,3]);
 assert.deepEqual(await ids({filter:'participated'},'alice'),[2,4]);
 assert.deepEqual(await ids({filter:'followed'},'bob'),[4]);
 assert.deepEqual(await ids({filter:'followed'},'alice'),[]);
 db.prepare('INSERT INTO forum_category_follows(category_id,member_id) VALUES(1,?)').bind(bob).run();
 assert.deepEqual(await ids({filter:'followed',lastReply:10,sort:'views',direction:'asc'},'bob'),[3,4,2]);
 assert.deepEqual(await ids({lastReply:'today'}),[2]);
 assert.deepEqual(await ids({lastReply:'today',offset:480}),[]); // 06:00 UTC is yesterday in UTC−8.
 for(const days of [5,7,10,15,20,25,30,60,90]){
   assert.deepEqual(await ids({lastReply:days}),days<8?[2,3]:[2,3,4]);
 }
});

test('forum sorting and filtering apply to the entire category before paging in groups of 25',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');
 const member=(await f.auth('alice','session')).data.user.memberId;
 const add=(title,views,category=1,hidden=0)=>db.prepare(`INSERT INTO forum_topics
   (member_id,category_id,title,body,created_at,updated_at,view_count,hidden) VALUES(?,?,?,'Post','2026-01-01','2026-01-01',?,?)`)
   .bind(member,category,title,views,hidden).run().meta.last_row_id;
 const list=async page=>(await f.forum(null,null,{view:'list',category:1,sort:'views',filter:'unanswered',q:'GUIDE',page})).data;
 const best=add('Guide to the game',99);
 const answered=add('Answered guide',100);
 db.prepare("INSERT INTO forum_replies(topic_id,member_id,body,created_at) VALUES(?,?,'Reply','2026-01-02')").bind(answered,member).run();
 add('Other topic',101);
 add('Hidden guide',102,1,1);
 add('Another forum guide',103,2);
 const matching=[best];
 for(let i=1;i<25;i++)matching.push(add('Guide '+i,10));
 const single=await list(2);
 assert.deepEqual([single.total,single.page,single.totalPages,single.hasMore],[25,1,1,false]);
 matching.push(add('Guide 25',10));
 const first=await list(1),second=await list(2);
 assert.deepEqual([first.total,first.totalPages,first.topics.length,second.topics.length],[26,2,25,1]);
 assert.equal(first.topics[0].id,best);
 const ids=[...first.topics,...second.topics].map(row=>row.id);
 assert.deepEqual(ids.toSorted((a,b)=>a-b),matching);
 assert.deepEqual((await list(2)).topics.map(row=>row.id),ids.slice(25));
});

test('Game Bugs and Issues shows 25 visible topics per page after status filtering for guests and members',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('reader');
 const author=(await f.auth('reader','session')).data.user.memberId;
 const category=db.prepare('SELECT issue_category_id AS id FROM forum_settings').first().id;
 const add=db.prepare(`INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at,hidden)
   VALUES(?,?,?,'Report','2026-12-30','2026-12-30',?)`);
 const ids=[];
 for(let n=1;n<=51;n++){
   const id=add.bind(author,category,'Bug '+String(n).padStart(2,'0'),0).run().meta.last_row_id;
   ids.push(id);
   if(n>26)db.prepare("INSERT INTO forum_issue_status(topic_id,status) VALUES(?,'fixed')").bind(id).run();
 }
 add.bind(author,category,'Bug 00',1).run();
 for(const viewer of [null,'reader']){
   const list=async(page,issue)=>(await f.forum(viewer,null,{view:'list',category,sort:'title',page,...(issue?{issue}:{})})).data;
   const all=[];
   for(const page of [1,2,3]){
     const data=await list(page);
     assert.deepEqual([data.pageSize,data.total,data.totalPages,data.topics.length],[25,51,3,page===3?1:25]);
     all.push(...data.topics.map(t=>t.id));
   }
   assert.deepEqual(all,ids);
   const open=await list(2,'open'),fixed=await list(2,'fixed');
   assert.deepEqual([open.page,open.totalPages,open.total,open.topics[0].id],[2,2,26,ids[25]]);
   assert.deepEqual([fixed.page,fixed.totalPages,fixed.topics.length],[1,1,25]);
   assert.deepEqual(fixed.topics.map(t=>t.id),ids.slice(26));
 }
});

test('forum list rejects invalid sort parameters and requires a session for private filters',async()=>{
 const f=await fixture();
 const status=async params=>(await f.forum(null,null,{view:'list',category:1,...params})).status;
 for(const filter of ['mine','participated','followed','unread'])assert.equal(await status({filter}),401,filter);
 assert.equal(await status({lastReply:'login'}),401);
 for(const params of [{sort:'invalid'},{direction:'sideways'},{filter:'unknown'},{lastReply:'2'},{lastReply:'today',offset:9999}]){
   assert.equal(await status(params),400,JSON.stringify(params));
 }
});

test('advanced forum search matches only public posts by the displayed author, once per topic',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('reader');
 db.prepare(`INSERT INTO forum_members(id,user_id,author,created_at) VALUES
   ('a','private-a','Alice','2026-01-01'),('b','private-b','OriginalName','2026-01-01')`).run();
 db.prepare("INSERT INTO account_preferences(user_id,display_name,updated_at) VALUES('private-b','Blue Hero','2026-01-01')").run();
 db.prepare(`INSERT INTO forum_topics(id,category_id,member_id,title,body,created_at,updated_at,hidden,pinned,view_count) VALUES
   (1,1,'a','Red style','Energy deck','2026-05-01','2026-12-21',0,1,2),
   (2,2,'b','Blue style','Some deck ideas','2026-08-01','2026-11-21',0,0,35),
   (3,2,'a','Hidden secret','Energy deck','2026-08-02','2026-11-22',1,0,99)`).run();
 db.prepare(`INSERT INTO forum_replies(id,topic_id,member_id,body,created_at,hidden) VALUES
   (101,1,'b','Blue sword combo','2026-11-01',0),(102,1,'b','Blue sword strategy','2026-11-02',0),
   (103,1,'a','Hidden secret','2026-12-21',1),(104,2,'a','Energy sword','2026-11-21',0),
   (105,3,'b','Hidden secret','2026-11-22',0)`).run();
 const list=async(params,who=null)=>{
   const {status,data}=await f.forum(who,null,{view:'list',advanced:1,sort:'views',...params});
   assert.equal(status,200,data.error);
   assert.equal(data.total,data.topics.length);
   assert.doesNotMatch(JSON.stringify(data),/Hidden secret|OriginalName|private-[ab]|"body"/);
   return data.topics;
 };
 const ids=async params=>(await list(params)).map(t=>t.id);
 assert.deepEqual(await ids({q:'sword',advanced:0}),[]); // Existing title-only search.
 assert.deepEqual(await ids({q:'sword'}),[2,1]);
 assert.deepEqual(await ids({q:'blue',scope:'titles'}),[2]);
 assert.deepEqual(await ids({q:'blue',scope:'body'}),[1]);
 assert.deepEqual(await ids({q:'RED energy'}),[1]);
 assert.deepEqual(await ids({q:'blue energy'}),[]); // Different authors or posts cannot supply separate terms.
 assert.deepEqual(await ids({q:'red sword',match:'any',direction:'asc'}),[1,2]);
 assert.deepEqual(await ids({q:'sword',category:1,author:'Alice'}),[]);
 assert.deepEqual(await ids({q:'sword',author:'OriginalName'}),[]);
 assert.deepEqual(await ids({author:'@Blue',scope:'titles'}),[2]);
 assert.deepEqual(await ids({q:'secret'}),[]);
 assert.deepEqual(await ids({q:"%' OR 1=1 --"}),[]);
 assert.deepEqual(await ids({q:'% _',match:'any'}),[]);
 const [item]=await list({q:'blue sword',author:'@HeRo'},'reader');
 assert.equal(item.id,1);assert.equal(item.matched_reply_id,101);
 assert.equal(item.reply_count,2);assert.equal(item.updated_at,'2026-11-02');
 assert.equal((await list({q:'energy',category:1}))[0].matched_reply_id,null);
 assert.deepEqual(await ids({minReplies:2,maxReplies:2,maxViews:2}),[1]);
 assert.deepEqual(await ids({maxReplies:1,minViews:35}),[2]);
 assert.deepEqual(await ids({maxViews:0}),[]);
});

test('advanced date filters use creation and latest visible posts before sorting and pagination',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-31T12:00:00Z')});
 const f=await fixture(),db=f.env.DB;
 db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('a','alice','Alice','2024-01-01')").run();
 const insert=db.prepare(`INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at,view_count)
   VALUES('a',1,'Deck','Article body',?,'2026-12-31T01:00:00.000Z',?)`);
 for(const [i,date] of ['2025-12-30','2026-06-29','2026-06-30','2026-11-30','2026-12-26','2026-12-31'].entries()){
   insert.bind(date+'T12:00:00.000Z',i).run();
 }
 db.prepare(`INSERT INTO forum_replies(topic_id,member_id,body,created_at,hidden) VALUES
   (1,'a','visible','2026-12-29T18:00:00.000Z',0),(1,'a','hidden','2026-12-31T01:00:00.000Z',1)`).run();
 const list=async params=>(await f.forum(null,null,{view:'list',advanced:1,sort:'start',...params})).data;
 const ids=async params=>(await list(params)).topics.map(t=>t.id);
 for(const [created,total] of Object.entries({day:1,week:2,month:3,half:4,year:5,any:6})){
   assert.equal((await list({created})).total,total,created);
 }
 assert.deepEqual(await ids({created:'custom',createdTo:'2025-12-30',updated:'week'}),[1]);
 assert.deepEqual(await ids({updated:'day',sort:'views'}),[6]);
 assert.deepEqual(await ids({updated:'custom',updatedFrom:'2026-12-30',updatedTo:'2026-12-30',offset:-480}),[1]);
 assert.deepEqual(await ids({updated:'custom',updatedFrom:'2026-12-30',updatedTo:'2026-12-30',offset:0}),[]);
 for(let i=6;i<32;i++)insert.bind('2026-12-30T14:00:00.000Z',i).run();
 const page=await list({q:'article',minViews:6,created:'week',sort:'views',page:2});
 assert.deepEqual([page.total,page.totalPages,page.topics.length,page.topics[0].view_count],[26,2,1,6]);
});

test('advanced search validates filters without allowing moderation or private list access',async()=>{
 const f=await fixture();
 const status=async params=>(await f.forum(null,null,{view:'list',advanced:1,...params})).status;
 for(const params of [{scope:'everything'},{match:'unknown'},{minViews:'-2'},{minReplies:'3.2'},
   {minViews:2,maxViews:1},{maxReplies:'0 OR 1'},{created:'yesterday'},{updated:'custom'},
   {created:'custom',createdFrom:'2026-02-31'},{updated:'custom',updatedFrom:'2026-05-01',updatedTo:'2026-04-30'},
   {updated:'custom',updatedTo:'2026-05-01',offset:9999}]){
   assert.equal(await status(params),400,JSON.stringify(params));
 }
 assert.equal(await status({moderation:1}),403);
 assert.equal(await status({filter:'mine'}),401);
});

test('public directory binds one discussion per owner, counts visible replies, and revokes shares',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bobby');
 const call=async(who,query='',data)=>{
  const r=await decksRequest(new Request('https://dragonball.test/api/decks'+query,{method:data?'POST':'GET',
   headers:{Cookie:f.cookies[who]||'',Origin:'https://dragonball.test','Content-Type':'application/json'},
   ...(data?{body:JSON.stringify(data)}:{})}),f.env);
  return {status:r.status,...await r.json()};
 };
 const state={alice:await call('alice'),bobby:await call('bobby')};
 const save=async(who,decks)=>{
  const {userId,version}=state[who],r=await call(who,'',{userId,version,data:{active:null,decks},listPublic:true});
  if(r.status===200)state[who].version=r.version;
  return r;
 };
 const list=async(filter='')=>(await call(null,'?list=1'+filter)).decks;
 const deck={id:'deck',name:'First player',visibility:'private',tokui:'',personalities:[{id:'saiyan-158-goku',name:'spoofed'},null,null,null,null],cards:[],senseiDeck:[]};
 assert.equal((await save('alice',[deck])).status,200);
 deck.visibility='unlisted';
 const unlisted=await save('alice',[deck]);
 assert.equal((await call(null,'?share='+unlisted.shares.deck)).deck.discussion,null);
 assert.deepEqual(await list(),[]);
 deck.visibility='public';
 const a=await save('alice',[deck]),id=a.topics.deck;
 assert.equal(typeof id,'number');
 const b=await save('bobby',[{...deck,name:'Other player'}]);
 assert.notEqual(id,b.topics.deck);
 assert.equal((await list()).length,2);
 assert.equal((await list('&q=alice'))[0].portrait,'/arena/portraits/goku.webp');
 assert.equal((await list('&style=Blue')).length,0);
 const topic=async()=>f.forum(null,null,{view:'topic',id});
 const forumListing=async()=>(await f.forum(null,null,{view:'list',category:2})).data.topics.find(row=>row.id===id);
 const post=(await topic()).data.topic;
 assert.equal(post.category_id,2);
 assert.equal(post.deck.personalities[0].name,'Goku');
 assert.equal(post.deck.share_id,a.shares.deck);
 assert.equal(post.deck.format,'Focused Z');
 assert.equal((await forumListing()).deck_format,'Focused Z');
 assert.equal((await list('&q=alice'))[0].format,'Focused Z');
 assert.deepEqual(await list('&q=alice&format=expanded'),[]);
 assert.equal(post.can_edit,false);
 assert.equal((await f.forum('alice',{action:'topicEdit',id,title:'Hijack post',body:'Changed body'})).status,403);
 assert.equal((await f.forum('bobby',{action:'reply',id,body:'How does it play?'})).status,201);
 deck.name='Renamed by Alice';
 deck.cards=[{id:'baby-015-black-combat-defense',name:'Legacy card',qty:1}];
 const update=await save('alice',[deck]);
 assert.equal(update.topics.deck,id);
 assert.equal(update.shares.deck,a.shares.deck);
 assert.equal((await topic()).data.topic.title,deck.name);
 const rows=await list('&sort=comments');
 assert.equal(rows.length,2);
 assert.equal(rows[0].comments,1);
 assert.equal(rows[0].topic_id,id);
 assert.equal(rows[0].format,'Expanded');
 assert.deepEqual(await list('&format=expanded&sort=comments'),[rows[0]]);
 assert.deepEqual(await list('&format=z'),[rows[1]]);
 assert.equal(Object.hasOwn(rows[0],'data'),false);
 assert.equal((await topic()).data.topic.deck.format,'Expanded');
 const forumEntry=await forumListing();
 assert.equal(forumEntry.deck_format,'Expanded');
 assert.equal(forumEntry.title,deck.name);
 const shared=(await call(null,'?share='+a.shares.deck)).deck;
 assert.equal(shared.discussion.comments,1);
 assert.equal(shared.discussion.format,'Expanded');
 f.env.DB.prepare('UPDATE forum_replies SET hidden=1 WHERE topic_id=?').bind(id).run();
 assert.equal((await list('&q=Renamed'))[0].comments,0);
 deck.visibility='private';
 await save('alice',[deck]);
 assert.equal((await topic()).status,404);
 assert.equal((await call(null,'?share='+a.shares.deck)).status,404);
 assert.equal((await list()).length,1);
 deck.visibility='public';
 const again=await save('alice',[deck]);
 assert.notEqual(again.shares.deck,a.shares.deck);
 assert.equal(again.topics.deck,id);
 assert.equal((await topic()).status,200);
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 await save('alice',[{...deck,visibility:'private'}]);await save('alice',[deck]);
 assert.equal((await topic()).status,404);
 assert.deepEqual(await list('&q=Renamed'),[]);
 assert.deepEqual(await list('&format=expanded'),[]);
 await save('bobby',[]);
 assert.equal((await f.forum(null,null,{view:'topic',id:b.topics.deck})).status,404);
 assert.deepEqual(await list(),[]);
});

test('public deck format counts only matches when paging older listings',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('alice');
 const member=db.prepare('SELECT id,user_id FROM forum_members').first();
 const z={id:'saiyan-158-goku'},gt={id:'baby-015-black-combat-defense'};
 // Seed interleaved older listings without relying on the daily publishing limit.
 for(let i=0;i<50;i++){
  const id=String(i).padStart(2,'0');
  const deck={personalities:[],cards:i%2?[gt]:[z],senseiDeck:[],format:'Expanded'};
  const topic=db.prepare("INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at) VALUES(?,2,?,'','','')")
   .bind(member.id,'Deck '+id).run().meta.last_row_id;
  db.prepare('INSERT INTO public_decks(share_id,user_id,deck_id,data) VALUES(?,?,?,?)')
   .bind(id,member.user_id,id,JSON.stringify(deck)).run();
  db.prepare("INSERT INTO deck_discussions(user_id,deck_id,topic_id,listed,style) VALUES(?,?,?,1,'Red')")
   .bind(member.user_id,id,topic).run();
 }
 const list=async query=>{
  const response=await decksRequest(new Request('https://dragonball.test/api/decks?list=1&'+query),f.env);
  assert.equal(response.status,200);
  return response.json();
 };
 const query='format=gt&style=Red&q=alice&sort=name';
 const first=await list(query),last=await list(query+'&page=2');
 assert.equal(first.decks.length,24);
 assert.equal(first.hasMore,true);
 assert.equal(last.hasMore,false);
 assert.deepEqual([...first.decks,...last.decks].map(d=>d.share_id),Array.from({length:25},(_,i)=>String(2*i+1).padStart(2,'0')));
 for(const sort of ['name','comments','']){
  const filtered='format=gt&style=Red&q=alice&sort='+sort;
  const forwards=[...(await list(filtered)).decks,...(await list(filtered+'&page=2')).decks];
  const backwards=[...(await list(filtered+'&order=reverse')).decks,...(await list(filtered+'&order=reverse&page=2')).decks];
  assert.deepEqual(backwards,forwards.reverse());
 }
 assert.ok(first.decks.every(d=>d.format==='Focused GT'&&!Object.hasOwn(d,'data')));
 assert.deepEqual((await list('format=expanded')).decks,[]);
 assert.deepEqual((await list('format=gt&style=Blue')).decks,[]);
 assert.deepEqual(await list('format=unknown'),await list(''));
});

test('deck portrait colors follow the declared Tokui-Waza independently of the Mastery',async()=>{
 const f=await fixture();await f.register('alice');
 const request=async(query='',body)=>{
  const r=await decksRequest(new Request('https://dragonball.test/api/decks'+query,{
   method:body?'POST':'GET',headers:{Cookie:f.cookies.alice,Origin:'https://dragonball.test','Content-Type':'application/json'},
   body:JSON.stringify(body)
  }),f.env);
  assert.equal(r.status,200);return r.json();
 };
 const {userId,version}=await request();
 const deck={id:'paint',name:'Goku',visibility:'public',tokui:'Red',personalities:[{id:'saiyan-158-goku',name:'Goku'},null,null,null,null],
  mastery:{id:'cell-129-black-style-mastery',name:'Black Style Mastery'},cards:[],senseiDeck:[]};
 const save=version=>request('',{userId,version,data:{active:deck.id,decks:[deck]},listPublic:true});
 const listing=async()=>(await request('?list=1&style=Black')).decks[0];
 const first=await save(version);
 const red=await listing();
 assert.equal(red.colors[0],'#e91d27');
 deck.tokui='Saiyan';
 const next=await save(first.version);
 const green=await listing();
 assert.equal(green.portrait,'/arena/portraits/goku.webp');
 assert.equal(green.portrait,red.portrait);
 assert.equal(green.colors[0],'#30b477');
 const {deck:shared}=await request('?share='+red.share_id);
 const {data}=await f.forum(null,null,{view:'topic',id:red.topic_id});
 assert.deepEqual(shared.discussion.colors,green.colors);
 assert.deepEqual(data.topic.deck.colors,green.colors);
 deck.tokui='';
 await save(next.version);
 const {characterPalette}=await import('../public/arena-character.js');
 assert.deepEqual((await listing()).colors,characterPalette('goku'));
});

test('a deck avatar follows the canonical MP across saves, shares, the directory and forum',async()=>{
 const {portraitChoices}=await import('../public/arena-portraits.js');
 const f=await fixture();await f.register('alice');
 const request=async(query='',body)=>{
  const r=await decksRequest(new Request('https://dragonball.test/api/decks'+query,{
   method:body?'POST':'GET',headers:{Cookie:query?'':f.cookies.alice,Origin:'https://dragonball.test','Content-Type':'application/json'},
   body:JSON.stringify(body)
  }),f.env);
  assert.equal(r.status,200);return r.json();
 };
 const {userId}=await request();
 const mp={id:'saiyan-158-goku',name:'Vegeta'};
 const [base,form]=portraitChoices(mp);
 const deck={id:'portrait',name:'Hero',visibility:'public',tokui:'',personalities:[mp,null,null,null,null],
  avatarId:form.id,cards:[],senseiDeck:[]};
 const other={...deck,id:'other',avatarId:base.id,visibility:'unlisted'};
 let version=0;
 const save=async()=>{
  const saved=await request('',{userId,version,data:{active:deck.id,decks:[deck,other]},listPublic:true});
  version=saved.version;
  return saved;
 };
 const {shares,topics}=await save();
 const listed=async()=>(await request('?list=1')).decks[0];
 const saved=async()=>(await request()).data.decks;
 assert.deepEqual((await saved()).map(d=>d.avatarId),[form.id,base.id]);
 assert.equal((await request('?share='+shares.other)).deck.avatarId,base.id);
 assert.equal((await listed()).portrait,form.url);
 const {deck:shared}=await request('?share='+shares.portrait);
 assert.equal(shared.avatarId,form.id);
 assert.equal(shared.discussion.portrait,form.url);
 assert.equal(shared.discussion.hdPortrait,'/arena/portraits/hd/'+form.id+'.webp');
 const post=await f.forum(null,null,{view:'topic',id:topics.portrait});
 assert.equal(post.data.topic.deck.portrait,form.url);
 for(const bad of ['vegeta','https://example.org/portrait.webp',[form.id]]){
  deck.avatarId=bad;
  await save();
  assert.equal((await saved())[0].avatarId,undefined);
  assert.equal((await listed()).portrait,base.url);
 }
 deck.avatarId=form.id;
 deck.personalities=[{id:'unknown',type:'Main Personality',name:'Goku'},null,null,null,null];
 await save();
 assert.equal((await saved())[0].avatarId,undefined);
 assert.equal((await listed()).portrait,null);
 // A legal Kid Trunks / Trunks stack can have different portraits at levels
 // 1 and 3. Simulate an older listing whose summary cached the third card.
 deck.personalities=[{id:'kid-buu-053-kid-trunks-teenager',name:'Kid Trunks'},null,
  {id:'trunks-187-super-saiyan-trunks',name:'Trunks'},null,null];
 delete deck.avatarId;
 await save();
 f.env.DB.prepare('UPDATE deck_discussions SET personality=? WHERE topic_id=?')
  .bind(deck.personalities[2].id,topics.portrait).run();
 assert.equal((await listed()).portrait,portraitChoices(deck.personalities[0])[0].url);
});

test('legacy links remain unlisted and forum restrictions roll back failed publication',async()=>{
 const f=await fixture();await f.register('alice');
 const user=(await f.auth('alice','session')).data.user;
 const call=async data=>{
  const response=await decksRequest(new Request('https://dragonball.test/api/decks',{method:data?'POST':'GET',
    headers:{Origin:'https://dragonball.test',Cookie:f.cookies.alice,'Content-Type':'application/json'},
    ...(data?{body:JSON.stringify({userId:user.id,version:0,data,listPublic:true})}:{})}),f.env);
  return {status:response.status,...await response.json()};
 };
 await call();
 const deck={id:'deck',name:'Older link',visibility:'public',tokui:'',personalities:Array(5).fill(null),cards:[],senseiDeck:[]};
 const data={active:null,decks:[deck]};
 const db=f.env.DB;
 db.prepare('INSERT INTO account_decks VALUES(?,?,0,?)').bind(user.id,JSON.stringify(data),new Date().toISOString()).run();
 db.prepare("INSERT INTO public_decks VALUES('older',?,'deck',?)").bind(user.id,JSON.stringify(deck)).run();
 assert.equal((await call()).data.decks[0].visibility,'unlisted');
 db.prepare('UPDATE forum_settings SET posting_open=0').run();
 assert.equal((await call(data)).status,403);
 db.prepare('UPDATE forum_settings SET posting_open=1').run();
 db.prepare('UPDATE forum_members SET banned=1 WHERE user_id=?').bind(user.id).run();
 assert.equal((await call(data)).status,403);
 db.prepare('UPDATE forum_members SET banned=0 WHERE user_id=?').bind(user.id).run();
 assert.equal((await call({active:null,decks:Array.from({length:11},(_,i)=>({...deck,id:String(i)}))})).status,429);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM deck_discussions').first().n,0);
 assert.equal((await call()).version,0);
 const listed=await call(data);
 assert.equal(listed.shares.deck,'older');
 assert.ok(listed.topics.deck);
});

test('official OCG decks publish once with independent shares, PNG codes and discussions',async()=>{
 const {publishOfficialDecks}=await import('../src/community/official-decks.js');
 const avatar='/assets/news/navigation-logo-456.webp';
 const {catalog}=await import('../public/cards/catalog.js');
 const {encodeDeck,decodeDeck}=await import('../public/decks/deck-code.js');
 const {exportDeck,deckSize}=await import('../public/decks/store.js');
 const {parseDeck}=await import('../public/game.js');
 const f=await fixture(),db=f.env.DB;
 const get=async params=>{
  const response=await decksRequest(new Request('https://dragonball.test/api/decks?'+params),f.env);
  assert.equal(response.status,200);
  return response.json();
 };
 db.prepare('UPDATE forum_settings SET posting_open=0').run();
 assert.throws(()=>publishOfficialDecks(db),/unavailable/);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_members').first().n,0);
 db.prepare('UPDATE forum_settings SET posting_open=1').run();
 assert.equal(publishOfficialDecks(db),true);
 const publisher=db.prepare("SELECT * FROM forum_members WHERE user_id='publisher:dragonballocg'").first();
 assert.equal(publisher.avatar_url,avatar);
 assert.equal(publishOfficialDecks(db),false);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM auth_accounts').first().n,0);
 const {decks}=await get('list=1');
 assert.equal(decks.length,10);
 assert.deepEqual((await get('list=1&style=Non-Tokui-Waza')).decks.map(deck=>deck.title),['Mai Non-Tokui-Waza']);
 for(const field of ['title','share_id','topic_id'])assert.equal(new Set(decks.map(d=>d[field])).size,10);
 for(const info of decks){
  assert.equal(info.author,'Dragon Ball OCG');
  assert.match(info.portrait,/^\/arena\/portraits\//);
  if(info.character==='goku')assert.equal(info.mastery.name,'Black Energetic Mastery');
  const {deck}=await get('share='+info.share_id);
  assert.equal(deck.discussion.topic_id,info.topic_id);
  assert.equal(info.format,info.title==='Saiyan Gohan'?'Focused Z':'Expanded');
  assert.equal(deck.discussion.format,info.format);
  assert.equal(deck.name,info.title);
  assert.equal(deckSize(deck),info.card_count);
  assert.deepEqual(parseDeck(exportDeck(deck)).warnings,[]);
  const imported=await decodeDeck(await encodeDeck(deck),catalog);
  assert.equal(imported.visibility,'private');
  assert.deepEqual(exportDeck(imported),exportDeck(deck));
  const {data}=await f.forum(null,null,{view:'topic',id:info.topic_id});
  assert.equal(data.topic.author,info.author);
  assert.equal(data.topic.avatar_url,avatar);
  assert.equal(data.topic.deck.share_id,info.share_id);
  assert.equal(data.topic.deck.format,info.format);
 }
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(decks[0].topic_id).run();
 // Simulate a deployment from before the publisher had an avatar and a member
 // with the same display name. Only the original publisher may be updated.
 db.prepare("UPDATE forum_members SET avatar_url='' WHERE id=?").bind(publisher.id).run();
 db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('other','other',?,?)")
   .bind(publisher.author,publisher.created_at).run();
 assert.equal(publishOfficialDecks(db),false);
 assert.deepEqual(db.prepare('SELECT * FROM forum_members WHERE id=?').bind(publisher.id).first(),publisher);
 assert.equal(db.prepare("SELECT avatar_url FROM forum_members WHERE id='other'").first().avatar_url,'');
 assert.equal((await f.forum(null,null,{view:'member',id:publisher.id})).data.member.avatar_url,avatar);
 assert.deepEqual((await get('list=1')).decks,decks.slice(1));
 // The release marker and publisher identity must agree.
 db.prepare("UPDATE auth_settings SET value='other' WHERE key='official-decks-2026-12-24'").run();
 db.prepare("UPDATE forum_members SET avatar_url='' WHERE id=?").bind(publisher.id).run();
 assert.equal(publishOfficialDecks(db),false);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM forum_members WHERE avatar_url<>''").first().n,0);
});

test('Arena reports persist a bounded public log with server identity and admin-only access', async () => {
  const f = await fixture();
  await f.register('alice');
  await f.auth('alice','claim-owner',{code:'test-owner-code'});
  await f.register('bob');
  await f.auth('bob','profile',{displayName:'Player B'});
  arenaReportsSchema(f.env.DB);
  const origin = 'https://dragonball.test';
  const request = (who, path, body, source=origin) => arenaReportsRequest(new Request(origin + path, {
    method:body === undefined ? 'GET' : 'POST',
    headers:{Origin:source, Cookie:f.cookies[who] || '', 'Content-Type':'application/json'},
    body:JSON.stringify(body)
  }),f.env);
  const admin = '/api/admin/arena-reports', post = '/api/arena-reports';
  const player = {name:'Bob', personality:'Goku', level:1, anger:0, stages:7, handCount:2, deckCount:45};
  const event = {at:Date.now(), text:'Bob used a power.'};
  const payload = {
    mode:'multiplayer', format:'expanded', phase:'Combat', turnNumber:3, version:17,
    status:'playing', seat:1, matchId:crypto.randomUUID(), lastError:'Choose a valid target.',
    comment:'  Cannot select this ally.  ', reporter:'alice', createdAt:1, room:'private',
    players:[{...player,name:'Sam'}, {...player,hand:['private']}],
    log:[{...event,secret:'private'}, {at:event.at,text:'Bob : private chat'}]
  };
  assert.equal((await request('guest',admin)).status,401);
  assert.equal((await request('bob',post,payload,'https://evil.test')).status,403);
  assert.equal((await request('bob',post,{...payload,seat:2})).status,400);
  assert.equal((await request('bob',post,{...payload,log:Array(81).fill(event)})).status,400);
  assert.equal((await request('bob',post,{...payload,comment:'x'.repeat(2001)})).status,400);
  assert.equal((await request('bob',post,{...payload,comment:'x'.repeat(170000)})).status,413);
  const saved = await request('bob',post,payload);
  assert.equal(saved.status,201);
  const {id} = await saved.json();
  const detail = admin + '?id=' + id;
  assert.equal((await request('bob',admin)).status,403);
  assert.equal((await request('bob',detail)).status,403);
  assert.equal((await request('guest',detail)).status,401);
  assert.equal((await request('alice',admin+'?id=0')).status,400);
  assert.equal((await request('alice',admin+'?id=999')).status,404);
  arenaReportsSchema(f.env.DB);
  const opened = await request('alice',detail);
  assert.equal(opened.headers.get('Cache-Control'),'no-store');
  const {report} = await opened.json();
  assert.equal(report.reporter,'Player B');
  assert.ok(report.createdAt > 1);
  assert.equal(report.comment,'Cannot select this ally.');
  assert.equal(report.lastError,payload.lastError);
  assert.deepEqual(report.log,[event]);
  assert.deepEqual(report.players[1],player);
  assert.doesNotMatch(JSON.stringify(report),/private/);

  for (let i=0; i<20; i++) {
    const guest = await request('guest',post,{...payload,comment:'',mode:'practice'});
    assert.equal(guest.status,201);
  }
  const first = await (await request('alice',admin)).json();
  assert.equal(first.reports.length,20);
  assert.equal(first.reports[0].reporter,'Guest');
  assert.equal(first.reports[0].comment,'');
  assert.equal(first.reports[0].log,undefined);
  assert.equal(first.nextBefore,id+1);
  const last = await (await request('alice',admin+'?before='+first.nextBefore)).json();
  assert.deepEqual(last.reports.map(r=>r.id),[id]);
  assert.equal(last.nextBefore,null);
});

async function reportFixture() {
  const f=await fixture(), db=f.env.DB;
  for(const name of ['staff','player','other'])await f.register(name);
  await f.auth('staff','claim-owner',{code:'test-owner-code'});
  const origin='https://dragonball.test';
  const request=async (who,path,data,source=origin)=>{
    const response=await arenaReportsRequest(new Request(origin+path,{
      method:data?'POST':'GET',headers:{Origin:source,Cookie:f.cookies[who]||'','Content-Type':'application/json'},
      body:JSON.stringify(data)
    }),f.env);
    return {status:response.status,...await response.json()};
  };
  const payload={mode:'practice',format:'z',phase:'Combat',turnNumber:2,version:7,status:'playing',seat:0,
    players:[{name:'Private player stats',personality:'Goku',level:3,anger:2,stages:4,handCount:1,deckCount:40}],
    log:[{at:Date.now(),text:'Private log'}],lastError:'Private error',matchId:'Private match ID',
    comment:'Opponent stayed at Level 3.',reporter:'other',reporter_id:'other'};
  const reports='/api/arena-reports', admin='/api/admin/arena-reports';
  const inbox=async who=>(await f.forum(who,null,{view:'notifications'})).data;
  return {...f,db,request,payload,reports,admin,inbox};
}

test('private Arena report replies notify both sides, keep logs admin-only and survive display name changes',async()=>{
  const {db,request,payload,reports,admin,inbox,forum,auth}=await reportFixture();
  arenaReportsSchema(db);
  const {id,linked}=await request('player',reports,payload);
  assert.equal(linked,true);
  const detail=reports+'?id='+id, manage=admin+'?id='+id;
  await auth('player','profile',{displayName:'Changed name'});
  await auth('other','profile',{displayName:'player'});
  assert.equal((await request('guest',reports)).status,401);
  assert.equal((await request('guest',detail,{body:'Hi'})).status,401);
  assert.deepEqual((await request('other',reports)).reports,[]);
  assert.equal((await request('other',detail)).status,404);
  assert.equal((await request('other',detail,{body:'Mine'})).status,404);
  assert.equal((await request('player',manage,{body:'Staff'})).status,403);
  assert.equal((await request('staff',manage,{body:'Invalid'},'https://other.test')).status,403);
  for (const body of ['  ','x'.repeat(2001),4])
    assert.equal((await request('staff',manage,{body})).status,400);
  const original=await request('staff',manage);
  assert.equal(original.thread.recipient,'Changed name');
  assert.equal(original.report.lastError,payload.lastError);
  assert.equal(original.report.reporter,'player');
  assert.equal((await request('staff',manage,{body:'Fixed',confirmMemberId:'other'})).status,409);
  const update=await request('staff',manage,{body:'  Fixed <today>.  ',isAdmin:false});
  assert.equal(update.status,201);
  assert.equal(update.thread.comments[0].body,'Fixed <today>.');
  assert.equal(update.thread.comments[0].isAdmin,true);
  assert.equal((await inbox('staff')).unreadCount,0);
  assert.equal((await inbox('other')).unreadCount,0);
  const first=await inbox('player'),alert=first.notifications[0];
  assert.equal(first.unreadCount,1);
  assert.equal(alert.url,'/forums/#game-issues?reports=mine&report='+id);
  assert.equal(alert.reason,'report-update');
  assert.doesNotMatch(JSON.stringify(first),/Fixed|Opponent stayed|Private/);
  assert.equal((await forum('player',null,{view:'alerts'})).data.notifications,1);
  assert.equal((await forum('player',{action:'notificationsRead',ids:[alert.id]})).data.unreadCount,0);
  assert.deepEqual((await request('player',reports)).reports.map(r=>r.id),[id]);
  const mine=await request('player',detail);
  assert.doesNotMatch(JSON.stringify(mine),/Private|reporter_id|lastError|players|matchId|memberId/);
  assert.deepEqual(mine.thread,update.thread);
  const response=await request('player',detail,{body:'Works now.',isAdmin:true,author:'staff'});
  assert.equal(response.status,201);
  assert.equal(response.thread.comments[1].author,'Changed name');
  assert.equal(response.thread.comments[1].isAdmin,false);
  const reply=(await inbox('staff')).notifications[0];
  assert.equal(reply.url,'/forums/#game-issues?reports=admin&report='+id);
  assert.equal(reply.reason,'report-reply');
  assert.equal((await inbox('other')).unreadCount,0);
  assert.equal((await request('staff',manage)).thread.comments.length,2);
  await request('staff',manage,{body:'Thanks.'});
  assert.equal((await forum('player',{action:'notificationsRead',ids:[alert.id]})).data.unreadCount,1);
  assert.equal((await inbox('player')).notifications.length,1);
  assert.equal((await request('staff',manage)).thread.comments.length,3);
  db.prepare("UPDATE auth_accounts SET role='member' WHERE username='staff'").run();
  assert.equal((await inbox('staff')).unreadCount,0);
  assert.equal((await request('staff',manage)).status,403);
});

test('older Arena reports require an admin-confirmed unique account and save replies atomically with their alerts',async()=>{
  const {db,request,admin,reports,auth,inbox,payload}=await reportFixture();
  db.prepare(`CREATE TABLE arena_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL,
    reporter TEXT NOT NULL, comment TEXT NOT NULL, mode TEXT NOT NULL, format TEXT NOT NULL,
    turn_number INTEGER NOT NULL, phase TEXT NOT NULL, details TEXT NOT NULL)`).run();
  db.prepare("INSERT INTO arena_reports VALUES(3,?,'player','Original report','practice','z',3,'Combat','{}')").bind(Date.now()).run();
  arenaReportsSchema(db);
  arenaReportsSchema(db);
  const detail=admin+'?id=3', mine=reports+'?id=3';
  const {memberId}=(await auth('player','session')).data.user;
  const data={body:'Update',confirmMemberId:memberId};
  assert.equal((await request('player',mine)).status,404);
  assert.deepEqual((await request('staff',detail)).thread.candidate,{memberId,name:'player'});
  assert.equal((await request('staff',detail,{body:'Hi'})).status,409);
  assert.equal((await request('player',mine,data)).status,404);
  await auth('other','profile',{displayName:'PLAYER'});
  assert.equal((await request('staff',detail)).thread.canReply,false);
  assert.equal((await request('staff',detail,data)).status,409);
  await auth('other','profile',{displayName:'Another'});
  db.prepare("CREATE TRIGGER fail_notice BEFORE INSERT ON forum_notifications BEGIN SELECT RAISE(ABORT,'unavailable'); END").run();
  assert.equal((await request('staff',detail,data)).status,503);
  assert.equal((await request('player',mine)).status,404);
  assert.deepEqual((await request('staff',detail)).thread.comments,[]);
  db.prepare('DROP TRIGGER fail_notice').run();
  const posted=await request('staff',detail,data);
  assert.equal(posted.status,201);
  assert.equal(posted.thread.candidate,null);
  assert.equal((await request('player',mine)).report.comment,'Original report');
  assert.equal((await inbox('player')).unreadCount,1);
  assert.equal((await request('staff',detail,data)).status,409);
  const guest=await request('guest',reports,payload);
  assert.equal(guest.linked,false);
  const guestPath=admin+'?id='+guest.id;
  assert.equal((await request('staff',guestPath)).thread.canReply,false);
  assert.equal((await request('staff',guestPath,data)).status,409);
  for(let n=0;n<31;n++)db.prepare('INSERT INTO arena_report_comments(report_id,member_id,is_admin,body,created_at) VALUES(3,?,0,?,?)')
    .bind(memberId,String(n),Date.now()).run();
  const latest=(await request('player',mine)).thread;
  assert.equal(latest.comments.length,30);
  assert.equal(latest.comments.at(-1).body,'30');
  const earlier=(await request('player',mine+'&before='+latest.nextBefore)).thread;
  assert.deepEqual(earlier.comments.map(c=>c.body),['Update','0']);
  assert.equal(earlier.nextBefore,null);
  db.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(memberId).run();
  assert.equal((await request('player',mine,{body:'Comment'})).status,403);
  assert.equal((await request('staff',detail)).thread.canReply,false);
});

test('Arena reports publish only the consented issue and link forum status to private reports',async()=>{
  const {db,request,payload,reports,admin,forum,inbox}=await reportFixture();
  arenaReportsSchema(db);
  const list=async()=> (await forum(null,null,{view:'list'})).data;
  const board=(await list()).categories.find(c=>c.is_issue_forum);
  assert.equal(board.name,'Game Bugs and Issues');
  assert.equal((await forum(null,null,{view:'categories'})).data.categories.find(c=>c.id===board.id).is_issue_forum,1);
  const submitted={...payload,publicReport:true,issueTitle:'  Zoom\nproblem  ',phase:'Do not publish',
    comment:'I cannot zoom into the card before confirming.'};
  assert.equal((await request('player',reports,{...submitted,issueTitle:'x'.repeat(101)})).status,400);
  const created=await request('player',reports,submitted);
  assert.equal(created.status,201);
  assert.equal(created.publicReport,true);
  const topicId=created.topicId;
  const read=async()=> (await forum(null,null,{view:'topic',id:topicId})).data.topic;
  const initial=await read();
  assert.equal(initial.category_id,board.id);
  assert.equal(initial.author,'player');
  assert.equal(initial.title,'Zoom problem');
  assert.ok(initial.body.includes(submitted.comment));
  for (const viewer of ['player','other','staff']) {
    const topic=(await forum(viewer,null,{view:'topic',id:topicId})).data.topic;
    assert.equal(topic.body,initial.body);
    assert.deepEqual(topic.my_report_ids,viewer==='player'?[created.id]:undefined);
    assert.deepEqual(topic.admin_report_ids,viewer==='staff'?[created.id]:undefined);
    assert.doesNotMatch(JSON.stringify(topic),/Private|Do not publish|reporter_id/);
  }
  assert.equal((await forum('staff',null,{view:'topic',id:topicId})).data.topic.admin_report_comments,undefined);
  assert.doesNotMatch(JSON.stringify(initial),/Private|Do not publish|reporter_id|report_ids/);
  assert.equal(initial.issue_status,'open');
  assert.equal((await list()).topics.find(t=>t.id===topicId).issue_status,'open');
  const command={action:'issueStatus',topicId,status:'in_progress'};
  assert.equal((await forum('guest',command)).status,401);
  assert.equal((await forum('player',command)).status,403);
  assert.equal((await forum('staff',{...command,status:'done'})).status,400);
  assert.deepEqual((await forum('staff',command)).data,{ok:true,topicId,issueStatus:'in_progress'});
  assert.equal((await read()).issue_status,'in_progress');
  for(const [user,path] of [['player',reports],['staff',admin]]) {
    const detail=await request(user,path+'?id='+created.id);
    const latest=(await request(user,path)).reports[0];
    for(const report of [latest,detail.report]) {
      assert.equal(report.topicId,topicId);
      assert.equal(report.issueStatus,'in_progress');
    }
  }
  assert.equal((await inbox('player')).unreadCount,0);
  assert.equal((await inbox('staff')).unreadCount,0);
  assert.equal((await request('staff',admin+'?id='+created.id,{body:'Private follow-up'})).status,201);
  assert.doesNotMatch(JSON.stringify((await forum(null,null,{view:'topic',id:topicId})).data),/Private/);
  assert.equal((await request('other',reports+'?id='+created.id)).status,404);

  const manual=(await forum('player',{...topic,categoryId:board.id})).data.id;
  assert.equal((await list()).topics.find(t=>t.id===manual).issue_status,'open');
  for(const viewer of ['staff','player']){
    const manualTopic=await forum(viewer,null,{view:'topic',id:manual});
    assert.equal(manualTopic.status,200);
    assert.doesNotMatch(JSON.stringify(manualTopic.data),/report_ids|admin_report_comments/);
  }
  for(const status of ['fixed','closed','open']) {
    assert.equal((await forum('staff',{...command,topicId:manual,status})).status,200);
    assert.equal((await forum(null,null,{view:'topic',id:manual})).data.topic.issue_status,status);
  }
  const matching=async issue=>forum(null,null,{view:'list',category:board.id,issue});
  assert.deepEqual((await matching('in_progress')).data.topics.map(t=>t.id),[topicId]);
  assert.deepEqual((await matching('open')).data.topics.map(t=>t.id),[manual]);
  assert.deepEqual((await matching('fixed')).data.topics,[]);
  assert.equal((await matching('bogus')).status,400);
  const regular=(await forum('player',topic)).data.id;
  assert.equal((await forum('staff',{...command,topicId:regular})).status,404);
  assert.equal((await list()).topics.find(t=>t.id===regular).issue_status,null);
});

test('members can reply independently and reopen a fixed or closed issue without gaining report access',async()=>{
  const {db,forum,request,payload,reports,admin}=await reportFixture();
  arenaReportsSchema(db);
  const {topicId,id:reportId}=await request('player',reports,{...payload,comment:'Private details of the freeze'});
  const read=async user=>(await forum(user,null,{view:'topic',id:topicId})).data.topic;
  const matching=async issue=>(await forum(null,null,{view:'list',issue})).data.topics.map(t=>t.id);
  const change=status=>forum('staff',{action:'issueStatus',topicId,status});
  const reopen={action:'issueReopen',topicId};
  const reply={action:'reply',id:topicId,body:'I can reproduce this on a different device.'};
  assert.equal((await read('other')).can_reopen,false);
  assert.equal((await forum('other',reopen)).status,409);
  assert.equal((await change('in_progress')).status,200);
  assert.equal((await forum('other',reopen)).status,409);
  assert.equal((await read('player')).issue_status,'in_progress');
  for(const status of ['fixed','closed']) {
    assert.equal((await change(status)).status,200);
    const issue=await read('other');
    assert.equal(issue.can_reply,true);
    assert.equal(issue.can_reopen,true);
    assert.equal((await read('guest')).can_reopen,false);
    assert.equal((await read('guest')).can_reply,false);
    assert.equal((await forum('other',reply)).status,201);
    assert.equal((await read('player')).issue_status,status);
    assert.deepEqual(await matching(status),[topicId]);
    assert.equal((await forum('other',{action:'issueStatus',topicId,status:'open'})).status,403);
    assert.equal((await forum('guest',reopen)).status,401);
    assert.equal((await forum('other',reopen,{},'https://other.test')).status,403);
    // Two open tabs may submit at the same time. Only one changes the status.
    const results=await Promise.all(['other','player'].map(who=>forum(who,reopen)));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.deepEqual(results.find(r=>r.status===200).data,{ok:true,topicId,issueStatus:'open'});
    assert.deepEqual(await matching(status),[]);
    assert.deepEqual(await matching('open'),[topicId]);
    assert.equal((await read('other')).can_reopen,false);
    assert.equal((await request('staff',admin+'?id='+reportId)).report.issueStatus,'open');
    assert.equal((await request('other',reports+'?id='+reportId)).status,404);
    assert.doesNotMatch(JSON.stringify(await read('other')),/Private|reporter_id|report_id|Private log/);
  }
  assert.equal((await read('other')).reply_count,2);
});

test('reopening honors explicit locks, visibility, forum settings, account restrictions and reply limits',async()=>{
  const {db,forum}=await reportFixture();
  const board=db.prepare('SELECT id,parent_id FROM forum_categories WHERE id=(SELECT issue_category_id FROM forum_settings)').first();
  const topicId=(await forum('player',{...topic,categoryId:board.id})).data.id;
  const read=async user=>(await forum(user,null,{view:'topic',id:topicId})).data.topic;
  const change=status=>forum('staff',{action:'issueStatus',topicId,status});
  const reopen={action:'issueReopen',topicId};
  const reply={action:'reply',id:topicId,body:'An update on this issue.'};
  const moderate=changes=>forum('staff',{action:'topicModerate',id:topicId,categoryId:board.id,
    locked:false,hidden:false,pinned:false,...changes});
  assert.equal((await change('closed')).status,200);
  const checkDenied=async status=>{
    const issue=await read('other');
    assert.equal(issue.can_reply,false);
    assert.equal(issue.can_reopen,false);
    assert.equal((await forum('other',reopen)).status,status);
    assert.equal((await forum('other',reply)).status,status);
    assert.equal((await read('staff')).issue_status,'closed');
  };
  assert.equal((await moderate({locked:true})).status,200);
  await checkDenied(409);
  assert.equal((await change('fixed')).status,200);
  assert.equal((await read('other')).locked,1);
  assert.equal((await forum('staff',reply)).status,201);
  assert.equal((await moderate({hidden:true})).status,200);
  assert.equal((await forum('other',reopen)).status,404);
  assert.equal((await moderate({categoryId:1})).status,200);
  assert.equal((await read('other')).can_reopen,undefined);
  assert.equal((await forum('other',reopen)).status,404);
  assert.equal((await moderate({})).status,200);
  for(const id of [board.id,board.parent_id]) {
    db.prepare('UPDATE forum_categories SET archived=1 WHERE id=?').bind(id).run();
    assert.equal((await read('other')).can_reopen,false);
    assert.equal((await forum('other',reopen)).status,404);
    db.prepare('UPDATE forum_categories SET archived=0 WHERE id=?').bind(id).run();
  }
  assert.equal((await read('other')).issue_status,'fixed');
  assert.equal((await change('closed')).status,200);
  db.prepare('UPDATE forum_settings SET posting_open=0').run();
  await checkDenied(409);
  db.prepare('UPDATE forum_settings SET posting_open=1').run();
  db.prepare("UPDATE forum_members SET banned=1 WHERE author='other'").run();
  await checkDenied(403);
  db.prepare("UPDATE forum_members SET banned=0 WHERE author='other'").run();
  const insert=db.prepare(`INSERT INTO forum_replies(topic_id,member_id,body,created_at)
    SELECT ?,id,'Earlier reply',? FROM forum_members WHERE author='other'`);
  for(let n=0;n<50;n++)insert.bind(topicId,new Date().toISOString()).run();
  assert.equal((await read('other')).can_reopen,false);
  assert.equal((await forum('other',reopen)).status,429);
  assert.equal((await forum('other',reply)).status,429);
  assert.equal((await forum('player',reopen)).status,200);
});

test('anonymous issue posts keep private comments in the separate report API, even for admins',async()=>{
  const {db,request,payload,reports,admin,forum}=await reportFixture();
  arenaReportsSchema(db);
  const comment='Private <image>\nCannot click OK in the picker.';
  const {topicId,id}=await request('player',reports,{...payload,comment});
  const view={view:'topic',id:topicId};
  assert.equal((await request('staff',admin+'?id='+id,{body:'Secret follow-up'})).status,201);
  const original=db.prepare('SELECT * FROM forum_topics WHERE id=?').bind(topicId).first();
  // The daily anonymous posting budget can produce multiple report links to one topic.
  const extra=await request('guest',reports,{...payload,comment:''});
  db.prepare('UPDATE arena_report_topics SET topic_id=? WHERE report_id=?').bind(topicId,extra.id).run();
  const read=async who=>(await forum(who,null,view)).data.topic;
  const post=await read('staff');
  assert.equal(post.admin_report_comments,undefined);
  assert.deepEqual(post.admin_report_ids,[id,extra.id]);
  assert.equal(post.my_report_ids,undefined);
  assert.equal(post.body,original.body);
  assert.doesNotMatch(JSON.stringify(post),/Secret|Private|reporter_id/);
  assert.equal((await request('staff',admin+'?id='+id)).report.comment,comment);
  assert.equal((await request('player',reports+'?id='+id)).report.comment,comment);
  assert.doesNotMatch(JSON.stringify(original),/Private|Secret/);
  for(const name of ['guest','player','other']){
    const data=await forum(name,null,{...view,admin:1});
    assert.equal(data.status,200);
    assert.deepEqual(data.data.topic.my_report_ids,name==='player'?[id]:undefined);
    assert.doesNotMatch(JSON.stringify(data.data),/admin_report_ids|admin_report_comments|Private|Secret/);
  }
  db.prepare("UPDATE auth_accounts SET role='moderator' WHERE username='other'").run();
  const moderator=await forum('other',null,view);
  assert.equal(moderator.data.isStaff,true);
  assert.doesNotMatch(JSON.stringify(moderator.data),/report_ids|admin_report_comments|Private|Secret/);
  assert.equal((await request('other',admin+'?id='+id)).status,403);
  for(const params of [{...view,after:0},{view:'list',category:original.category_id},{view:'categories'}]){
    for(const viewer of ['staff','player']){
      const data=await forum(viewer,null,params);
      assert.equal(data.status,200);
      assert.doesNotMatch(JSON.stringify(data.data),/report_ids|admin_report_comments|Private|Secret/);
    }
  }
  assert.equal((await forum('staff',{action:'issueStatus',topicId,status:'closed'})).status,200);
  assert.equal((await read('staff')).admin_report_comments,undefined);
  db.prepare('UPDATE forum_topics SET category_id=1 WHERE id=?').bind(topicId).run();
  assert.equal((await read('staff')).admin_report_comments,undefined);
  assert.equal((await read('staff')).admin_report_ids,undefined);
  assert.equal((await read('player')).my_report_ids,undefined);
});

test('grouped issues link each signed-in reporter to just their own reports and honor topic visibility',async()=>{
  const {db,request,payload,reports,admin,forum}=await reportFixture();
  arenaReportsSchema(db);
  const {id,topicId}=await request('player',reports,payload);
  const other=await request('other',reports,payload);
  const ids=[id,other.id];
  const group=db.prepare('UPDATE arena_report_topics SET topic_id=? WHERE report_id=?');
  group.bind(topicId,other.id).run();
  // Every linked report is selectable without embedding a comment preview.
  for(let i=0;i<20;i++){
    const report=await request('guest',reports,payload);
    ids.push(report.id);
    group.bind(topicId,report.id).run();
  }
  const read=async who=>forum(who,null,{view:'topic',id:topicId,reports:'admin',report:other.id});
  const post=(await read('staff')).data.topic;
  assert.equal(post.admin_report_comments,undefined);
  assert.deepEqual(post.admin_report_ids,ids);
  assert.deepEqual((await read('player')).data.topic.my_report_ids,[id]);
  assert.deepEqual((await read('other')).data.topic.my_report_ids,[other.id]);
  assert.equal((await request('player',reports+'?id='+other.id)).status,404);
  assert.equal((await request('player',admin+'?id='+id)).status,403);
  const board=db.prepare('SELECT id,parent_id FROM forum_categories WHERE id=?').bind(post.category_id).first();
  for(const category of [board.id,board.parent_id]){
    db.prepare('UPDATE forum_categories SET archived=1 WHERE id=?').bind(category).run();
    assert.equal((await read('staff')).data.topic.admin_report_ids,undefined);
    assert.equal((await read('player')).data.topic.my_report_ids,undefined);
    db.prepare('UPDATE forum_categories SET archived=0 WHERE id=?').bind(category).run();
  }
  db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(topicId).run();
  assert.equal((await read('staff')).data.topic.admin_report_ids,undefined);
  assert.equal((await read('player')).status,404);
  assert.equal((await request('staff',admin+'?id='+id)).report.topicId,null);
});

test('Everyone can read the upgraded issue descriptions without exposing private reports or overwriting moderation',async()=>{
  const {db,request,payload,reports,forum,inbox}=await reportFixture();
  arenaReportsSchema(db);
  const board=db.prepare('SELECT issue_category_id AS id FROM forum_settings').first().id;
  const cases=[
    ['Deck zoomed in, no OK button. Reloading fixes it.', 'The card picker appears zoomed in. The player cannot reach the confirmation button to finish choosing cards.',/Reloading the page/],
    ["Gohan's Kamehameha, no blocks, click resolve for computer but damage is wrong.", "A player reported trouble selecting cards or confirming a choice.\n\nCard mentioned · Gohan's Kamehameha",/does not deal the expected damage/],
    ['Getting the expanded prompt.', 'A player reported a problem during a game.',/draw three cards directly/,'Draw']
  ];
  const topics=[];
  for (const [comment,prior,expected,phase='Combat'] of cases) {
    const {topicId}=await request('player',reports,{...payload,phase,comment:comment+' Private contact secret@example.org'});
    const old=prior+'\n\nPractice · Z Focused · Turn 2 · '+phase;
    db.prepare('UPDATE forum_topics SET body=? WHERE id=?').bind(old,topicId).run();
    topics.push({id:topicId,expected});
  }
  const submit=async()=> (await request('player',reports,{...payload,comment:cases[0][0]})).topicId;
  const edited=await submit(),hidden=await submit(),custom=await submit();
  const old=cases[0][1]+'\n\nPractice · Z Focused · Turn 2 · Combat';
  db.prepare("UPDATE forum_topics SET body=?,edited_at='2026-12-30',edit_hidden=1 WHERE id=?").bind(old,edited).run();
  db.prepare('UPDATE forum_topics SET body=?,hidden=1 WHERE id=?').bind(old,hidden).run();
  db.prepare("UPDATE forum_topics SET body='Handwritten description' WHERE id=?").bind(custom).run();
  assert.equal((await forum('staff',{action:'issueStatus',topicId:topics[0].id,status:'fixed'})).status,200);
  assert.equal((await forum('other',{action:'categoryFollow',id:board,following:true})).status,200);
  const saved=()=>db.prepare('SELECT * FROM forum_topics ORDER BY id').all().results;
  const before=saved();
  db.prepare("DELETE FROM auth_settings WHERE key='arena-public-descriptions-v2'").run();
  arenaReportsSchema(db);
  const migrated=saved();
  arenaReportsSchema(db);
  assert.deepEqual(saved(),migrated);
  assert.deepEqual(migrated.slice(3),before.slice(3));
  const metadata=({body,...rest})=>rest;
  assert.deepEqual(migrated.map(metadata),before.map(metadata));
  assert.equal((await inbox('other')).unreadCount,0);
  for (const {id,expected} of topics) {
    for (const viewer of [null,'player','other']) {
      const {data}=await forum(viewer,null,{view:'topic',id});
      assert.match(data.topic.body,expected);
      if (id===topics[1].id) assert.match(data.topic.body,/Card text · Focused energy attack/);
      assert.doesNotMatch(JSON.stringify(data),/Private|secret@|admin_report_comments|reporter_id/i);
      assert.equal(data.topic.issue_status,id===topics[0].id?'fixed':'open');
    }
  }
  const updated=await forum('staff',{action:'topicEdit',id:topics[0].id,title:'Card picker issue',body:'The OK button disappears on short screens.'});
  assert.equal(updated.status,200);
  arenaReportsSchema(db);
  const guest=await forum(null,null,{view:'topic',id:topics[0].id});
  assert.equal(guest.data.topic.body,'The OK button disappears on short screens.');
});

test('already imported Arena report #12 gets a public restart summary without disclosing the private report',async()=>{
  const {db,request,payload,reports,admin,forum}=await reportFixture();
  arenaReportsSchema(db);
  const comment='Unable to reset new game after game ends. Contact alex@example.org with password invisible123.';
  const stamp=Date.now()-86400000*30;
  db.prepare(`INSERT INTO arena_reports(id,created_at,reporter,comment,mode,format,turn_number,phase,details)
    VALUES(12,?,'Private Player',?,'practice','expanded',7,'Combat','{"matchId":"private-match"}')`).bind(stamp,comment).run();
  arenaReportsSchema(db);
  const linked=()=>db.prepare('SELECT topic_id FROM arena_report_topics WHERE report_id=12').first().topic_id;
  const topicId=linked();
  const oldTitle='Arena · Gameplay issue · Combat · Report #12';
  const oldBody='The player sent the details to the Arena team privately. If you encountered this issue, please reply with the action you took and what happened next.\n\nPractice · Expanded · Turn 7 · Combat';
  db.prepare('UPDATE forum_topics SET title=?,body=?,pinned=1 WHERE id=?').bind(oldTitle,oldBody,topicId).run();
  assert.equal((await forum('staff',{action:'issueStatus',topicId,status:'fixed'})).status,200);
  const custom=await request('guest',reports,{...payload,format:'expanded',turnNumber:7,comment});
  db.prepare("UPDATE forum_topics SET title='Reviewed by staff',body=? WHERE id=?").bind(oldBody,custom.topicId).run();
  const prior=()=>db.prepare('SELECT * FROM forum_topics WHERE id=?').bind(topicId).first();
  const before=prior();
  db.prepare("INSERT OR IGNORE INTO auth_settings(key,value) VALUES('arena-public-descriptions-2026-12-30','complete')").run();
  db.prepare("DELETE FROM auth_settings WHERE key='arena-public-descriptions-v2'").run();
  arenaReportsSchema(db);
  const updated=prior();
  assert.deepEqual({...updated},{...before,title:'Unable to start a new game after a match ends · Report #12',
    body:'After a match ends, the player cannot reset the Arena to start a new game.\n\nPractice · Expanded · Turn 7 · Combat'});
  assert.equal(linked(),topicId);
  arenaReportsSchema(db);
  assert.deepEqual(prior(),updated);
  assert.equal(db.prepare('SELECT body FROM forum_topics WHERE id=?').bind(custom.topicId).first().body,oldBody);
  for(const user of [null,'player','staff']){
    const {data}=await forum(user,null,{view:'topic',id:topicId});
    assert.equal(data.topic.title,updated.title);
    assert.equal(data.topic.body,updated.body);
    assert.equal(data.topic.issue_status,'fixed');
    assert.doesNotMatch(JSON.stringify(data),/alex@|password|invisible123|Private Player|private-match|admin_report_comments/);
  }
  assert.equal((await request('staff',admin+'?id=12')).report.comment,comment);
  const guest=await request('guest',reports,{...payload,publicReport:true,issueTitle:'Private',comment});
  const live=(await forum(null,null,{view:'topic',id:guest.topicId})).data.topic;
  assert.equal(live.title,'Unable to start a new game after a match ends');
  assert.match(live.body,/cannot reset the Arena/);
  assert.doesNotMatch(JSON.stringify(live),/Private|alex@|invisible123|password/);
  for (const [text,summary] of [
    ["Computer won't pass",/Play stops on the opponent’s turn/],
    ["I can't end my turn",/cannot advance to the next step/],
    ['Unable to join the room',/could not enter the Arena table/],
    ['Something odd happened',/during the Combat step/]
  ]) {
    const {topicId}=await request('player',reports,{...payload,comment:text+' — Private credential invisible123.'});
    const {data}=await forum(null,null,{view:'topic',id:topicId});
    assert.match(data.topic.body,summary);
    assert.doesNotMatch(JSON.stringify(data),/Private|invisible123|credential|privately/);
  }
});

test('Historical Arena issues are anonymized, transactionally imported once and respect moderation',async()=>{
  const {db,request,payload,reports,forum}=await reportFixture();
  const board=db.prepare("SELECT id FROM forum_categories WHERE name='Game Bugs and Issues'").first().id;
  assert.equal((await forum('other',{action:'categoryFollow',id:board,following:true})).status,200);
  const stamp=Date.now()-86400000*30;
  db.prepare(`CREATE TABLE arena_reports (id INTEGER PRIMARY KEY AUTOINCREMENT,created_at INTEGER NOT NULL,
    reporter TEXT NOT NULL,comment TEXT NOT NULL,mode TEXT NOT NULL,format TEXT NOT NULL,
    turn_number INTEGER NOT NULL,phase TEXT NOT NULL,details TEXT NOT NULL)`).run();
  for (const comment of ['Cannot select a card','Unexpected Caught Off Guard Drill effect','Deck zoomed in, no OK button']) {
    db.prepare("INSERT INTO arena_reports VALUES(NULL,?,'Original reporter',?,'practice','z',3,'Private phase','{}')")
      .bind(stamp,comment+' Private player@example.org').run();
  }
  db.prepare("CREATE TRIGGER stop_import BEFORE INSERT ON forum_topics WHEN NEW.title LIKE '%effects%' BEGIN SELECT RAISE(ABORT,'unavailable'); END").run();
  arenaReportsSchema(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_topics').first().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM arena_report_topics').first().n,0);
  db.prepare('DROP TRIGGER stop_import').run();
  arenaReportsSchema(db);
  arenaReportsSchema(db);
  const topics=()=>db.prepare('SELECT * FROM forum_topics ORDER BY id').all().results;
  const [first,second,third]=topics();
  assert.equal(topics().length,3);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_follow_events').first().n,0);
  assert.equal(first.category_id,board);
  assert.equal(first.created_at,new Date(stamp).toISOString());
  assert.match(first.title,/selection/);
  assert.match(second.title,/effects/);
  assert.match(second.title,/Caught Off Guard Drill/i);
  assert.match(third.title,/Zoomed card picker.*Report #3/);
  assert.match(third.body,/cannot reach the confirmation button/);
  assert.match(first.body,/Practice · Z Focused · Turn 3/);
  assert.doesNotMatch(JSON.stringify(topics()),/Private|player@|Original reporter|Cannot select|Unexpected/);
  assert.equal((await forum(null,null,{view:'topic',id:first.id})).data.topic.author,'Arena Reports');
  const imported=await forum('staff',null,{view:'topic',id:first.id});
  assert.equal(imported.data.topic.admin_report_comments,undefined);
  assert.deepEqual(imported.data.topic.admin_report_ids,[1]);
  assert.doesNotMatch(JSON.stringify(imported.data),/player@|Original reporter|Cannot select/);
  assert.equal(imported.data.topic.body,first.body);
  db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(first.id).run();
  assert.equal((await forum('staff',{action:'topicDelete',id:second.id})).status,200);
  assert.equal((await forum('staff',{action:'topicDelete',id:third.id})).status,200);
  arenaReportsSchema(db);
  assert.equal(topics().length,1);
  assert.equal(topics()[0].hidden,1);
  assert.deepEqual((await request('staff','/api/admin/arena-reports')).reports.map(r=>r.topicId),[null,null,null]);

  db.prepare("UPDATE forum_categories SET name='Renamed issue forum' WHERE id=?").bind(board).run();
  db.prepare("INSERT INTO forum_categories(name) VALUES('Game Bugs and Issues')").run();
  const guest=await request('guest',reports,{...payload,publicReport:true,comment:'Private zoom error',issueTitle:'Private title'});
  assert.equal(guest.publicReport,false);
  const guestTopic=topics().find(t=>t.id===guest.topicId);
  assert.equal(guestTopic.category_id,board);
  db.prepare('UPDATE forum_categories SET archived=1 WHERE id=?').bind(board).run();
  assert.equal((await request('staff','/api/admin/arena-reports')).reports[0].topicId,null);
  db.prepare('UPDATE forum_categories SET archived=0 WHERE id=?').bind(board).run();
  assert.match(guestTopic.title,/preview/);
  assert.doesNotMatch(JSON.stringify(guestTopic),/Private/);
  const oldClient=await request('player',reports,{...payload,publicReport:'true',comment:'Private old client'});
  assert.equal(oldClient.publicReport,false);
  assert.doesNotMatch(JSON.stringify(topics()),/Private/);
});

test('Arena issues honor posting restrictions without losing private reports or replaying blocked posts',async()=>{
  const {db,request,payload,reports,admin,forum}=await reportFixture();
  arenaReportsSchema(db);
  const board=db.prepare('SELECT issue_category_id FROM forum_settings').first().issue_category_id;
  const submit=()=>request('player',reports,{...payload,publicReport:true,issueTitle:'Public title'});
  async function blocked() {
    const response=await submit();
    assert.equal(response.status,201);
    assert.equal(response.topicId,null);
    assert.equal(response.publicReport,false);
    assert.equal((await request('staff',admin+'?id='+response.id)).report.comment,payload.comment);
  }
  db.prepare('UPDATE forum_settings SET posting_open=0').run();
  await blocked();
  db.prepare('UPDATE forum_settings SET posting_open=1').run();
  const playerId=db.prepare("SELECT id FROM forum_members WHERE author='player'").first().id;
  db.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(playerId).run();
  await blocked();
  db.prepare('UPDATE forum_members SET banned=0 WHERE id=?').bind(playerId).run();
  for(const column of ['archived','read_only']) {
    db.prepare('UPDATE forum_categories SET '+column+'=1 WHERE id=?').bind(board).run();
    await blocked();
    db.prepare('UPDATE forum_categories SET '+column+'=0 WHERE id=?').bind(board).run();
  }
  for(let i=0;i<10;i++) assert.equal((await forum('player',topic)).status,201);
  await blocked();
  arenaReportsSchema(db);
  const topics=()=>db.prepare('SELECT * FROM forum_topics WHERE category_id=?').bind(board).all().results;
  assert.equal(topics().length,0);
  db.prepare("CREATE TRIGGER failed_topic BEFORE INSERT ON forum_topics BEGIN SELECT RAISE(ABORT,'failed'); END").run();
  const retry=await request('other',reports,{...payload,publicReport:true});
  assert.equal(retry.status,201);
  assert.equal(retry.topicId,null);
  db.prepare('DROP TRIGGER failed_topic').run();
  arenaReportsSchema(db);
  assert.equal(topics().length,1);
  assert.doesNotMatch(JSON.stringify(topics()),/Opponent stayed|Private/);
  for(let i=0;i<14;i++) assert.equal((await request('guest',reports,payload)).status,201);
  arenaReportsSchema(db);
  assert.ok(topics().length<=10);
});

test('topic composer follows the new topic atomically using the author’s preferences',async t=>{
  const f=await fixture(),db=f.env.DB;
  await f.register('alice');await f.register('bob');
  await f.forum('alice',{action:'followPreferences',frequency:'weekly',publicly:true});
  for(const followTopic of ['on',1,null])assert.equal((await f.forum('alice',{...topic,followTopic})).status,400);
  const news={...topic,action:'news',followTopic:true};
  assert.equal((await f.forum('alice',news)).status,403);
  assert.equal((await f.forum('alice',{...topic,categoryId:4,followTopic:true})).status,403);
  for(const data of [topic,{...topic,followTopic:false}])assert.equal((await f.forum('alice',data)).status,201);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_follows').first('n'),0);
  const {id}=(await f.forum('alice',{...topic,followTopic:true,frequency:'none',publicly:false})).data;
  const row=(await f.forum('alice',null,{view:'topic',id})).data.topic;
  assert.deepEqual([row.following,row.frequency,row.publicly,row.follower_count],[true,'weekly',true,1]);
  const followers=(await f.forum(null,null,{view:'followers',scope:'topic',id})).data.publicFollowers;
  assert.equal(followers[0].followed_at,row.created_at);
  assert.equal((await f.forum('bob',null,{view:'topic',id})).data.topic.following,false);
  assert.equal((await f.forum('alice',null,{view:'notifications'})).data.unreadCount,0);
  await f.auth('alice','claim-owner',{code:'test-owner-code'});
  const posted=await f.forum('alice',news);
  assert.equal(posted.status,201);
  assert.equal((await f.forum('alice',null,{view:'topic',id:posted.data.id})).data.topic.following,true);
  const count=()=>db.prepare('SELECT COUNT(*) AS n FROM forum_topics').first('n');
  const before=count();
  t.mock.method(console,'error',()=>{});
  db.prepare("CREATE TRIGGER stop_follow BEFORE INSERT ON forum_follows BEGIN SELECT RAISE(ABORT,'unavailable'); END").run();
  assert.equal((await f.forum('alice',{...topic,followTopic:true})).status,503);
  assert.equal(count(),before);
});

test('follow settings respect account defaults, edit visibility privately and preserve read positions',async()=>{
  const f=await fixture(),db=f.env.DB;
  for(const who of ['alice','bob']) await f.register(who);
  const id=(await f.forum('alice',topic)).data.id;
  const settings=who=>f.forum(who,null,{view:'followPreferences'});
  const state=async who=>(await f.forum(who,null,{view:'topic',id})).data.topic;
  const forum=async who=>(await f.forum(who,null,{view:'list',category:1})).data.categoryFollow;
  const defaults={frequency:'weekly',publicly:true};
  assert.equal((await settings(null)).status,401);
  assert.deepEqual((await settings('bob')).data,{frequency:'immediate',publicly:false});
  assert.deepEqual((await f.forum('bob',{action:'followPreferences',...defaults})).data,defaults);
  assert.deepEqual((await settings('bob')).data,defaults);
  assert.equal((await state('bob')).frequency,'weekly');
  assert.equal((await forum('bob')).publicly,true);
  const follow={action:'follow',id,following:true};
  const category={action:'categoryFollow',id:1,following:true};
  for(const bad of [{frequency:'all'},{frequency:null},{publicly:'true'},{publicly:0}]) {
    assert.equal((await f.forum('bob',{...follow,...bad})).status,400);
    assert.equal((await f.forum('bob',{action:'followPreferences',...defaults,...bad})).status,400);
  }
  await f.forum('bob',follow);
  await f.forum('bob',{...category,frequency:'none',publicly:false});
  const bob=(await f.auth('bob','session')).data.user.memberId;
  const guest=await state(null);
  assert.equal(guest.frequency,'immediate');
  assert.equal(guest.publicly,false);
  assert.deepEqual(guest.publicFollowers,[{memberId:bob,author:'bob'}]);
  assert.deepEqual((await forum(null)).publicFollowers,[]);
  assert.equal((await forum('bob')).frequency,'none');
  await f.forum('alice',{action:'reply',id,body:'Unseen reply'});
  await f.forum('bob',{...follow,frequency:'immediate',publicly:false});
  assert.equal(db.prepare('SELECT last_read_reply FROM forum_follows WHERE member_id=?').bind(bob).first().last_read_reply,0);
  assert.deepEqual((await state(null)).publicFollowers,[]);
  assert.equal((await state('bob')).frequency,'immediate');
  assert.equal((await forum(null)).follower_count,1);
  assert.equal((await f.forum('bob',{...follow,following:false})).data.follower_count,0);
  assert.equal((await state('bob')).following,false);
  assert.equal((await state('bob')).frequency,'weekly');
  assert.equal((await f.forum('bob',{...category,following:false})).data.following,false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_follow_events').first().n,0);
});

test('follower dialogs show current public profiles and dates without revealing private subscriptions or marking topics read',async()=>{
  const f=await fixture(),db=f.env.DB;
  await f.register('alice');await f.register('bob');
  await f.auth('alice','claim-owner',{code:'test-owner-code'});
  const id=(await f.forum('alice',topic)).data.id;
  const bob=(await f.auth('bob','session')).data.user;
  const query={view:'followers',scope:'topic',id};
  const list=async(who,params={})=>(await f.forum(who,null,{...query,...params})).data;
  const follow={action:'follow',id,following:true};
  await f.forum('alice',{...follow,publicly:false});
  await f.forum('bob',{...follow,publicly:true,frequency:'weekly',followed_at:'1999-01-01'});
  await f.forum('alice',{action:'reply',id,body:'An unread reply'});
  const avatarUrl='https://example.test/profile.jpg';
  await f.auth('bob','profile',{displayName:'Bobby',avatarUrl});
  const followedAt=db.prepare('SELECT followed_at FROM forum_follows WHERE member_id=?').bind(bob.memberId).first('followed_at');
  assert.equal(new Date(followedAt).toISOString(),followedAt);
  assert.notEqual(followedAt,'1999-01-01');
  for(const who of [null,'alice','bob']){
    const data=await list(who);
    assert.equal(data.total,1);
    assert.deepEqual(data.publicFollowers,[{memberId:bob.memberId,author:'Bobby',avatar_url:avatarUrl,avatar_color:'#842a40',followed_at:followedAt}]);
  }
  assert.equal(db.prepare('SELECT last_read_reply FROM forum_follows WHERE member_id=?').bind(bob.memberId).first('last_read_reply'),0);
  assert.equal(db.prepare('SELECT view_count FROM forum_topics WHERE id=?').bind(id).first('view_count'),0);
  const older='2020-01-01T00:00:00.000Z';
  db.prepare('UPDATE forum_follows SET followed_at=? WHERE member_id=?').bind(older,bob.memberId).run();
  await f.forum('bob',{...follow,frequency:'none'});
  db.prepare("UPDATE account_avatars SET url='',id='new-upload' WHERE user_id=?").bind(bob.id).run();
  const [updated]=(await list()).publicFollowers;
  assert.equal(updated.followed_at,older);
  assert.equal(updated.avatar_url,'/api/avatars/new-upload');
  await f.forum('bob',{...follow,publicly:false});
  assert.deepEqual((await list('alice')).publicFollowers,[]);
  assert.equal((await list('bob')).total,0);
  await f.forum('bob',{...follow,publicly:true});
  assert.ok((await list()).publicFollowers[0].followed_at>older);
  await f.forum('bob',{...follow,following:false});
  assert.equal((await list()).total,0);
  await f.forum('bob',{action:'categoryFollow',id:1,following:true,publicly:true});
  const category=await list(null,{scope:'category',id:1});
  assert.equal(category.total,1);
  assert.ok(category.publicFollowers[0].followed_at);
  assert.equal((await list()).total,0);
  db.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(bob.memberId).run();
  assert.equal((await list('alice',{scope:'category',id:1})).total,0);
  assert.equal((await f.forum(null,null,{...query,scope:'bad'})).status,400);
  assert.equal((await f.forum(null,null,{...query,scope:'category',id:9999})).status,404);
  db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
  assert.equal((await f.forum(null,null,query)).status,404);
});

test('follower pages preserve unknown legacy dates and paginate only visible followers beyond 50',async()=>{
  const backing=storage(),db=database(backing);
  authSchema(db);
  for(const [table,key] of [['forum_follows','topic_id'],['forum_category_follows','category_id']]){
    db.prepare(`CREATE TABLE ${table}(${key} INTEGER,member_id TEXT,frequency TEXT,publicly INTEGER,PRIMARY KEY(${key},member_id))`).run();
    db.prepare(`INSERT INTO ${table} VALUES(1,'legacy','weekly',1)`).run();
  }
  await forumDb({DB:db});
  await forumDb({DB:database(backing)});
  assert.equal(db.prepare('SELECT followed_at FROM forum_follows').first('followed_at'),null);
  const addMember=db.prepare('INSERT INTO forum_members(id,user_id,author,created_at) VALUES(?,?,?,?)');
  addMember.bind('legacy','legacy','Original','2020-02-10').run();
  for(let i=0;i<58;i++){
    const member='member-'+String(i).padStart(2,'0');
    addMember.bind(member,member,member,'2024-01-01').run();
    db.prepare(`INSERT INTO forum_category_follows(category_id,member_id,frequency,publicly,followed_at) VALUES(1,?,'none',?,?)`)
      .bind(member,i<50?1:0,i<25?'2025-01-01T00:00:00.000Z':'2026-01-01T00:00:00.000Z').run();
  }
  const rows=[];
  for(const page of [1,2,3]){
    const response=await onRequestGet({env:{DB:db},request:new Request('https://dragonball.test/api/forum?view=followers&scope=category&id=1&page='+page)});
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    const data=await response.json();
    assert.deepEqual([data.page,data.totalPages,data.total,data.publicFollowers.length],[page,3,51,page===3?11:20]);
    rows.push(...data.publicFollowers);
  }
  assert.equal(new Set(rows.map(m=>m.memberId)).size,51);
  assert.equal(rows[0].memberId,'member-25');
  assert.equal(rows.at(-1).memberId,'legacy');
  assert.equal(rows.at(-1).followed_at,null);
});

test('immediate topic follows survive mention edits once, silent bookmarks and unfollows produce no follow alerts',async()=>{
  const f=await fixture();
  for(const who of ['alice','bob'])await f.register(who);
  const id=(await f.forum('alice',topic)).data.id;
  const post=body=>f.forum('alice',{action:'reply',id,body});
  const inbox=async who=>(await f.forum(who,null,{view:'notifications'})).data.notifications;
  const follow={action:'follow',id,following:true,frequency:'immediate'};
  await f.forum('alice',follow);
  await f.forum('bob',follow);
  const first=(await post('Hello @bob')).data.id;
  assert.deepEqual((await inbox('bob')).map(n=>n.reason),['mention']);
  await f.forum('alice',{action:'replyEdit',id:first,body:'Hello again'});
  const after=await inbox('bob');
  assert.deepEqual(after.map(n=>n.reason),['topic-follow']);
  assert.equal(after[0].url,'/forums/topic/'+id+'?reply='+first);
  await post('Another new post');
  assert.equal((await inbox('bob')).length,2);
  assert.equal((await inbox('alice')).length,0);
  await f.forum('bob',{...follow,frequency:'none'});
  await post('Silent bookmark');
  assert.equal((await inbox('bob')).length,2);
  await post('Hello @bob');
  assert.equal((await inbox('bob')).length,3);
  await f.forum('bob',{...follow,following:false});
  await post('No longer following');
  assert.equal((await inbox('bob')).length,3);
});

test('daily and weekly follows combine visible posts once, skip mentions, and drop cancelled deliveries',async()=>{
  const {deliverDigests}=await import('../src/community/forum-follows.js');
  const f=await fixture(),db=f.env.DB;
  for(const who of ['alice','bob','carol'])await f.register(who);
  const id=(await f.forum('alice',topic)).data.id;
  const post=body=>f.forum('alice',{action:'reply',id,body});
  const inbox=async who=>(await f.forum(who,null,{view:'notifications'})).data.notifications;
  const daily={action:'follow',id,following:true,frequency:'daily'};
  const weekly={action:'categoryFollow',id:1,following:true,frequency:'weekly'};
  await f.forum('bob',daily);
  await f.forum('carol',weekly);
  const first=(await post('One')).data.id;
  await post('Two');
  const hidden=(await post('Three')).data.id;
  db.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(hidden).run();
  await post('Hello @bob');
  await f.forum('alice',topic);
  await f.forum('alice',topic);
  assert.deepEqual((await inbox('bob')).map(n=>n.reason),['mention']);
  assert.deepEqual(await inbox('carol'),[]);
  const member=name=>db.prepare('SELECT * FROM forum_members WHERE author=?').bind(name).first();
  const due=name=>db.prepare('SELECT MIN(due_at) AS ts FROM forum_follow_events WHERE member_id=? AND due_at>0')
    .bind(member(name).id).first().ts;
  const day=due('bob'),week=due('carol');
  assert.equal(new Date(day).getUTCHours(),0);
  assert.equal(new Date(week).getUTCDay(),1);
  deliverDigests(db,member('bob'),day-1);
  assert.equal((await inbox('bob')).length,1);
  deliverDigests(db,member('bob'),day);
  deliverDigests(db,member('bob'),day+1);
  const [digest]=await inbox('bob');
  assert.equal((await inbox('bob')).length,2);
  assert.equal(digest.digest,'daily');
  assert.equal(digest.digestCount,2);
  assert.equal(digest.url,'/forums/topic/'+id+'?reply='+first);
  db.prepare('UPDATE forum_follow_events SET due_at=1 WHERE due_at=? AND member_id=?').bind(week,member('carol').id).run();
  assert.equal((await f.forum('carol',null,{view:'alerts'})).data.notifications,1);
  const [summary]=await inbox('carol');
  assert.equal(summary.digest,'weekly');
  assert.equal(summary.digestCount,2);
  assert.equal(summary.followedForum,'General');
  assert.equal(summary.url,'/forums/#list?category=1');
  await f.forum('carol',{action:'notificationsRead',all:true});
  assert.equal((await f.forum('carol',null,{view:'alerts'})).data.notifications,0);
  await f.forum('alice',topic);
  await f.forum('carol',{...weekly,following:false});
  deliverDigests(db,member('carol'),week+1);
  assert.equal((await inbox('carol')).length,1);
  await post('After delivery');
  await f.forum('bob',{...daily,frequency:'none'});
  deliverDigests(db,member('bob'),day+1);
  assert.equal((await inbox('bob')).length,2);
});

test('message recipient search finds public accounts before their first post and excludes logins, self, bans and publishers',async()=>{
  const f=await fixture(),db=f.env.DB;
  for(const who of ['alice','bob','bobby'])await f.register(who);
  const bob=(await f.auth('bob','session')).data.user.memberId;
  await f.auth('bob','profile',{displayName:'Deck Expert'});
  db.prepare("UPDATE forum_members SET banned=1 WHERE author='bobby'").run();
  db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('site','publisher:arena-reports','Arena Reports','2026')").run();
  const find=(who,q)=>f.forum(who,null,{view:'messageMembers',q});
  assert.equal((await find(null,'Deck')).status,401);
  assert.equal((await find('bobby','Deck')).status,403);
  for(const term of ['','alice','bob','Reports','%'])assert.deepEqual((await find('alice',term)).data.members,[]);
  const {members}=(await find('alice','EXper')).data;
  assert.equal(members.length,1);
  assert.equal(members[0].author,'Deck Expert');
  assert.equal(members[0].member_id,bob);
  assert.equal(members[0].member_group,'Member');
  assert.doesNotMatch(JSON.stringify(members),/user_id|username|bob/);
  assert.equal((await f.forum('alice',{action:'messageSend',member:'site',subject:'Message',body:'Do not send'})).status,404);
});

test('message subjects are private, searchable and respect each participant’s own deleted history',async()=>{
  const f=await fixture();
  for(const who of ['alice','bob','carol'])await f.register(who);
  const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
  const compose=subject=>f.forum('alice',{action:'messageSend',member:b,expectedMemberId:a,subject,body:'A question'});
  for(const bad of [null,13,'','   ','two\nlines','x'.repeat(161)])assert.equal((await compose(bad)).status,400);
  const first=await compose('  Saiyan deck help  ');
  assert.equal(first.status,201);
  await f.forum('bob',{action:'messageSend',member:a,body:'Ordinary reply'});
  const history=async who=>(await f.forum(who,null,{view:'messages',member:a})).data;
  const list=async(who,q='',scope='all')=>(await f.forum(who,null,{view:'messages',q,scope})).data.conversations;
  const thread=await history('bob');
  assert.equal(thread.subject,'Saiyan deck help');
  assert.deepEqual(thread.messages.map(m=>m.subject),['Saiyan deck help','']);
  assert.equal((await list('alice'))[0].subject,'Saiyan deck help');
  assert.equal((await list('bob','saiyan','messages'))[0].body,'A question');
  assert.deepEqual(await list('bob','Saiyan','members'),[]);
  assert.deepEqual(await list('carol','Saiyan'),[]);
  assert.equal((await history('carol')).subject,'');
  await compose('Tournament rules');
  assert.equal((await list('bob'))[0].subject,'Tournament rules');
  assert.equal((await list('bob','saiyan'))[0].subject,'Saiyan deck help');
  assert.equal((await history('bob')).subject,'Tournament rules');
  await f.forum('bob',{action:'messageOptions',member:a,deleteThrough:first.data.id});
  assert.deepEqual(await list('bob','Saiyan'),[]);
  assert.equal((await list('alice','Saiyan'))[0].subject,'Saiyan deck help');
  assert.doesNotMatch(JSON.stringify(await history('bob')),/Saiyan/);
});

test('conversation headings match the inbox outside the current page and after one-sided deletion',async()=>{
  const f=await fixture(),db=f.env.DB;
  for(const who of ['alice','bob','carol'])await f.register(who);
  const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
  const send=(sender,peer,body,subject='')=>db.prepare(`INSERT INTO forum_messages(sender_id,recipient_id,body,subject,created_at)
    VALUES(?,?,?,?,'2026-12-31')`).bind(sender,peer,body,subject).run().meta.last_row_id;
  const history=async(who,member,params={})=>(await f.forum(who,null,{view:'messages',member,...params})).data;
  const inbox=async()=>(await f.forum('bob',null,{view:'messages'})).data.conversations[0];
  const opening='A question about an older deck. '.repeat(8);
  send(a,b,opening);
  for(let i=1;i<=51;i++)send(b,a,'Old reply '+i);
  const page=await history('bob',a);
  assert.equal(page.hasMore,true);
  assert.equal(page.messages[0].body,'Old reply 2');
  assert.equal(page.subject,'');
  assert.equal(page.first_body,opening.slice(0,160));
  assert.equal(page.first_body,(await inbox()).first_body);
  assert.equal((await history('carol',a)).first_body,'');
  send(b,a,'Second opener','Previous subject');
  const last=send(a,b,'Third opener','Latest subject');
  send(b,a,'Fresh reply');
  const earlier=await history('bob',a,{before:page.messages[0].id});
  assert.equal(earlier.subject,'Latest subject');
  assert.equal(earlier.first_body,page.first_body);
  assert.equal((await f.forum('bob',{action:'messageOptions',member:a,deleteThrough:last})).status,200);
  const current=await history('bob',a);
  assert.equal(current.subject,'');
  assert.equal(current.first_body,'Fresh reply');
  assert.equal(current.first_body,(await inbox()).first_body);
  const theirs=await history('alice',b);
  assert.equal(theirs.subject,'Latest subject');
  assert.equal(theirs.first_body,page.first_body);
});

test('private attachments must be distinct, owned, ready, recent and atomically bound to one message',async()=>{
  const f=await fixture(),db=f.env.DB;
  for(const who of ['alice','bob','carol'])await f.register(who);
  const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
  const send=attachments=>f.forum('alice',{action:'messageSend',member:b,subject:'Cards',body:'Look here',attachments});
  const upload=(owner=a,ready=1,at=Date.now())=>{
    const id=crypto.randomUUID();
    db.prepare('INSERT INTO forum_message_images(id,owner_id,size,created_at,ready) VALUES(?,?,123,?,?)')
      .bind(id,owner,new Date(at).toISOString(),ready).run();
    return id;
  };
  const good=upload();
  for(const bad of [null,good,[good,good],[good,upload(b)],[good,upload(a,0)],
    [good,upload(a,1,Date.now()-86400001)],[good,'unknown'],[good,upload(),upload(),upload(),upload()]]) {
    assert.equal((await send(bad)).status,400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_messages').first().n,0);
    assert.equal(db.prepare('SELECT message_id FROM forum_message_images WHERE id=?').bind(good).first().message_id,null);
  }
  const files=[good,upload(),upload(),upload()];
  const sent=await send(files);
  assert.equal(sent.status,201);
  assert.equal((await send([good])).status,400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_messages').first().n,1);
  for(const [viewer,peer] of [['alice',b],['bob',a],['carol',a]]) {
    const {messages}=(await f.forum(viewer,null,{view:'messages',member:peer})).data;
    if(viewer==='carol')assert.deepEqual(messages,[]);
    else assert.deepEqual(new Set(messages[0].attachments),new Set(files));
  }
  await f.forum('bob',{action:'messageOptions',member:a,deleteThrough:sent.data.id});
  assert.deepEqual((await f.forum('bob',null,{view:'messages',member:a})).data.messages,[]);
  // Empty text is allowed only with a valid, fresh, private image. A failed
  // attempt must not consume the valid draft or persist an empty message.
  const reply=attachments=>f.forum('alice',{action:'messageSend',member:b,body:'   ',attachments});
  const own=upload();
  for(const invalid of [undefined,[],[good],[own,upload(b)],[own,upload(a,0)]]){
    assert.equal((await reply(invalid)).status,400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM forum_messages').first().n,1);
  }
  assert.equal((await reply([own])).status,201);
  const [image]=(await f.forum('bob',null,{view:'messages',member:a})).data.messages;
  assert.equal(image.body,'');
  assert.deepEqual(image.attachments,[own]);
  assert.deepEqual((await f.forum('carol',null,{view:'messages',member:a})).data.messages,[]);
});

async function deckFolderFixture(){
 const f=await fixture();
 await f.register('alice');
 const call=async(query='',data,member='alice')=>{
  const response=await decksRequest(new Request('https://dragonball.test/api/decks'+query,{
   method:data?'POST':'GET',headers:{Cookie:f.cookies[member]||'',Origin:'https://dragonball.test','Content-Type':'application/json'},
   body:JSON.stringify(data)
  }),f.env);
  return {status:response.status,...await response.json()};
 };
 const {userId}=await call();
 let version=0;
 async function save(decks,folders){
  const result=await call('',{version,userId,listPublic:true,data:{active:decks[0]?.id??null,decks,folders}});
  if(result.status===200)version=result.version;
  return result;
 }
 const deck={id:'one',name:'My strategy',tokui:'',personalities:Array(5).fill(null),mastery:null,sensei:null,
   cards:[],senseiDeck:[],visibility:'private'};
 return {...f,save,call,deck};
}

test('staff deck discussion edits survive autosaves separately from the deck name, cards, and privacy',async()=>{
 const f=await deckFolderFixture(),db=f.env.DB;
 for(const who of ['owner','helper'])await f.register(who);
 await f.auth('owner','claim-owner',{code:'test-owner-code'});
 db.prepare("UPDATE auth_accounts SET role='moderator' WHERE username='helper'").run();
 const deck={...f.deck,visibility:'public',name:'GT',format:'gt'};
 const another={...f.deck,visibility:'public',id:'two',name:'Mighty'};
 const save=async()=>f.save([deck,another],[]);
 const first=await save(),id=first.topics.one;
 // Start from an actual listed discussion without either override column.
 db.prepare('ALTER TABLE deck_discussions DROP COLUMN body_override').run();
 db.prepare('ALTER TABLE deck_discussions DROP COLUMN title_override').run();
 for(let i=0;i<2;i++)await forumDb({DB:{...db}});
 const detail=async who=>(await f.forum(who,null,{view:'topic',id})).data;
 const edit=(who,title,body)=>f.forum(who,{action:'topicEdit',id,title,body});
 const initial=(await detail(null)).topic;
 assert.equal(initial.deck_body_override,0);
 assert.equal((await detail('alice')).topic.can_edit,false);
 assert.equal((await edit('alice','Other',initial.body)).status,403);
 for(const staff of ['owner','helper'])assert.equal((await detail(staff)).topic.can_edit,true);
 const renamed=await edit('helper','  ZZ  ','  '+initial.body+'  ');
 assert.equal(renamed.status,200);
 assert.equal(renamed.data.title,'ZZ');
 assert.equal(renamed.data.body,initial.body);
 assert.equal(renamed.data.deck_body_override,0);
 deck.name='Alpha';
 deck.cards=[{id:'baby-015-black-combat-defense',name:'Black Combat Defense',qty:2}];
 assert.equal((await save()).status,200);
 const renamedPost=(await detail(null)).topic;
 assert.equal(renamedPost.title,'ZZ');
 assert.equal(renamedPost.body,'Public deck · 2 cards');
 assert.equal(renamedPost.deck.title,deck.name);
 assert.equal(renamedPost.deck.format,'Focused GT');
 assert.deepEqual((await f.call('?list=1&sort=name')).decks.map(d=>d.title),['Alpha','Mighty']);
 assert.equal((await f.call('?list=1&q=zz')).decks.length,0);
 assert.equal((await f.call('?list=1&q=alpha')).decks[0].topic_id,id);
 const edited=await edit('owner','Staff title','  Staff introduction  ');
 assert.equal(edited.status,200);
 assert.equal(edited.data.deck_body_override,1);
 assert.equal(edited.data.body,'Staff introduction');
 deck.name='Beta';
 deck.cards[0].qty=3;
 assert.equal((await save()).status,200);
 const post=(await detail(null)).topic;
 assert.equal(post.title,'Staff title');
 assert.equal(post.body,'Staff introduction');
 assert.equal(post.deck_body_override,1);
 assert.equal(post.deck.title,deck.name);
 assert.equal(post.deck.cards[0].qty,3);
 assert.equal(post.author,'alice');
 const shared=(await f.call('?share='+first.shares.one)).deck;
 assert.equal(shared.name,deck.name);
 assert.equal(shared.discussion.title,deck.name);
 assert.doesNotMatch(JSON.stringify((await f.call()).data),/Staff|override/);
 const replyId=(await f.forum('alice',{action:'reply',id,body:'A note'})).data.id;
 const correction={action:'replyEdit',id:replyId,body:'Corrected note'};
 assert.equal((await f.forum('helper',correction)).status,200);
 for(const visibility of ['unlisted','private']){
  deck.visibility=visibility;
  assert.equal((await save()).status,200);
  assert.equal((await f.forum('helper',null,{view:'topic',id})).status,404);
  const hidden=await detail('owner');
  assert.equal(hidden.topic.can_edit,false);
  assert.equal(hidden.topic.deck,null);
  assert.equal(hidden.replies[0].can_edit,false);
  assert.equal((await edit('owner','Blocked','Hidden change')).status,403);
  assert.equal((await f.forum('owner',correction)).status,403);
 }
 deck.visibility='public';
 assert.equal((await save()).topics.one,id);
 assert.equal((await detail(null)).topic.body,'Staff introduction');
 // A staff member may restore either field to the current automatic value.
 assert.equal((await edit('helper',deck.name,'Staff introduction')).status,200);
 deck.name='Updated in builder';
 assert.equal((await save()).status,200);
 assert.equal((await detail(null)).topic.title,deck.name);
 assert.equal((await detail(null)).topic.body,'Staff introduction');
 assert.equal((await edit('helper',deck.name,'Public deck · 3 cards')).data.deck_body_override,0);
 deck.cards=[];
 assert.equal((await save()).status,200);
 assert.equal((await detail(null)).topic.body,initial.body);
});

test('Decks forum followers see only new member discussions, never seeds, private saves or edits',async()=>{
 const f=await deckFolderFixture();
 await f.register('bob');
 const inbox=async name=>(await f.forum(name,null,{view:'notifications'})).data.notifications;
 for(const who of ['alice','bob']){
  assert.equal((await f.forum(who,{action:'categoryFollow',id:2,following:true})).status,200);
 }
 const {publishOfficialDecks}=await import('../src/community/official-decks.js');
 assert.equal(publishOfficialDecks(f.env.DB),true);
 for(const visibility of ['private','unlisted']){
  assert.equal((await f.save([{...f.deck,visibility}],[])).status,200);
 }
 assert.deepEqual(await inbox('bob'),[]);
 const listed={...f.deck,visibility:'public'};
 const created=await f.save([listed],[]);
 assert.equal(created.status,200);
 assert.deepEqual(await inbox('alice'),[]);
 const entry=(await inbox('bob'))[0];
 assert.equal(entry.topicId,created.topics.one);
 assert.equal(entry.actor.author,'alice');
 assert.equal(entry.followedForum,'Decks & Strategies');
 assert.equal((await f.save([{...listed,name:'Changed'}],[])).status,200);
 assert.equal((await f.save([f.deck],[])).status,200);
 assert.deepEqual(await inbox('bob'),[]);
 assert.equal((await f.save([listed],[])).status,200);
 assert.deepEqual((await inbox('bob')).map(n=>n.id),[entry.id]);
});

test('issue followers receive only new public topics, with anonymous summaries and no self-alerts',async()=>{
 const {db,request,payload,reports,inbox,forum}=await reportFixture();
 arenaReportsSchema(db);
 const board=db.prepare('SELECT issue_category_id FROM forum_settings').first().issue_category_id;
 for(const who of ['player','other']){
  assert.equal((await forum(who,{action:'categoryFollow',id:board,following:true})).status,200);
 }
 const full=await request('player',reports,{...payload,publicReport:true,issueTitle:'New issue'});
 const anonymous=await request('player',reports,{...payload,comment:'Private zoom'});
 assert.ok(full.topicId && anonymous.topicId);
 assert.deepEqual((await inbox('player')).notifications,[]);
 const guest=await request('guest',reports,payload);
 db.prepare('UPDATE forum_settings SET posting_open=0').run();
 assert.equal((await request('player',reports,payload)).topicId,null);
 const alerts=(await inbox('other')).notifications;
 assert.deepEqual(alerts.map(n=>n.topicId),[guest.topicId,anonymous.topicId,full.topicId]);
 assert.deepEqual(alerts.map(n=>n.actor.author),['Arena Reports','Arena Reports','player']);
 assert.doesNotMatch(JSON.stringify(alerts.slice(0,2)),/Private|player|Opponent stayed/);
 assert.deepEqual((await inbox('player')).notifications.map(n=>n.topicId),[guest.topicId]);
});

test('account folders stay private when sharing decks, survive legacy clients and preserve discussions',async()=>{
 const f=await deckFolderFixture();
 const {call,save,deck,forum,env:{DB:db}}=f;
 await f.register('bob');
 const folder={id:'private-folder',name:'Practice plans'};
 assert.deepEqual((await call()).data.folders,[]);
 assert.equal((await save([], [folder])).status,200);
 const publicDeck={...deck,visibility:'public',format:'expanded',folderId:folder.id};
 const unlisted={...publicDeck,id:'second',visibility:'unlisted'};
 const first=await save([publicDeck,unlisted],[folder]);
 assert.equal(first.status,200);
 const owner=(await call()).data;
 assert.deepEqual(owner.folders,[folder]);
 assert.equal(owner.decks[0].folderId,folder.id);
 assert.deepEqual((await call('',undefined,'bob')).data.folders,[]);
 for (const share of Object.values(first.shares)){
  const result=await call('?share='+share,undefined,null);
  assert.equal(result.deck.format,'expanded');
  assert.doesNotMatch(JSON.stringify(result),/folder|Practice plans/);
 }
 assert.doesNotMatch(JSON.stringify(db.prepare('SELECT data FROM public_decks').all().results),/folder|Practice plans/);
 const sharedTopic=await forum(null,null,{view:'topic',id:first.topics.one});
 assert.doesNotMatch(JSON.stringify(sharedTopic.data.topic.deck),/folder|Practice plans/);
 assert.equal(sharedTopic.data.topic.deck.format,'Expanded');
 const listing=await call('?list=1&format=expanded',undefined,null);
 assert.equal(listing.decks[0].format,'Expanded');
 assert.equal((await call('?list=1&format=z',undefined,null)).decks.length,0);

 // Simulate an older tab that only sends its deck collection.
 const legacy=owner.decks.map(({folderId,format,...d})=>d);
 assert.equal((await save(legacy)).status,200);
 const after=(await call()).data;
 assert.deepEqual(after.folders,[folder]);
 assert.equal(after.decks[1].folderId,folder.id);
 assert.equal(after.decks[1].format,'expanded');
 db.prepare('UPDATE forum_settings SET posting_open=0').run();
 const moved=await save([{...publicDeck,folderId:null,updatedAt:'2026-12-30'},unlisted],[{...folder,name:'Renamed'}]);
 assert.equal(moved.status,200);
 assert.deepEqual(moved.shares,first.shares);
 assert.deepEqual(moved.topics,first.topics);
 assert.equal((await call()).data.folders[0].name,'Renamed');
 assert.equal((await save(legacy,[])).status,200);
 assert.deepEqual((await call()).data.folders,[]);
});

test('account folder validation rejects malformed or duplicate folders and dangling references atomically',async()=>{
 const {save,deck,call}=await deckFolderFixture();
 const folder={id:'folder',name:'Finalists'};
 const assigned={...deck,folderId:folder.id};
 assert.equal((await save([assigned],[folder])).status,200);
 for(const invalid of [null,1,{},[],[folder,folder],[folder,{id:'b',name:'  FINALISTS '}],[null],
   [{...folder,id:''}],[{...folder,name:'  '}],[{...folder,name:'a'.repeat(71)}],
   Array.from({length:101},(_,i)=>({id:'folder'+i,name:'Deck '+i}))]) {
  assert.equal((await save([assigned],invalid)).status,400);
 }
 assert.equal((await save([{...deck,folderId:17}],[folder])).status,400);
 const saved=await call();
 assert.equal(saved.version,1);
 assert.deepEqual(saved.data.folders,[folder]);
 assert.equal(saved.data.decks[0].folderId,folder.id);
});

test('Expanded account saves enforce the CRD and allow older decks to be repaired in stages',async()=>{
 const {save,call,deck,env}=await deckFolderFixture();
 const {userId}=await call();
 const fist={id:'super-17-op31-super-dragon-fist',name:'Old printing'};
 const drill={id:'lost-episodes-p6-instant-teleportation-drill',name:'Old printing'};
 const banned={...deck,format:'expanded',cards:[fist]};
 assert.match((await save([banned],[])).error,/Super Dragon Fist.*banned in Expanded/);
 assert.match((await save([{...banned,format:'z'}],[])).error,/Super Dragon Fist.*not eligible/);
 const gt={...banned,id:'gt',format:'gt'};
 assert.equal((await save([gt],[])).status,200);
 assert.match((await save([{...gt,senseiDeck:[fist]}],[])).error,/Super Dragon Fist.*limited to one/);
 const sword={id:'irwin-toys-ir20-releasing-the-sword',name:'Old printing'};
 assert.match((await save([{...banned,cards:[sword],senseiDeck:[sword]}],[])).error,/Releasing the Sword.*limited/);
 const allowed={...deck,id:'new',format:'expanded',cards:[{...drill,qty:2}],senseiDeck:[drill]};
 assert.equal((await save([allowed],[])).status,200);
 assert.match((await save([{...allowed,senseiDeck:[drill,drill]}],[])).error,/limited to 3/);
 const old={...banned,senseiDeck:[{id:'baby-202-epic-battle-of-saiyans',name:'Old printing',qty:2}]};
 env.DB.prepare('UPDATE account_decks SET data=? WHERE user_id=?').bind(JSON.stringify({decks:[old],active:old.id}),userId).run();
 assert.equal((await save([old,allowed],[])).status,200);
 assert.equal((await save([{...old,visibility:'public'}],[])).status,400);
 assert.equal((await save([{...old,cards:[fist,fist]}],[])).status,400);
 const partial={...old,cards:[]};
 assert.equal((await save([partial,allowed],[])).status,200);
 assert.equal((await save([old,allowed],[])).status,400);
 assert.equal((await save([{...partial,senseiDeck:[],visibility:'public'},allowed],[])).status,200);
});

test('explicit deck formats validate canonical printings in every zone before publishing, while legacy drafts still load',async()=>{
 const {save,deck,call}=await deckFolderFixture();
 const z={id:'saiyan-158-goku',name:'Goku',game:'Dragon Ball GT'};
 const gt={id:'baby-015-black-combat-defense',name:'Wrong name',game:'Dragon Ball Z'};
 const zDraft={...deck,format:'z',visibility:'public',personalities:[z,null,null,null,null]};
 const gtDraft={...deck,id:'two',format:'gt',visibility:'public',cards:[gt]};
 const tuff=['tuff-enuff-tf1-black-smackdown','cell-games-redemptions-02-flashy-move'];
 const promos=[...tuff,'league-l1-5-energy-explosion','gt-league-l4-8-giru-s-broken-drill'];
 const mixed={...zDraft,id:'three',format:'expanded',cards:[gt,...promos.map(id=>({id,name:'Test card'}))]};
 const legacy={...deck,id:'legacy',cards:[{id:'old-save',name:'Unknown historical card'}]};
 const saved=await save([zDraft,gtDraft,mixed,legacy],[]);
 assert.equal(saved.status,200,JSON.stringify(saved));
 for(const [key,expected] of [['z','Focused Z'],['gt','Focused GT'],['expanded','Expanded']]){
  const entries=(await call('?list=1&format='+key,undefined,null)).decks;
  assert.equal(entries.length,1);
  assert.equal(entries[0].format,expected);
 }
 const reject=async change=>assert.equal((await save([{...zDraft,...change}],[])).status,400,JSON.stringify(change));
 for(const format of ['unknown','Z',['z'],null,7])await reject({format});
 for(const zone of ['cards','senseiDeck','mastery','sensei','personalities']){
  const value=zone==='personalities'?[gt,null,null,null,null]:['cards','senseiDeck'].includes(zone)?[gt]:gt;
  await reject({[zone]:value});
 }
 await reject({format:undefined,cards:[gt]});
 await reject({format:'gt'});
 await reject({advancement:'discard'});
 await reject({cards:legacy.cards});
 for(const format of ['z','gt']){
  for(const id of tuff){
   const invalid=await save([{...deck,format,cards:[{id,name:'Fake',game:'Dragon Ball GT'}]}],[]);
   assert.equal(invalid.status,400);
   assert.match(invalid.error,/Tuff Enuff/);
  }
 }
 const owner=await call();
 assert.equal(owner.version,1);
 assert.deepEqual(owner.data.decks.map(d=>d.format),['z','gt','expanded',undefined]);
 assert.deepEqual(owner.data.decks.find(d=>d.id===mixed.id).cards.map(c=>c.id),[gt.id,...promos]);
 assert.deepEqual(owner.shares,saved.shares);
});

test('forum admins can search by login or display name and safely assign or revoke moderator grants',async()=>{
  const {forum,auth,db}=await reportFixture();
  const isModerator=async name=>(await auth(name,'session')).data.user.isModerator;
  assert.equal(await isModerator('staff'),false);
  assert.equal(await isModerator('other'),false);
  const self=(await auth('staff','session')).data.user.memberId;
  const id=(await auth('other','session')).data.user.memberId;
  await auth('other','profile',{displayName:'Deck Expert'});
  db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES('site','publisher:reports','Reports','2026')").run();
  const find=async(q='',group='all')=>(await forum('staff',null,{view:'admin',q,group})).data;
  const payload={action:'memberPermissions',id,permissions:['topics','edit']};
  const grant=permissions=>forum('staff',{...payload,permissions});
  const restrict=banned=>forum('staff',{action:'memberModerate',id,banned,clearAbout:false});
  const profile=async()=>(await forum(null,null,{view:'member',id})).data.member;
  assert.equal((await find('other')).members[0].author,'Deck Expert');
  assert.equal((await find('EXpert')).members[0].username,'other');
  assert.equal((await find('Reports')).members[0].can_assign_moderator,false);
  assert.equal((await find('','admins')).members[0].member_id,self);
  assert.equal((await find('','admins')).members[0].can_assign_moderator,false);
  assert.equal((await forum('player',null,{view:'admin'})).status,403);
  assert.equal((await forum('guest',payload)).status,401);
  assert.equal((await forum('other',payload)).status,403);
  assert.equal((await forum('staff',payload,{},'https://other.test')).status,403);
  assert.equal((await forum('staff',{...payload,id:self})).status,403);
  assert.equal((await forum('staff',{...payload,id:'site'})).status,404);
  for(const invalid of [undefined,'reports',{},['edit','edit'],['admin'],['constructor'],[null]]) {
    assert.equal((await grant(invalid)).status,400);
  }
  assert.equal((await find()).stats.moderators,0);
  assert.equal((await forum('staff',payload)).status,200);
  const {stats,members}=await find('','moderators');
  assert.equal(stats.moderators,1);
  assert.deepEqual(members.map(m=>m.member_id),[id]);
  assert.deepEqual(members[0].permissions,['edit','topics']);
  assert.equal(members[0].member_group,'Moderator');
  assert.equal(await isModerator('other'),true);
  assert.equal((await profile()).member_group,'Moderator');
  assert.doesNotMatch(JSON.stringify(await profile()),/username|other|permissions/);
  const recipients=(await forum('player',null,{view:'messageMembers',q:'deck'})).data.members;
  assert.equal(recipients[0].member_group,'Moderator');
  assert.doesNotMatch(JSON.stringify(recipients),/username|other|permissions/);
  assert.equal((await auth('other','session')).data.user.isAdmin,false);
  assert.equal((await forum('other',null,{view:'admin'})).status,403);
  assert.equal((await forum('other',payload)).status,403);
  assert.equal((await grant([])).status,200);
  assert.equal(await isModerator('other'),false);
  assert.equal((await profile()).member_group,'Member');
  db.prepare("UPDATE auth_accounts SET role='moderator' WHERE username='other'").run();
  assert.equal(await isModerator('other'),true);
  assert.deepEqual((await find('other','moderators')).members[0].permissions,['edit','reports']);
  assert.equal((await grant(['reports'])).status,200);
  assert.deepEqual((await find('other','moderators')).members[0].permissions,['reports']);
  assert.equal((await restrict(true)).status,200);
  assert.equal(await isModerator('other'),false);
  assert.equal((await find('','banned')).members[0].can_assign_moderator,false);
  assert.equal((await grant(['issues'])).status,409);
  assert.equal((await forum('other',null,{view:'reports'})).status,403);
  assert.equal((await restrict(false)).status,200);
  assert.equal((await find()).stats.moderators,0);
  assert.equal((await forum('other',null,{view:'reports'})).status,403);
});

test('forum moderator powers are independent, protect private Arena reports and refresh without a new login',async()=>{
  const {db,request,reports,admin,forum,auth,payload}=await reportFixture();
  arenaReportsSchema(db);
  const memberId=(await auth('other','session')).data.user.memberId;
  const grant=async(...permissions)=>assert.equal((await forum('staff',{action:'memberPermissions',id:memberId,permissions})).status,200);
  const {topicId:id,id:reportId}=await request('player',reports,{...payload,comment:'Private Arena comment'});
  const news=(await forum('staff',{...topic,categoryId:4})).data.id;
  const edit={action:'topicEdit',id,title:'A public title',body:'Public summary',hideEdit:true};
  const pin={action:'topicModerate',id,pinned:true,locked:true};
  const status={action:'issueStatus',topicId:id,status:'fixed'};
  const send=async data=>(await forum('other',data)).status;
  const view=async key=>(await forum('other',null,{view:'topic',id:key??id})).data.topic;
  const unread=async()=>(await forum('other',null,{view:'notifications'})).data.unreadReports;
  const review=()=>forum('other',null,{view:'reports'});
  assert.equal((await forum('player',{action:'report',kind:'topic',id,message:'Please review'})).status,200);
  await grant('edit');
  assert.equal((await view()).can_edit,true);
  assert.equal(await send(edit),200);
  assert.equal(await send(pin),403);
  assert.equal(await send(status),403);
  assert.equal((await review()).status,403);
  assert.equal(await unread(),undefined);
  assert.equal(await send({action:'notificationsRead',all:true}),200);
  await grant('reports');
  assert.equal(await unread(),1);
  const entry=(await review()).data.reports[0];
  assert.equal(entry.message,'Please review');
  assert.equal(await send({action:'reportRead',id:entry.id}),200);
  assert.equal(await unread(),0);
  assert.equal((await view()).can_edit,false);
  assert.equal(await send(edit),403);
  await grant('topics');
  assert.equal((await view()).can_manage_topics,true);
  assert.equal((await view(news)).can_manage_topics,false);
  assert.equal(await send({...pin,id:news}),404);
  for(const extra of [{categoryId:2},{hidden:true}])assert.equal(await send({...pin,...extra}),403);
  assert.equal(await send(pin),200);
  assert.equal((await view()).locked,1);
  assert.equal((await view()).pinned,1);
  assert.equal(await send({action:'reportRead',id:entry.id}),403);
  assert.equal(await send(status),403);
  await grant('issues');
  assert.equal((await view()).can_manage_issues,true);
  assert.equal(await send(status),200);
  assert.equal((await view()).issue_status,'fixed');
  assert.equal((await view()).can_manage_topics,false);
  assert.equal(await send(pin),403);
  await grant('reports','topics','issues','edit');
  assert.doesNotMatch(JSON.stringify(await view()),/report_ids|admin_report_comments|Private/);
  assert.equal((await request('other',admin+'?id='+reportId)).status,403);
  assert.equal((await request('other',reports+'?id='+reportId)).status,404);
  for(const action of ['topicDelete','memberModerate','category','section','replyModerate','settings','news']){
    assert.equal(await send({action,id}),403);
  }
  db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
  assert.equal(await send(pin),404);
  assert.equal(await send(status),404);
  db.prepare('UPDATE forum_topics SET hidden=0 WHERE id=?').bind(id).run();
  await grant();
  for(const action of [edit,pin,status])assert.equal(await send(action),403);
  assert.equal((await review()).status,403);
});

test('sign-up keeps email private and preserves account and recovery credentials through upgrades',async()=>{
 const f=await fixture(),db=f.env.DB;
 await f.register('existing');
 // Model the deployed schema with an existing user and active session.
 db.prepare('DROP INDEX auth_accounts_email').run();
 db.prepare('ALTER TABLE auth_accounts DROP COLUMN email').run();
 const oldAccount=db.prepare("SELECT * FROM auth_accounts WHERE username='existing'").first();
 authSchema(db);
 const migrated=db.prepare("SELECT * FROM auth_accounts WHERE username='existing'").first();
 assert.deepEqual({...migrated},{...oldAccount,email:null});
 assert.equal((await f.auth('existing','session')).data.user.id,oldAccount.id);
 const registration={username:'Test_Player',email:'Player+signup@Example.test',password:'Three tiny paper lanterns',acceptedTerms:true};
 const created=await f.auth('new','register',registration);
 assert.equal(created.status,201);
 assert.ok(created.data.recoveryCode);
 authSchema(db);
 const profile=(await f.auth('new','session')).data.user;
 assert.equal(profile.username,'test_player');
 assert.equal(profile.displayName,registration.username);
 const savedEmail=()=>db.prepare('SELECT email FROM auth_accounts WHERE id=?').bind(profile.id).first('email');
 assert.equal(savedEmail(),'player+signup@example.test');
 const post=await f.forum('new',topic);
 const visible=await f.forum(null,null,{view:'topic',id:post.data.id});
 assert.equal(visible.data.topic.author,registration.username);
 assert.doesNotMatch(JSON.stringify([created.data,profile,visible.data]),/email|player\+signup/i);
 assert.equal((await f.auth('device','login',{username:'TEST_PLAYER',password:registration.password})).status,200);
 assert.equal((await f.auth('email','login',{username:'PLAYER+signup@example.test',password:registration.password})).status,200);
 assert.equal((await f.auth('email','session')).data.user.id,profile.id);
 assert.equal((await f.auth('other','register',{...registration,username:'other',email:'player+signup@example.test'})).status,409);
 assert.equal((await f.auth('device','login',{username:registration.email,password:'Wrong password'})).status,401);
 assert.equal((await f.auth('device','recover',{username:registration.email,recoveryCode:created.data.recoveryCode,password:'Another private passphrase'})).status,400);
 const recovered=await f.auth('device','recover',{username:registration.username,recoveryCode:created.data.recoveryCode,password:'Another private passphrase'});
 assert.equal(recovered.status,200);
 assert.equal(savedEmail(),'player+signup@example.test');
});

test('sign-up validates supplied addresses and matching passwords before writing account data',async()=>{
 const f=await fixture();
 const registration={username:'Test_Player',password:'Three tiny paper lanterns',acceptedTerms:true};
 for(const [i,email] of [null,13,[],['user@example.test'],'','invalid','dot..dot@example.test','bad@domain','user@a..test',
  'user@-a.test','name@example.test\n','a'.repeat(65)+'@example.test','name@'+'a'.repeat(64)+'.test'].entries()){
  const response=await f.auth('invalid'+i,'register',{...registration,email});
  assert.equal(response.status,400);
  assert.equal(response.data.error,'Enter a valid email address.');
 }
 const mismatch=await f.auth('mismatch','register',{...registration,email:'user@example.test',confirmPassword:'Different password'});
 assert.equal(mismatch.status,400);
 assert.match(mismatch.data.error,/do not match/);
 assert.equal(f.env.DB.prepare('SELECT COUNT(*) AS n FROM auth_accounts').first().n,0);
});

test('message search distinguishes title, body and the public names on each visible message',async()=>{
 const f=await fixture();
 for(const who of ['alice','bob','carol'])await f.register(who);
 const [a,b,c]=await Promise.all(['alice','bob','carol'].map(async who=>(await f.auth(who,'session')).data.user.memberId));
 const send=async(who,member,body,subject)=>(await f.forum(who,{action:'messageSend',member,body,subject})).data.id;
 const first=await send('alice',b,'Orange ladder','Night flight');
 const latest=await send('bob',a,'Current reply');
 await send('carol',a,'Scout meeting','Other subject');
 await send('bob',c,'Private exchange','Secret topic');
 await f.auth('alice','profile',{displayName:'Moon Pilot'});
 await f.auth('bob','profile',{displayName:'Star Scout'});
 const request=(scope,q,params={},who='alice')=>f.forum(who,null,{view:'messages',scope,q,...params});
 const find=async(...args)=>(await request(...args)).data.conversations;
 const bodies=async(...args)=>(await find(...args)).map(row=>row.body);
 assert.deepEqual(await bodies('title','NIGHT'),['Orange ladder']);
 assert.deepEqual(await bodies('body','Night'),[]);
 assert.deepEqual(await bodies('title','Orange'),[]);
 assert.deepEqual(await bodies('body,title','orange'),['Orange ladder']);
 assert.deepEqual(await bodies('body,title','Moon'),[]);
 assert.deepEqual(await bodies('sender','Scout'),['Current reply']);
 assert.deepEqual(await bodies('recipient','Scout'),['Orange ladder']);
 assert.deepEqual(await bodies('body,recipient','Scout'),['Scout meeting','Orange ladder']);
 assert.deepEqual(await bodies('body,title,recipient,sender','Scout'),['Scout meeting','Current reply']);
 assert.deepEqual(await bodies('sender','Moon'),['Orange ladder']);
 assert.deepEqual(await bodies('recipient','Moon'),['Scout meeting','Current reply']);
 assert.deepEqual(await bodies('sender','carol'),['Scout meeting']);
 assert.deepEqual(await bodies('recipient','carol'),[]);
 for(const term of ['bob','Secret topic','Private exchange','%'])assert.deepEqual(await bodies('body,title,recipient,sender',term),[]);
 assert.deepEqual(await bodies('messages','Night'),['Orange ladder']);
 assert.deepEqual(await bodies('members','Scout'),['Current reply']);
 assert.deepEqual(await bodies('all','Moon'),[]);
 const [older]=await find('recipient','Scout',{filter:'unread'});
 assert.deepEqual([older.id,older.unread,older.reply_count],[latest,1,1]);
 assert.deepEqual(await bodies('recipient','Scout',{filter:'read'}),[]);
 const options=data=>f.forum('alice',{action:'messageOptions',member:b,...data});
 assert.equal((await options({folder:'new'})).status,200);
 assert.deepEqual(await bodies('recipient','Scout'),[]);
 assert.deepEqual(await bodies('recipient','Scout',{folder:'new'}),['Orange ladder']);
 assert.equal((await options({deleteThrough:first})).status,200);
 assert.deepEqual(await bodies('recipient','Scout',{folder:'all'}),[]);
 assert.deepEqual(await bodies('body,title','Night',{folder:'all'}),[]);
 assert.deepEqual(await bodies('sender','Scout',{folder:'all'}),['Current reply']);
 assert.deepEqual(await bodies('sender','Moon',{},'bob'),['Orange ladder']);
});

test('message search accepts only legacy scopes or ordered combinations of the four search fields',async()=>{
 const f=await fixture();await f.register('alice');
 const search=scope=>f.forum('alice',null,{view:'messages',scope,q:'example'});
 const fields=['body','title','recipient','sender'];
 for(let mask=1;mask<16;mask++){
  const selection=fields.filter((field,i)=>mask&(1<<i)).join(',');
  assert.equal((await search(selection)).status,200,selection);
 }
 for(const bad of ['','recipient,','body,,title','body,body','title,body','sender,recipient','all,body','subject','recipient, sender','constructor']){
  const result=await search(bad);
  assert.equal(result.status,400,bad);
  assert.equal(result.data.error,'Invalid message search scope.');
 }
});

test('message image usage counts only the owner’s occupied upload slots on folder lists',async()=>{
 const f=await imageFixture();await f.register('alice');await f.register('bob');
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const usage=async(who,params={})=>(await f.forum(who,null,{view:'messages',...params})).data.imageUsage;
 const upload=()=>messageImageRequest(new Request('https://dragonball.test/api/forum/message-images',{
  method:'POST',headers:{Origin:'https://dragonball.test',Cookie:f.cookies.alice,'Content-Type':'image/jpeg','X-Forum-Member':a},
  body:Buffer.from([255,216,255,224,0,2,255,217])
 }),f.env);
 assert.deepEqual(await usage('alice'),{used:0,limit:2000});
 const {id}=await (await upload()).json();
 assert.deepEqual(await usage('alice'),{used:1,limit:2000});
 const sent=await f.forum('alice',{action:'messageSend',member:b,body:'A photo',attachments:[id]});
 assert.equal(sent.status,201);
 assert.deepEqual(await usage('bob'),{used:0,limit:2000});
 assert.equal(await usage('alice',{member:b}),undefined);
 assert.deepEqual(await usage('alice',{folder:'drafts',q:'absent'}),{used:1,limit:2000});
 f.env.DB.prepare(`WITH RECURSIVE slots(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM slots WHERE n<1998)
  INSERT INTO forum_message_images(id,owner_id,size,created_at,ready)
  SELECT 'slot-'||n,?,100,?,1 FROM slots`).bind(a,new Date().toISOString()).run();
 assert.equal((await upload()).status,201);
 assert.deepEqual(await usage('alice'),{used:2000,limit:2000});
 assert.equal((await upload()).status,409);
});

test('message availability is an account opt-out for both directions with readable history',async()=>{
 const f=await fixture();await f.register('alice');await f.register('bob');
 const a=(await f.auth('alice','session')).data.user.memberId,b=(await f.auth('bob','session')).data.user.memberId;
 const change=(who,expectedMemberId,disabled,origin)=>f.forum(who,{action:'messageAvailability',expectedMemberId,disabled},{},origin);
 const send=(who,member,body)=>f.forum(who,{action:'messageSend',member,body});
 const view=async(who,member)=>(await f.forum(who,null,{view:'messages',...(member?{member}:{})})).data;
 const find=async()=>(await f.forum('bob',null,{view:'messageMembers',q:'alice'})).data.members.map(m=>m.member_id);
 assert.equal((await view('alice')).messengerDisabled,false);
 assert.deepEqual(await find(),[a]);
 assert.equal((await change(null,a,true)).status,401);
 assert.equal((await change('alice',a,true,'https://evil.test')).status,403);
 assert.equal((await change('bob',a,true)).status,409);
 assert.equal((await change('alice',undefined,true)).status,409);
 for(const invalid of [null,undefined,1,'true',{}])assert.equal((await change('alice',a,invalid)).status,400);
 const original=await send('bob',a,'Our history');
 assert.equal(original.status,201);
 for(let i=0;i<2;i++)assert.deepEqual((await change('alice',a,true)).data,{ok:true,messengerDisabled:true});
 await f.auth('phone','login',{username:'alice',password:'My private password 123!'});
 assert.equal((await view('phone')).messengerDisabled,true);
 assert.deepEqual(await find(),[]);
 assert.equal((await send('bob',a,'Blocked incoming')).status,404);
 assert.equal((await send('alice',b,'Blocked outgoing')).status,403);
 const mine=await view('phone',b),theirs=await view('bob',a);
 assert.deepEqual([mine.messengerDisabled,mine.member.messengerDisabled],[true,false]);
 assert.deepEqual([theirs.messengerDisabled,theirs.member.messengerDisabled],[false,true]);
 for(const thread of [mine,theirs])assert.deepEqual(thread.messages.map(m=>m.body),['Our history']);
 assert.equal((await f.forum('alice',{action:'messagesRead',member:b,through:original.data.id})).status,200);
 assert.equal((await f.forum('alice',{action:'messageOptions',member:b,folder:'new'})).status,200);
 assert.deepEqual((await change('phone',a,false)).data,{ok:true,messengerDisabled:false});
 assert.deepEqual(await find(),[a]);
 assert.equal((await send('alice',b,'Sending again')).status,201);
 assert.equal((await send('bob',a,'Receiving again')).status,201);
 const restored=await view('alice',b);
 assert.equal(restored.folder,'new');
 assert.ok(restored.messages[0].read_at);
 assert.deepEqual(restored.messages.map(m=>m.body),['Our history','Sending again','Receiving again']);
 f.env.DB.prepare('UPDATE forum_members SET banned=1 WHERE id=?').bind(a).run();
 assert.equal((await change('alice',a,false)).status,403);
});

test('forum reactions migrate existing likes once and keep later changes on restart',async()=>{
 const backing=storage(),db=database(backing);
 authSchema(db);
 db.prepare('CREATE TABLE forum_likes(kind TEXT,post_id INTEGER,member_id TEXT,PRIMARY KEY(kind,post_id,member_id))').run();
 db.prepare("INSERT INTO forum_likes VALUES('topic',1,'legacy'),('reply',1,'legacy')").run();
 await forumDb({DB:db});
 const choices=()=>db.prepare('SELECT reaction FROM forum_likes ORDER BY kind').all().results.map(r=>r.reaction);
 assert.deepEqual(choices(),['like','like']);
 db.prepare("UPDATE forum_likes SET reaction='thanks' WHERE kind='reply'").run();
 await forumDb({DB:database(backing)});
 assert.deepEqual(choices(),['thanks','like']);
});

test('forum reactions replace old likes, count once per member, and can be withdrawn',async()=>{
 const f=await fixture();
 for(const who of ['alice','bob','carol'])await f.register(who);
 const id=(await f.forum('alice',topic)).data.id;
 const replyId=(await f.forum('bob',{action:'reply',id,body:'Interesting deck!'})).data.id;
 const react=(who,reaction,kind='topic',post=id)=>f.forum(who,{action:'react',kind,id:post,reaction});
 const detail=async who=>(await f.forum(who,null,{view:'topic',id})).data;
 assert.equal((await react(null,'like')).status,401);
 assert.equal((await react('alice','like')).status,403);
 assert.equal((await react('bob','thanks','reply',replyId)).status,403);
 for(const invalid of [undefined,'',true,'angry',['like']])assert.equal((await react('bob',invalid)).status,400);
 assert.equal((await f.forum('bob',{action:'like',kind:'topic',id,liked:true})).status,200);
 assert.equal((await detail('bob')).topic.reaction,'like');
 for(const choice of ['thanks','haha','agree','celebrate','like','like']){
   const {status,data}=await react('bob',choice);
   assert.equal(status,200);
   assert.deepEqual([data.reaction,data.like_count,data.likes_received],[choice,1,1]);
   assert.deepEqual(data.reaction_counts,{[choice]:1});
   assert.equal((await detail('bob')).topic.reaction,choice);
 }
 assert.equal((await react('carol','celebrate')).data.likes_received,2);
 assert.equal((await detail(null)).topic.reaction,null);
 assert.equal((await react('alice','thanks','reply',replyId)).data.liked,true);
 assert.equal((await detail('alice')).replies[0].reaction,'thanks');
 const secondThanks=(await react('carol','thanks','reply',replyId)).data;
 assert.equal(secondThanks.like_count,2);
 assert.deepEqual(secondThanks.reaction_counts,{thanks:2});
 const author=(await detail('bob')).topic.member_id;
 const reputation=async()=>(await f.forum(null,null,{view:'member',id:author})).data.member.likes_received;
 assert.equal(await reputation(),2);
 // Check both distinct badges on the topic and two identical badges on the reply.
 for(const [who,kind,post,remaining] of [['bob','topic',id,'celebrate'],['alice','reply',replyId,'thanks']]){
   const reload=async viewer=>{
     const page=await detail(viewer);
     return kind==='topic'?page.topic:page.replies[0];
   };
   assert.equal((await reload(who)).liked,true);
   const removed=await react(who,null,kind,post);
   assert.equal(removed.status,200);
   for(const state of [removed.data,await reload(who)]){
     assert.deepEqual([state.reaction,state.liked,state.like_count,state.likes_received],[null,false,1,1]);
     assert.deepEqual(state.reactions,[remaining]);
     assert.deepEqual(state.reaction_counts,{[remaining]:1});
     assert.deepEqual(state.reactors.map(r=>r.author),['carol']);
   }
   assert.equal((await react(who,null,kind,post)).data.like_count,1);
   assert.equal((await reload('carol')).reaction,remaining);
 }
 const last=await react('carol',null,'reply',replyId);
 for(const state of [last.data,(await detail('carol')).replies[0]]){
   assert.deepEqual([state.reaction,state.liked,state.like_count,state.reactions,state.reactors],[null,false,0,[],[]]);
   assert.deepEqual(state.reaction_counts,{});
 }
 assert.equal(await reputation(),1);
 f.env.DB.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 assert.equal(await reputation(),0);
 assert.equal((await react('bob','agree')).status,404);
 assert.equal((await react('carol','agree','reply',replyId)).status,404);
});

test('profile followers count private follows without exposing their identities',async()=>{
 const f=await fixture();
 for(const who of ['alice','bob','carol'])await f.register(who);
 const memberId=async who=>(await f.auth(who,'session')).data.user.memberId;
 const id=await memberId('alice'),bob=await memberId('bob'),carol=await memberId('carol');
 const follow=(who,publicly,following=true)=>f.forum(who,{action:'memberFollow',id,following,publicly});
 const profile=async who=>(await f.forum(who,null,{view:'member',id,content:'recent'})).data.member;
 assert.equal((await follow(null,true)).status,401);
 assert.ok((await follow('alice',true)).status>=400);
 assert.equal((await follow('bob','false')).status,400);
 assert.equal((await follow('bob',false)).data.following,true);
 assert.equal((await follow('bob',false)).data.follower_count,1);
 assert.equal((await follow('carol',true)).data.following_publicly,true);
 for(const who of [null,'alice','carol']){
   const m=await profile(who);
   assert.deepEqual([m.follower_count,m.anonymous_count],[2,1]);
   assert.deepEqual(m.public_followers.map(v=>v.member_id),[carol]);
   assert.ok(!JSON.stringify(m).includes(bob));
   assert.doesNotMatch(JSON.stringify(m),/bob|user_id|token_hash/);
 }
 assert.equal((await profile('bob')).following_publicly,false);
 assert.equal((await follow('bob',true)).data.anonymous_count,0);
 assert.equal((await follow('bob',false,false)).data.following,false);
 assert.equal((await profile(null)).follower_count,1);
});

test('only the topic starter can select one visible answer from another member',async()=>{
 const f=await fixture(),db=f.env.DB;
 for(const who of ['alice','bob','carol'])await f.register(who);
 const id=(await f.forum('alice',topic)).data.id;
 const reply=async who=>(await f.forum(who,{action:'reply',id,body:'Here is my answer.'})).data.id;
 const own=await reply('alice'),first=await reply('bob'),second=await reply('carol');
 const select=(who,answer,accepted=true)=>f.forum(who,{action:'solution',id:answer,accepted});
 const check=async(who,expected)=>{
   const member=(await f.auth(who,'session')).data.user.memberId;
   const {data}=await f.forum(null,null,{view:'member',id:member,content:'solutions'});
   assert.deepEqual([data.member.solution_count,data.total,data.activity.map(p=>p.id)],[expected.length,expected.length,expected]);
 };
 assert.equal((await select(null,first)).status,401);
 assert.equal((await select('bob',second)).status,403);
 assert.ok((await select('alice',own)).status>=400);
 assert.equal((await select('alice',first)).status,200);
 assert.equal((await f.forum(null,null,{view:'topic',id})).data.topic.solution_id,first);
 await check('bob',[first]);
 assert.equal((await select('alice',second)).status,200);
 await check('bob',[]);
 await check('carol',[second]);
 assert.equal((await select('alice',second,false)).status,200);
 await check('carol',[]);
 assert.equal((await select('alice',first)).status,200);
 db.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(first).run();
 await check('bob',[]);
 assert.ok(!(await f.forum(null,null,{view:'topic',id})).data.topic.solution_id);
 assert.ok((await select('alice',first)).status>=400);
 db.prepare('UPDATE forum_topics SET locked=1 WHERE id=?').bind(id).run();
 assert.ok((await select('alice',second)).status>=400);
});

test('notification preferences are private, validate partial updates and do not replay suppressed alerts',async()=>{
 const f=await fixture();
 for(const user of ['alice','bob'])await f.register(user);
 const prefs=who=>f.forum(who,null,{view:'notificationPreferences'});
 const save=patch=>f.forum('bob',{action:'notificationPreferences',...patch});
 const inbox=async()=>(await f.forum('bob',null,{view:'notifications'})).data;
 assert.equal((await prefs(null)).status,401);
 assert.equal((await f.forum(null,{action:'notificationPreferences',stopEmail:true})).status,401);
 assert.equal((await f.forum('bob',{action:'notificationPreferences',autoTopic:true},{},'https://evil.test')).status,403);
 const initial=(await prefs('bob')).data;
 assert.deepEqual(initial.channels.mentions,{list:true,email:false});
 assert.deepEqual(initial.channels.messenger,{email:false});
 assert.ok(Object.values(initial.channels).every(c=>!c.email));
 assert.equal((await save({expectedMemberId:(await prefs('alice')).data.memberId,autoTopic:true})).status,409);
 for(const invalid of [{frequency:'instant'}, {autoTopic:1}, {stopEmail:'true'}, {channels:{unknown:{list:true}}},
   {channels:{messenger:{list:true}}}, {channels:{mentions:{email:true}}}, {channels:{mentions:{list:'true'}}}])
   assert.equal((await save(invalid)).status,400);
 assert.deepEqual((await prefs('bob')).data,initial);
 assert.equal((await save({channels:{mentions:{list:false}},once:true})).status,200);
 const post=()=>f.forum('alice',{...topic,body:'Hi @bob, how is your deck?'});
 await post();
 assert.deepEqual((await inbox()).notifications,[]);
 assert.equal((await f.forum('bob',null,{view:'alerts'})).data.notifications,0);
 assert.equal((await prefs('alice')).data.channels.mentions.list,true);
 assert.equal((await save({channels:{mentions:{list:true}}})).data.once,true);
 assert.equal((await inbox()).unreadCount,0);
 const visible=await post();
 assert.deepEqual((await inbox()).notifications.map(n=>n.topicId),[visible.data.id]);
 assert.equal((await save({stopEmail:true})).data.channels.mentions.list,true);
 const paused=()=>f.env.DB.prepare('SELECT COUNT(*) AS n FROM notification_pause').first('n');
 f.env.DB.prepare('INSERT INTO notification_pause(member_id) VALUES(?)').bind(initial.memberId).run();
 await f.forum('bob',null,{view:'alerts'});
 await f.forum('bob',null,{view:'notifications',summary:1});
 await f.forum('alice',null,{view:'notifications'});
 assert.equal(paused(),1);
 await inbox();
 assert.equal(paused(),0);
 f.env.DB.prepare('INSERT INTO notification_pause(member_id) VALUES(?)').bind(initial.memberId).run();
 const request=new Request('https://dragonball.test/api/forum?view=alerts',
   {headers:{Cookie:f.cookies.bob,'X-Notification-Visit':'1'}});
 assert.equal((await onRequestGet({env:f.env,request})).status,200);
 assert.equal(paused(),0);
});

test('enabling follow email does not replay overdue digests',async()=>{
 const f=await fixture(),db=f.env.DB;
 for(const who of ['alice','bob'])await f.register(who);
 const id=(await f.forum('alice',topic)).data.id;
 await f.forum('bob',{action:'follow',id,following:true,frequency:'daily'});
 const member=(await f.forum('bob',null,{view:'notificationPreferences'})).data.memberId;
 db.prepare('INSERT INTO notification_email(member_id,address) VALUES(?,?)').bind(member,'bob@example.test').run();
 f.env.MAIL_SEND_ENABLED='true';
 f.env.MAIL_OUTBOUND={send:async()=>assert.fail('Unexpected email')};
 await f.forum('alice',{action:'reply',id,body:'Before opting in'});
 db.prepare('UPDATE forum_follow_events SET due_at=1 WHERE member_id=?').bind(member).run();
 const saved=await f.forum('bob',{action:'notificationPreferences',channels:{following:{email:true}}});
 assert.equal(saved.data.channels.following.email,true);
 assert.equal((await f.forum('bob',null,{view:'notifications'})).data.notifications[0].digest,'daily');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notification_outbox').first('n'),0);
});

test('automatic follows honor per-post opt-outs and preserve existing subscriptions',async()=>{
 const f=await fixture();
 await f.register('alice');await f.register('bob');
 const save=patch=>f.forum('alice',{action:'notificationPreferences',...patch});
 const follow=id=>f.env.DB.prepare('SELECT frequency,publicly,last_read_reply FROM forum_follows WHERE topic_id=?').bind(id).first();
 assert.equal((await save({autoTopic:true,autoReply:true,frequency:'weekly',publicly:true})).status,200);
 const common=(await f.forum('alice',null,{view:'categories'})).data;
 assert.ok(common.autoTopic&&common.autoReply);
 const own=(await f.forum('alice',topic)).data.id;
 assert.equal(follow(own).frequency,'weekly');
 assert.equal(follow(own).publicly,1);
 assert.equal(follow((await f.forum('alice',{...topic,followTopic:false})).data.id),null);
 const other=(await f.forum('bob',topic)).data.id;
 const reply=(id,options)=>f.forum('alice',{action:'reply',id,body:'Cool idea!',...options});
 await reply(other,{followTopic:false});
 assert.equal(follow(other),null);
 await save({frequency:'immediate',publicly:false,channels:{following:{list:false}}});
 const comment=await reply(other);
 assert.equal(follow(other).last_read_reply,comment.data.id);
 assert.equal(follow(other).publicly,0);
 await reply(own);
 assert.equal(follow(own).frequency,'weekly');
 assert.equal(follow(own).publicly,1);
 await f.forum('bob',{action:'reply',id:other,body:'Thanks!'});
 assert.equal((await f.forum('alice',null,{view:'notifications'})).data.unreadCount,0);
});

test('reaction notifications show public names and respect withdrawal, visibility and deletion',async()=>{
 const f=await fixture();
 for(const user of ['alice','bob','carol'])await f.register(user);
 const id=(await f.forum('alice',topic)).data.id;
 const reply=(await f.forum('alice',{action:'reply',id,body:'Here is my deck list.'})).data.id;
 const inbox=async()=>(await f.forum('alice',null,{view:'notifications'})).data;
 const react=(who,reaction,kind='reply')=>f.forum(who,{action:'react',reaction,kind,id:kind==='reply'?reply:id});
 await react('bob','thanks');
 await react('bob','like');
 await react('carol','agree');
 const notices=await inbox();
 assert.equal(notices.unreadCount,2);
 assert.ok(notices.notifications.every(n=>n.reason==='reaction'&&n.url==='/forums/topic/'+id+'?reply='+reply));
 assert.deepEqual(notices.notifications.map(n=>n.actor.author),['carol','bob']);
 assert.doesNotMatch(JSON.stringify(notices),/user_id|token_hash|password|@example/);
 await react('carol',null);
 assert.equal((await inbox()).unreadCount,1);
 f.env.DB.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(reply).run();
 assert.equal((await inbox()).unreadCount,0);
 await react('bob','like','topic');
 assert.equal((await inbox()).unreadCount,1);
 await f.auth('alice','claim-owner',{code:'test-owner-code'});
 assert.equal((await f.forum('alice',{action:'replyDelete',id:reply})).status,200);
 assert.equal((await inbox()).unreadCount,1);
});

test('forum rank alerts use published post milestones and do not duplicate regained ranks',async()=>{
 const f=await fixture();await f.register('alice');
 const id=(await f.forum('alice',topic)).data.id;
 const member=(await f.auth('alice','session')).data.user.memberId;
 const seed=f.env.DB.prepare("INSERT INTO forum_replies(topic_id,member_id,body,created_at) VALUES(?,?,'Historical reply','2020-01-01')");
 for(let i=0;i<48;i++)seed.bind(id,member).run();
 const cross=()=>f.forum('alice',{action:'reply',id,body:'One more reply'});
 const inbox=async()=>(await f.forum('alice',null,{view:'notifications'})).data;
 const last=await cross();
 const [notice]=(await inbox()).notifications;
 assert.equal(notice.reason,'rank');
 assert.equal(notice.topicTitle,'Namekian');
 assert.equal(notice.url,'/forums/#member/'+member);
 f.env.DB.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(last.data.id).run();
 await cross();
 assert.equal((await inbox()).unreadCount,1);
});

test('reaction details and previews show only public profiles, newest first, and honor moderation',async()=>{
 const f=await fixture(), db=f.env.DB;
 for(const who of ['alice','bob','carol','dave'])await f.register(who);
 const avatar='https://example.com/kai.webp';
 await f.auth('bob','profile',{displayName:'Kai & Jo',avatarUrl:avatar});
 const bob=(await f.auth('bob','session')).data.user;
 const id=(await f.forum('alice',topic)).data.id;
 const replyId=(await f.forum('alice',{action:'reply',id,body:'My reply'})).data.id;
 const detail=async params=>f.forum(null,null,{view:'reactions',kind:'topic',id,...params});
 const post=async()=>(await f.forum(null,null,{view:'topic',id})).data;
 const react=async(who,reaction,kind='topic')=>(await f.forum(who,{action:'react',kind,id:kind==='reply'?replyId:id,reaction})).data;
 const onReply={kind:'reply',id:replyId};
 assert.equal((await detail({kind:'message'})).status,400);
 assert.equal((await detail({reaction:'bad'})).status,400);
 assert.equal((await detail({id:12345})).status,404);
 assert.deepEqual((await detail()).data.people,[]);
 await react('carol','celebrate');
 await react('dave','like');
 const saved=await react('bob','thanks');
 assert.equal(saved.like_count,3);
 assert.deepEqual(saved.reaction_counts,{like:1,thanks:1,celebrate:1});
 assert.deepEqual(saved.reactors.map(r=>r.author),['Kai & Jo','dave','carol']);
 assert.deepEqual(saved.reactors[0],{author:'Kai & Jo',member_id:bob.memberId});
 assert.deepEqual((await post()).topic.reactors,saved.reactors);
 const all=(await detail()).data;
 assert.doesNotMatch(JSON.stringify(all),/user_id|token_hash|password|bob/);
 assert.deepEqual(all.counts,{like:1,thanks:1,celebrate:1,haha:0,agree:0});
 assert.equal(all.total,3);
 const person=all.people[0];
 assert.ok(Number.isFinite(Date.parse(person.created_at)));
 assert.deepEqual(person,{member_id:bob.memberId,author:'Kai & Jo',avatar,reaction:'thanks',created_at:person.created_at});
 const filtered=(await detail({reaction:'thanks'})).data;
 assert.deepEqual(filtered.people,[person]);
 assert.deepEqual(filtered.counts,all.counts);
 assert.equal(filtered.total,3);
 await react('dave','thanks','reply');
 assert.deepEqual((await post()).replies[0].reactors.map(n=>n.author),['dave']);
 assert.equal((await detail(onReply)).data.total,1);
 db.prepare("UPDATE forum_members SET banned=1 WHERE author='dave'").run();
 assert.equal((await detail()).data.total,2);
 assert.equal((await detail(onReply)).data.total,0);
 assert.deepEqual((await post()).topic.reaction_counts,{thanks:1,celebrate:1});
 assert.deepEqual((await post()).replies[0].reaction_counts,{});
 assert.deepEqual((await post()).topic.reactors.map(r=>r.author),['Kai & Jo','carol']);
 db.prepare('UPDATE forum_replies SET hidden=1 WHERE id=?').bind(replyId).run();
 assert.equal((await detail(onReply)).status,404);
 db.prepare('UPDATE forum_replies SET hidden=0 WHERE id=?').bind(replyId).run();
 db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(id).run();
 assert.equal((await detail()).status,404);
 assert.equal((await detail(onReply)).status,404);
});

test('three public names preview all reaction totals on topics and replies, including the author’s own posts',async()=>{
 const f=await fixture(), db=f.env.DB;
 await f.register('alice');
 const id=(await f.forum('alice',topic)).data.id;
 const reply=(await f.forum('alice',{action:'reply',id,body:'My reply'})).data.id;
 const reactions=['thanks','like','celebrate','thanks','like','thanks','like'];
 const names=reactions.map((_,i)=>'Reader'+i);
 const times=reactions.map((_,i)=>new Date(Date.UTC(2026,11,24+i)).toISOString());
 for(const i of [3,6,0,1,5,2,4]){
   const name=names[i];
   db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES(?,?,?,'now')").bind(name,'private-'+name,name).run();
   db.prepare("INSERT INTO forum_likes(kind,post_id,member_id,reaction,created_at) VALUES('topic',?,?,?,?),('reply',?,?,?,?)")
     .bind(id,name,reactions[i],times[i],reply,name,i<2?'agree':'haha',times[i]).run();
 }
 const posts=(await f.forum('alice',null,{view:'topic',id})).data;
 for(const [kind,post,expected] of [['topic',posts.topic,{like:3,thanks:3,celebrate:1}],['reply',posts.replies[0],{haha:5,agree:2}]]){
   assert.equal(post.like_count,7);
   assert.deepEqual(post.reaction_counts,expected);
   assert.deepEqual(post.reactors.map(person=>person.author),['Reader6','Reader5','Reader4']);
   const detail=async reaction=>(await f.forum('alice',null,{view:'reactions',kind,id:post.id,reaction})).data;
   const all=await detail('all');
   assert.equal(all.total,7);
   assert.deepEqual(all.people.map(p=>p.author),names.toReversed());
   assert.deepEqual(all.people.map(p=>p.created_at),times.toReversed());
   for(const [reaction,count] of Object.entries(expected)){
     const filtered=await detail(reaction);
     assert.equal(filtered.total,7);
     assert.deepEqual(filtered.counts,all.counts);
     assert.equal(filtered.counts[reaction],count);
     assert.deepEqual(filtered.people,all.people.filter(person=>person.reaction===reaction));
   }
 }
});

test('reaction filters page independently without inventing timestamps for legacy reactions',async()=>{
 const f=await fixture(), db=f.env.DB;
 await f.register('alice');
 const id=(await f.forum('alice',topic)).data.id;
 for(let i=1;i<=25;i++){
   const user='user'+i;
   db.prepare("INSERT INTO forum_members(id,user_id,author,created_at) VALUES(?,?,?,'now')").bind(user,'private-'+user,user).run();
   db.prepare("INSERT INTO forum_likes(kind,post_id,member_id,reaction) VALUES('topic',?,?,?)")
     .bind(id,user,i<=21?'like':'haha').run();
 }
 const page=async(reaction,current)=>(await f.forum(null,null,{view:'reactions',kind:'topic',id,page:current,reaction})).data;
 const first=await page('all',1);
 assert.equal(first.pages,2);
 assert.equal(first.people.length,20);
 assert.equal(first.people[0].author,'user25');
 assert.ok(first.people.every(user=>user.created_at===null));
 const last=await page('like',2);
 assert.equal(last.total,25);
 assert.equal(last.pages,2);
 assert.deepEqual(last.people.map(user=>user.author),['user1']);
 assert.equal((await page('haha',5)).page,1);
 assert.equal((await page('thanks',1)).people.length,0);
});

test('public issue reactions do not reveal the private report or its reporter',async()=>{
 const {db,request,payload,reports,forum}=await reportFixture();
 arenaReportsSchema(db);
 const {topicId:id}=await request('player',reports,payload);
 assert.equal((await forum('other',{action:'react',kind:'topic',id,reaction:'thanks'})).status,200);
 const list=(await forum(null,null,{view:'reactions',kind:'topic',id})).data;
 assert.deepEqual(list.people.map(n=>n.author),['other']);
 assert.doesNotMatch(JSON.stringify(list),/player|Private|report_id|Opponent stayed/i);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { generateKeyPair, exportJWK, exportPKCS8, jwtVerify, SignJWT } from 'jose';
import { authRequest, authSchema } from '../src/community/auth.js';
import { database } from '../src/community/database.js';
import { forumDb } from '../src/community/forum.js';

const site='https://dragonballocg.com',apple='https://appleid.apple.com';
const failed='/account/?mode=register&oauth=error';
const signing=await generateKeyPair('RS256'),other=await generateKeyPair('RS256');
const appleKey=await generateKeyPair('ES256',{extractable:true});
const publicKey={...await exportJWK(signing.publicKey),kid:'test-id',alg:'RS256',use:'sig'};
const cookie=(response,name='__Host-dragon_oauth')=>response.headers.getSetCookie().find(s=>s.startsWith(name+'='))?.split(';')[0];
const location=response=>response.headers.get('location');
async function fixture(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 const DB=database({
  sql:{exec(query,...args){const rows=sql.prepare(query).all(...args);return {toArray:()=>rows};}},
  transactionSync(fn){
   sql.exec('SAVEPOINT tx');
   try{const result=fn();sql.exec('RELEASE tx');return result;}
   catch(error){sql.exec('ROLLBACK TO tx; RELEASE tx');throw error;}
  }
 });
 const env={DB,GOOGLE_CLIENT_ID:'google-id',GOOGLE_CLIENT_SECRET:'google-test-secret',APPLE_CLIENT_ID:'apple-id',
  APPLE_KEY_ID:'test-key',APPLE_TEAM_ID:'test-team',APPLE_PRIVATE_KEY:(await exportPKCS8(appleKey.privateKey)).replaceAll('\n','\\n')};
 authSchema(DB);await forumDb(env);
 const mock={exchanges:[],claims:{},key:signing.privateKey};
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(url==='https://challenges.cloudflare.com/turnstile/v0/siteverify'){
   return Response.json({success:JSON.parse(init.body).response==='passed',action:'register',hostname:'dragonballocg.com'});
  }
  if(url==='https://www.googleapis.com/oauth2/v3/certs'||url===apple+'/auth/keys')return Response.json({keys:[publicKey]});
  if(url!=='https://oauth2.googleapis.com/token'&&url!==apple+'/auth/token')throw Error('unexpected fetch');
  mock.exchanges.push({url,...init});
  if(mock.failure)return Response.json({error:'private provider diagnostics'},{status:400});
  const now=Math.floor(Date.now()/1000),isApple=url.startsWith(apple);
  const payload={sub:'stable-subject',nonce:mock.nonce,iat:now,exp:now+300,
   iss:isApple?apple:'https://accounts.google.com',aud:isApple?'apple-id':'google-id',
   email:'Person@Example.test',email_verified:isApple?'true':true,...mock.claims};
  const id_token=await new SignJWT(payload).setProtectedHeader({kid:'test-id',alg:'RS256'}).sign(mock.key);
  return Response.json({id_token,access_token:'private access token',refresh_token:'private refresh token'});
 });
 function send(action,{cookies='',data,form,origin=site,host=site,headers={}}={}){
  return authRequest(new Request(host+'/api/auth/'+action,{
   headers:{Origin:origin,Cookie:cookies,...(data?{'Content-Type':'application/json'}:{}),...headers},
   ...(data||form?{method:'POST',body:form||JSON.stringify(data)}:{})
  }),env);
 }
 async function start(provider='google',next='/forums/#messages?folder=new'){
  const response=await send('oauth/start?'+new URLSearchParams({provider,next}));
  assert.equal(response.status,303);
  const url=new URL(location(response)),params=url.searchParams;
  assert.equal(params.get('redirect_uri'),site+'/api/auth/oauth/callback/'+provider);
  assert.equal(params.get('response_type'),'code');
  assert.notEqual(params.get('nonce'),params.get('state'));
  mock.nonce=params.get('nonce');
  return {url,response,cookies:cookie(response),params,provider,state:params.get('state')};
 }
 function redeem(flow,extra={}){
  const values=new URLSearchParams({state:flow.state,code:'single-use-code',...extra});
  const route='oauth/callback/'+flow.provider;
  return flow.provider==='apple'?send(route,{form:values,cookies:flow.cookies,origin:apple}):send(route+'?'+values,{cookies:flow.cookies});
 }
 const complete=(cookies,username,values={})=>send('oauth/complete',{cookies,data:{username,acceptedTerms:true,...values}});
 const session=async response=>(await (await send('session',{cookies:cookie(response,'dragon_session')})).json()).user;
 const count=table=>DB.prepare('SELECT count(*) n FROM '+table).first('n');
 return {send,start,redeem,complete,session,mock,env,count,DB};
}

test('provider discovery is restricted to configured services on the registered HTTPS host',async t=>{
 const {send,env}=await fixture(t);
 assert.deepEqual(await (await send('providers')).json(),{google:true,apple:true});
 assert.deepEqual(await (await send('providers',{host:'https://preview.test'})).json(),{google:false,apple:false});
 assert.equal((await send('oauth/start?provider=google',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 delete env.GOOGLE_CLIENT_SECRET;delete env.APPLE_PRIVATE_KEY;
 assert.deepEqual(await (await send('providers')).json(),{google:false,apple:false});
 for(const provider of ['google','apple','constructor','unknown']){
  assert.equal((await send('oauth/start?provider='+provider)).status,404);
 }
});

for(const provider of ['google','apple'])test(provider+' signup requires terms before creating or linking the account',async t=>{
 const {start,redeem,send,complete,count}=await fixture(t);
 const cookies=cookie(await redeem(await start(provider)));
 for(const acceptedTerms of [undefined,false,'true']){
  const result=await send('oauth/complete',{cookies,data:{username:'Player',acceptedTerms}});
  assert.equal(result.status,400);
  assert.match((await result.json()).error,/accept the terms/i);
  assert.equal(result.headers.get('set-cookie'),null);
 }
 assert.equal(count('auth_signups'),1);
 for(const table of ['auth_accounts','auth_identities','auth_sessions','forum_members'])assert.equal(count(table),0);
 assert.equal((await complete(cookies,'Player')).status,201);
 assert.equal(count('auth_signups'),0);
});

test('Google requires a chosen display name, enforces Turnstile, rotates cookies and preserves recovery',async t=>{
 const {start,redeem,send,complete,session,env,count,DB,mock}=await fixture(t);
 const flow=await start(),{params}=flow;
 assert.equal(flow.url.origin,'https://accounts.google.com');
 assert.equal(params.get('scope'),'openid email');
 assert.equal(params.get('code_challenge_method'),'S256');
 assert.doesNotMatch(flow.url.href,/secret|messages|verifier/);
 assert.match(flow.response.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
 const callback=await redeem(flow),pending=cookie(callback);
 assert.equal(location(callback),'/account/?mode=oauth');
 assert.equal(callback.headers.get('referrer-policy'),'no-referrer');
 assert.equal(callback.headers.get('cache-control'),'no-store');
 assert.equal(cookie(callback,'dragon_session'),undefined);
 assert.notEqual(pending,flow.cookies);
 const [exchange]=mock.exchanges;
 assert.equal(exchange.redirect,'error');
 assert.equal(exchange.body.get('client_secret'),env.GOOGLE_CLIENT_SECRET);
 assert.equal(exchange.body.get('redirect_uri'),params.get('redirect_uri'));
 assert.equal(createHash('sha256').update(exchange.body.get('code_verifier')).digest('base64url'),params.get('code_challenge'));
 assert.equal(count('auth_accounts'),0);
 assert.deepEqual(await (await send('oauth/pending',{cookies:pending})).json(),{provider:'google'});
 assert.equal((await complete(flow.cookies,'Player')).status,401);
 assert.equal((await send('oauth/complete',{data:{username:'Player'},cookies:pending,origin:'https://other.test'})).status,403);
 assert.equal((await complete(pending,'?')).status,400);
 assert.equal((await complete(pending,'admin')).status,400);
 env.TURNSTILE_SITE_KEY='public';env.TURNSTILE_SECRET_KEY='private';
 assert.equal((await complete(pending,'Player')).status,400);
 const password='untrusted-password';
 const done=await complete(pending,'Player',{'cf-turnstile-response':'passed',email:'other@example.test',password,role:'admin'});
 assert.equal(done.status,201);
 const {recoveryCode,next}=await done.json();
 assert.match(recoveryCode,/^[0-9a-f]{64}$/);
 assert.equal(next,'/forums/#messages?folder=new');
 assert.match(done.headers.getSetCookie().find(value=>value.startsWith('__Host-')),/Max-Age=0/);
 const profile=await session(done);
 assert.equal(profile.displayName,'Player');assert.equal(profile.username,'player');
 assert.equal(profile.isAdmin,false);assert.ok(profile.memberId);assert.ok(!('email' in profile));
 assert.equal(DB.prepare('SELECT email FROM auth_accounts').first('email'),'person@example.test');
 assert.equal(count('auth_signups'),0);
 assert.equal((await complete(pending,'Other')).status,401);
 delete env.TURNSTILE_SITE_KEY;delete env.TURNSTILE_SECRET_KEY;
 assert.equal((await send('login',{data:{username:'player',password}})).status,401);
 const reset=await send('recover',{data:{username:'player',password:'different-password',recoveryCode}});
 assert.equal(reset.status,200);
 assert.equal(await session(done),null);
 mock.claims={email:undefined,email_verified:undefined};
 const login=await redeem(await start('google','/decks/'));
 assert.equal(location(login),'/decks/');
 assert.equal((await session(login)).id,profile.id);
 assert.equal(count('auth_accounts'),1);
});

test('Apple requires its own form POST and a signed server-side client secret, ignoring form profile data',async t=>{
 const {start,send,redeem,complete,session,mock,env,DB}=await fixture(t);
 const flow=await start('apple','//external.test');
 assert.equal(flow.url.origin,apple);assert.equal(flow.params.get('response_mode'),'form_post');
 assert.match(flow.response.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=None/);
 const route='oauth/callback/apple',form=new URLSearchParams({state:flow.state,code:'wrong-origin'});
 assert.equal((await send(route+'?'+form,{cookies:flow.cookies})).status,405);
 assert.equal((await send(route,{cookies:flow.cookies,origin:'https://other.test',form})).status,403);
 assert.equal(location(await send(route,{cookies:flow.cookies,origin:apple,data:{state:flow.state}})),failed);
 assert.equal(mock.exchanges.length,0);
 const callback=await redeem(flow,{user:JSON.stringify({email:'forged@example.test',name:'fake'})});
 assert.equal(location(callback),'/account/?mode=oauth');
 const [exchange]=mock.exchanges;
 const {payload,protectedHeader}=await jwtVerify(exchange.body.get('client_secret'),appleKey.publicKey,
  {issuer:env.APPLE_TEAM_ID,audience:apple,subject:env.APPLE_CLIENT_ID,algorithms:['ES256']});
 assert.equal(protectedHeader.kid,env.APPLE_KEY_ID);assert.equal(payload.exp-payload.iat,300);
 const done=await complete(cookie(callback),'Player');
 assert.equal(done.status,201);
 assert.equal((await done.json()).next,'/forums/');
 assert.equal(DB.prepare('SELECT email FROM auth_accounts').first('email'),'person@example.test');
 const user=await session(done);
 mock.claims={email:undefined,email_verified:undefined};
 const login=await redeem(await start('apple'));
 assert.equal((await session(login)).id,user.id);
});

test('browser binding, provider, state and TTL are checked before single-use code exchange',async t=>{
 const {start,redeem,send,mock,DB,complete,count}=await fixture(t);
 const first=await start(),second=await start();
 for(const bad of [{...second,cookies:''},{...second,cookies:first.cookies},{...second,provider:'apple'},{...second,state:first.state}]){
  assert.equal(location(await redeem(bad)),failed);
 }
 assert.equal(location(await send('oauth/callback/google?code=x&state='+second.state+'&state='+first.state,{cookies:second.cookies})),failed);
 assert.equal(mock.exchanges.length,0);
 const results=await Promise.all([redeem(second),redeem(second)]);
 assert.deepEqual(results.map(location).sort(),['/account/?mode=oauth',failed]);
 assert.equal(mock.exchanges.length,1);
 DB.prepare('UPDATE auth_challenges SET expires_at=0').run();
 assert.equal(location(await redeem(first)),failed);
 assert.equal(mock.exchanges.length,1);
 DB.prepare('UPDATE auth_signups SET expires_at=0').run();
 assert.equal((await complete(cookie(results.find(r=>location(r)!==failed)),'Player')).status,401);
 assert.equal(count('auth_accounts'),0);
 const canceled=await start();
 assert.equal(location(await redeem(canceled,{error:'access_denied'})),failed);
 assert.equal(location(await redeem(canceled)),failed);
 assert.equal(mock.exchanges.length,1);
});

test('bad signature, OIDC claim and provider errors never establish signup or echo private data',async t=>{
 const {start,redeem,mock,count}=await fixture(t);
 const now=Math.floor(Date.now()/1000);
 for(const claims of [
  {nonce:'other'},{nonce:undefined},{sub:''},{iss:'https://other.test'},{aud:'other'},
  {aud:['google-id','other']},{azp:'other'},{exp:now-1},{exp:undefined},{iat:now-7200},
  {email_verified:false},{email_verified:'false'},{email:undefined},{email:'invalid'}
 ]){
  mock.claims=claims;
  const callback=await redeem(await start());
  assert.equal(location(callback),failed,JSON.stringify(claims));
  assert.equal(callback.headers.get('set-cookie'),null);
  assert.equal(await callback.text(),'');
 }
 mock.claims={};mock.key=other.privateKey;
 assert.equal(location(await redeem(await start())),failed);
 mock.failure=true;
 assert.equal(location(await redeem(await start())),failed);
 for(const table of ['auth_signups','auth_sessions','auth_identities','auth_accounts'])assert.equal(count(table),0);
});

test('local or other-provider email ownership never links accounts, and only a matching subject signs in',async t=>{
 const {send,start,redeem,complete,count,mock,session}=await fixture(t);
 await send('register',{data:{username:'Local',password:'test-password',email:'person@example.test',acceptedTerms:true}});
 const google=await redeem(await start());
 assert.equal((await complete(cookie(google),'NewMember')).status,409);
 assert.equal(count('auth_identities'),0);
 mock.claims={email:'different@example.test'};
 const newMember=await redeem(await start());
 assert.equal((await complete(cookie(newMember),'Local')).status,409);
 const done=await complete(cookie(newMember),'NewMember');
 assert.equal(done.status,201);
 const appleLogin=await redeem(await start('apple'));
 assert.equal(location(appleLogin),'/account/?mode=oauth');
 assert.equal((await complete(cookie(appleLogin),'Another')).status,409);
 mock.claims.sub='changed-subject';
 const distinct=await redeem(await start());
 assert.equal(location(distinct),'/account/?mode=oauth');
 assert.equal(await session(distinct),null);
 assert.equal(count('auth_accounts'),2);assert.equal(count('auth_identities'),1);
 mock.claims={email:'person@example.test'};
 for(const candidate of ['https://evil.test/','/\\evil.test','/foo/..//evil.test','/%2fevil.test','/api/auth/oauth/start?provider=apple']){
  const returning=await redeem(await start('google',candidate));
  assert.equal(location(returning),'/forums/');
  assert.equal((await session(returning)).username,'newmember');
 }
});

test('the Worker only forwards a cross-origin Apple POST to the exact provider callback',async()=>{
 const { readFileSync }=await import('node:fs');
 const { runInNewContext }=await import('node:vm');
 const { API_SECURITY_HEADERS }=await import('../src/community/security.js');
 // Isolate the public router just as the Arena lobby tests do. The Community
 // stub records which requests made it through routing and the origin guard.
 const source=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8')
   .replace(/^export \{ Community \}[^\n]*\n/m,'').replace(/^import [^\n]*\n/gm,'')
   .replace('export default {','const worker = {').replace('export class GameRoom','class GameRoom');
 const worker=runInNewContext(source+'\nworker;',{Request,Response,URL,API_SECURITY_HEADERS,DurableObject:class{}});
 const calls=[];
 const env={COMMUNITY:{getByName:()=>({fetch:req=>{calls.push(req.url);return new Response('routed');}})}};
 const callback='/api/auth/oauth/callback/apple';
 const post=(path,origin)=>worker.fetch(new Request(site+path,{method:'POST',headers:{Origin:origin}}),env);
 for(const path of ['/api/auth/register','/api/auth/oauth/complete','/api/auth/oauth/callback/google',callback+'/', '/api/forum']){
  assert.equal((await post(path,apple)).status,403);
 }
 assert.equal((await post(callback,'https://other.example')).status,403);
 assert.deepEqual(calls,[]);
 assert.equal((await post(callback,apple)).status,200);
 assert.equal((await post('/api/auth/login',site)).status,200);
 assert.deepEqual(calls,[site+callback,site+'/api/auth/login']);
});

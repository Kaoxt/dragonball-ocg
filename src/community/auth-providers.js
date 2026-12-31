import { randomBytes } from 'node:crypto';
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'jose';
import { IssueError } from './issues.js';
import { API_SECURITY_HEADERS } from './security.js';
import { hash, readSession } from './session.js';

// Only the registered production host can initiate or redeem an authorization.
// In particular, a preview host must never select the redirect URI.
const origin='https://dragonballocg.com';
const appleOrigin='https://appleid.apple.com';
const providers={
 google:{
  authorize:'https://accounts.google.com/o/oauth2/v2/auth',
  token:'https://oauth2.googleapis.com/token',
  keys:createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  issuers:['https://accounts.google.com','accounts.google.com']
 },
 apple:{
  authorize:appleOrigin+'/auth/authorize',token:appleOrigin+'/auth/token',
  keys:createRemoteJWKSet(new URL(appleOrigin+'/auth/keys')),issuers:[appleOrigin]
 }
};
const redirectUri=provider=>origin+'/api/auth/oauth/callback/'+provider;
const lifetime=600;
const random=()=>randomBytes(32).toString('hex');
const failed='/account/?mode=register&oauth=error';
const clientId=(env,provider)=>provider==='apple'?env.APPLE_CLIENT_ID:env.GOOGLE_CLIENT_ID;
const configured=(...values)=>values.every(value=>typeof value==='string'&&value.trim().length>0);
export function providerStatus(url,env){
 return {
  google:url.origin===origin&&configured(env.GOOGLE_CLIENT_ID,env.GOOGLE_CLIENT_SECRET),
  apple:url.origin===origin&&configured(env.APPLE_CLIENT_ID,env.APPLE_TEAM_ID,env.APPLE_KEY_ID,env.APPLE_PRIVATE_KEY)
 };
}

export function providerSchema(db){
 db.batch([
  db.prepare(`CREATE TABLE IF NOT EXISTS auth_identities(
   provider TEXT NOT NULL,subject_hash TEXT NOT NULL,user_id TEXT NOT NULL UNIQUE REFERENCES auth_accounts(id) ON DELETE CASCADE,
   PRIMARY KEY(provider,subject_hash))`),
  db.prepare(`CREATE TABLE IF NOT EXISTS auth_challenges(
   cookie_hash TEXT PRIMARY KEY,provider TEXT NOT NULL,state_hash TEXT NOT NULL,nonce_hash TEXT NOT NULL,
   verifier TEXT,destination TEXT NOT NULL,expires_at INTEGER NOT NULL)`),
  db.prepare('CREATE INDEX IF NOT EXISTS auth_challenges_expiry ON auth_challenges(expires_at)'),
  db.prepare(`CREATE TABLE IF NOT EXISTS auth_signups(
   cookie_hash TEXT PRIMARY KEY,provider TEXT NOT NULL,subject_hash TEXT NOT NULL,email TEXT NOT NULL,
   destination TEXT NOT NULL,expires_at INTEGER NOT NULL)`),
  db.prepare('CREATE INDEX IF NOT EXISTS auth_signups_expiry ON auth_signups(expires_at)')
 ]);
}

function destination(value){
 const fallback='/forums/';
 if(!value||value.length>2048||!value.startsWith('/')||value.startsWith('//')||/[\\\x00-\x1f\x7f]/.test(value))return fallback;
 const url=new URL(value,origin);
 // Dot-segment normalization can produce a new scheme-relative path.
 if(url.origin!==origin||/^\/(?:\/|%2f|%5c|api(?:\/|$))/i.test(url.pathname))return fallback;
 return url.pathname+url.search+url.hash;
}

// Apple POSTs its authorization code cross-site. Only this one-time cookie
// needs SameSite=None. Never weaken the authenticated session cookie.
const flowCookie=(token='',crossSite=false)=>`__Host-dragon_oauth=${token}; Path=/; HttpOnly; Secure; SameSite=${crossSite?'None':'Lax'}; Max-Age=${token?lifetime:0}`;
function cookieHash(request){
 const token=/(?:^|;\s*)__Host-dragon_oauth=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get('Cookie')||'')?.[1];
 return token?hash(token):'';
}
function redirect(location,...cookies){
 const headers=new Headers({...API_SECURITY_HEADERS,'Cache-Control':'no-store',Location:location});
 for(const cookie of cookies)headers.append('Set-Cookie',cookie);
 return new Response(null,{status:303,headers});
}

export async function startProvider(request,env){
 const url=new URL(request.url),provider=url.searchParams.get('provider');
 if(!Object.hasOwn(providers,provider)||!providerStatus(url,env)[provider])throw new IssueError('Sign-in provider unavailable.',404);
 if(request.headers.has('Sec-Fetch-Site')&&!['same-origin','none'].includes(request.headers.get('Sec-Fetch-Site')))throw new IssueError('Invalid request origin.',403);
 if(await readSession(request,env))return redirect('/account/');
 const db=env.DB,now=Date.now(),token=random(),state=random(),nonce=random();
 const verifier=provider==='google'?random():null;
 const authorize=new URL(providers[provider].authorize);
 const params=new URLSearchParams({
  client_id:clientId(env,provider),response_type:'code',redirect_uri:redirectUri(provider),
  scope:provider==='google'?'openid email':'email',state,nonce
 });
 if(verifier){
  params.set('code_challenge_method','S256');
  params.set('code_challenge',Buffer.from(hash(verifier),'hex').toString('base64url'));
 }else params.set('response_mode','form_post');
 authorize.search=params;
 db.batch([
  db.prepare('DELETE FROM auth_challenges WHERE expires_at<=? OR cookie_hash=?').bind(now,cookieHash(request)),
  db.prepare('DELETE FROM auth_signups WHERE expires_at<=? OR cookie_hash=?').bind(now,cookieHash(request)),
  db.prepare('INSERT INTO auth_challenges(cookie_hash,provider,state_hash,nonce_hash,verifier,destination,expires_at) VALUES(?,?,?,?,?,?,?)')
   .bind(hash(token),provider,hash(state),hash(nonce),verifier,destination(url.searchParams.get('next')),now+lifetime*1000)
 ]);
 return redirect(authorize.href,flowCookie(token,provider==='apple'));
}

async function appleClientSecret(env){
 const key=await importPKCS8(env.APPLE_PRIVATE_KEY.trim().replaceAll('\\n','\n'),'ES256');
 return new SignJWT({}).setProtectedHeader({alg:'ES256',kid:env.APPLE_KEY_ID})
  .setIssuer(env.APPLE_TEAM_ID).setSubject(env.APPLE_CLIENT_ID).setAudience(appleOrigin)
  .setIssuedAt().setExpirationTime('5m').sign(key);
}
async function exchangeCode(provider,env,code,challenge){
 const config=providers[provider],audience=clientId(env,provider);
 const body=new URLSearchParams({
  grant_type:'authorization_code',code,client_id:audience,redirect_uri:redirectUri(provider),
  client_secret:provider==='apple'?await appleClientSecret(env):env.GOOGLE_CLIENT_SECRET
 });
 if(challenge.verifier)body.set('code_verifier',challenge.verifier);
 const response=await fetch(config.token,{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error();
 const tokens=await response.json();
 if(tokens.error||typeof tokens.id_token!=='string')throw Error();
 const {payload}=await jwtVerify(tokens.id_token,config.keys,{
  algorithms:['RS256'],issuer:config.issuers,audience,maxTokenAge:lifetime,
  requiredClaims:['exp','iat','sub','nonce']
 });
 if(typeof payload.sub!=='string'||!payload.sub.trim()||payload.sub.length>255||
    typeof payload.nonce!=='string'||hash(payload.nonce)!==challenge.nonce_hash||
    (Array.isArray(payload.aud)&&payload.aud.length!==1)||
    (payload.azp!==undefined&&payload.azp!==audience))throw Error();
 return payload;
}
async function appleForm(request){
 const max=16384;
 if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type')||'')||
    Number(request.headers.get('Content-Length'))>max||!request.body)throw Error();
 const decoder=new TextDecoder(),reader=request.body.getReader();
 let body='',size=0;
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>max){await reader.cancel();throw Error();}
  body+=decoder.decode(value,{stream:true});
 }
 return new URLSearchParams(body+decoder.decode());
}

export async function providerCallback(request,env,issueSession,registrationEmail){
 const url=new URL(request.url),provider=url.pathname.split('/').at(-1),apple=provider==='apple';
 if(request.method!==(apple?'POST':'GET'))throw new IssueError('Method not allowed.',405);
 if(apple&&request.headers.get('Origin')!==appleOrigin)throw new IssueError('Invalid request origin.',403);
 if(!providerStatus(url,env)[provider])return redirect(failed);
 try{
  if(apple&&url.search)throw Error();
  const db=env.DB,params=apple?await appleForm(request):url.searchParams;
  const [state,...extras]=params.getAll('state');
  if(extras.length||!/^[0-9a-f]{64}$/.test(state))throw Error();
  // Bind the provider, the state AND this browser. Consume before any network
  // request, so concurrent callbacks cannot both redeem the same flow.
  const challenge=db.prepare(`DELETE FROM auth_challenges WHERE cookie_hash=? AND provider=? AND state_hash=? AND expires_at>?
   RETURNING nonce_hash,verifier,destination`).bind(cookieHash(request),provider,hash(state),Date.now()).first();
  const [code,...duplicates]=params.getAll('code');
  if(!challenge||params.has('error')||!code||duplicates.length||code.length>4096||
     (params.has('iss')&&(params.getAll('iss').length!==1||!providers[provider].issuers.includes(params.get('iss')))))throw Error();
  const claims=await exchangeCode(provider,env,code,challenge);
  const subject=hash(claims.sub);
  const account=db.prepare(`SELECT a.id,a.password_version FROM auth_identities i JOIN auth_accounts a ON a.id=i.user_id
   WHERE i.provider=? AND i.subject_hash=?`).bind(provider,subject).first();
  if(account)return redirect(challenge.destination,issueSession(db,request,account),flowCookie());

  // Never match an existing account by email. Only a signed, verified address
  // can be carried into a new registration. Ignore Apple's form "user" field.
  if(claims.email_verified!==true&&!(apple&&claims.email_verified==='true'))throw Error();
  const email=registrationEmail(claims.email);
  if(!email)throw Error();
  const signup=random();
  db.prepare('INSERT INTO auth_signups(cookie_hash,provider,subject_hash,email,destination,expires_at) VALUES(?,?,?,?,?,?)')
   .bind(hash(signup),provider,subject,email,challenge.destination,Date.now()+lifetime*1000).run();
  return redirect('/account/?mode=oauth',flowCookie(signup));
 }catch{
  // JWT validation failures can contain provider claims. Neither log them nor
  // reflect codes, state, tokens or upstream error details in the redirect.
  return redirect(failed);
 }
}

const expired=()=>new IssueError('Sign-up expired. Please sign in with your provider again.',401);
export function pendingProvider(request,env){
 const pending=env.DB.prepare('SELECT * FROM auth_signups WHERE cookie_hash=? AND expires_at>?').bind(cookieHash(request),Date.now()).first();
 if(!pending||!providerStatus(new URL(request.url),env)[pending.provider])throw expired();
 return {...pending,clearCookie:flowCookie()};
}
// Called inside the account/profile transaction after Turnstile verification.
// A retry on an unavailable name keeps the signup. Only one account can win.
export function linkNewAccount(db,userId,pending){
 const taken=db.prepare('DELETE FROM auth_signups WHERE cookie_hash=? AND expires_at>?').bind(pending.cookie_hash,Date.now()).run();
 if(!taken.meta.changes)throw expired();
 if(db.prepare('SELECT 1 FROM auth_identities WHERE provider=? AND subject_hash=?').bind(pending.provider,pending.subject_hash).first()){
  throw new IssueError('This sign-in is already registered. Please sign in again.',409);
 }
 db.prepare('INSERT INTO auth_identities(provider,subject_hash,user_id) VALUES(?,?,?)')
  .bind(pending.provider,pending.subject_hash,userId).run();
}

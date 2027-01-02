import {gzipSync,gunzipSync} from 'node:zlib';
import {gatefoldPair,gatefoldStackError} from '../../public/cards/gatefolds.js';
import {gtBackers} from '../../public/cards/gt-backers.js';
import {normalizePlaymat} from '../../public/arena-playmats.js';
import {normalizeCardBack, normalizeCoin} from '../../public/arena-accessories.js';
import {assertNoHiTechAllyAdditions, assertNoBannedCards, assertTokuiRestrictions} from '../../public/decks/eligibility.js';
import {assertBuilderFormat, isDeckFormat} from '../../public/decks/format.js';
import {readSession,assertSameOrigin} from './session.js';
import {IssueError} from './issues.js';
import {directoryPage, discussion, normalizeDeckAvatar, ownerTopics, sharedDeck, syncDiscussions} from './deck-discussions.js';
import {API_SECURITY_HEADERS} from './security.js';

// A full library can exceed the SQLite row limit. Keep small libraries in
// their existing JSON format and compress larger snapshots only at rest.
const maxLibraryBytes=4*1024*1024;
const maxStoredBytes=1024*1024;
function encodeLibrary(data){
  const json=JSON.stringify(data);
  const bytes=Buffer.byteLength(json);
  if(bytes<=maxStoredBytes)return json;
  if(bytes>maxLibraryBytes)throw new IssueError('Deck collection exceeds 4 MB.',413);
  const packed='gzip:'+gzipSync(json,{level:1}).toString('base64');
  if(packed.length>maxStoredBytes)throw new IssueError('Deck collection is too large to store.',413);
  return packed;
}
function decodeLibrary(value){
  if(!value.startsWith('gzip:'))return JSON.parse(value);
  const bytes=Buffer.from(value.slice(5),'base64');
  return JSON.parse(gunzipSync(bytes,{maxOutputLength:maxLibraryBytes}).toString());
}

function normalizeAccessories(deck) {
  if (Object.hasOwn(deck,'playmat')) deck.playmat = normalizePlaymat(deck.playmat);
  if (Object.hasOwn(deck,'cardBack')) deck.cardBack = normalizeCardBack(deck.cardBack);
  if (Object.hasOwn(deck,'coin')) deck.coin = normalizeCoin(deck.coin);
}

function collectionFolders(data, saved, previous) {
  // Older open tabs omit folder metadata. Preserve the current account's
  // folders inside the same version-checked transaction as the deck edits.
  const legacy = data.folders===undefined;
  const folders = legacy ? (saved?.folders ?? []) : data.folders;
  if (!Array.isArray(folders) || folders.length>100) throw new IssueError('Save up to 100 folders.');
  const ids=new Set(), names=new Set();
  data.folders=folders.map(folder=>{
    const id=folder?.id, name=typeof folder?.name==='string'?folder.name.trim():'';
    if (typeof id!=='string' || !id || id.length>80 || id.trim()!==id || ids.has(id) || /[\x00-\x1f\x7f]/.test(id))
      throw new IssueError('Invalid folder ID.');
    if (!name || name.length>70 || /[\x00-\x1f\x7f]/.test(name))
      throw new IssueError('Use a folder name between 1 and 70 characters.');
    const key=name.normalize().toLowerCase();
    if (names.has(key)) throw new IssueError('Choose a different name for each folder.');
    ids.add(id);
    names.add(key);
    return {id,name};
  });
  for (const deck of data.decks) {
    const prior=previous.get(deck.id);
    if (legacy && deck.folderId===undefined && prior?.folderId) deck.folderId=prior.folderId;
    if (deck.folderId!=null && !ids.has(deck.folderId)) throw new IssueError('Choose a folder in My Decks.');
  }
}

// Incomplete drafts can be saved before the full Arena deck-size checks.
// Always resolve eligibility by catalog ID across every starting and draw pile.
function checkFormat(deck, prior) {
  if (deck.format===undefined && isDeckFormat(prior?.format)) deck.format=prior.format;
  if (deck.format!==undefined && !isDeckFormat(deck.format)) throw new Error('Choose Expanded, Focused Z or Focused GT.');
  assertBuilderFormat(deck,prior);
}

export async function decksRequest(request,env,{backers=gtBackers}={}){
 const db=env.DB,reply=(data,status=200)=>Response.json(data,{status,headers:{...API_SECURITY_HEADERS,'Cache-Control':'no-store'}});
 try{
  const params=new URL(request.url).searchParams,share=params.get('share');
  if(request.method==='GET'&&params.has('list'))return reply(directoryPage(db,params));
  if(request.method==='GET'&&share){
   const row=db.prepare('SELECT data FROM public_decks WHERE share_id=?').bind(share).first();
   if(!row)throw new IssueError('This deck is private or no longer available.',404);
   return reply({deck:{...sharedDeck(normalizeDeckAvatar(JSON.parse(row.data))),discussion:discussion(db,{share})}});
  }
  const sharesFor=id=>Object.fromEntries(db.prepare('SELECT deck_id,share_id FROM public_decks WHERE user_id=?').bind(id).all().results.map(r=>[r.deck_id,r.share_id]));
  const user=await readSession(request,env);if(!user)throw new IssueError('Log in to create and save decks.',401);
  db.prepare("CREATE TABLE IF NOT EXISTS account_decks(user_id TEXT PRIMARY KEY,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL)").run();
  if(request.method==='GET'){
   const row=db.prepare('SELECT data,version FROM account_decks WHERE user_id=?').bind(user.id).first();
   const data=row?decodeLibrary(row.data):{decks:[],active:null},topics=ownerTopics(db,user.id);
   data.folders ??= [];
   // Before the directory, share links were the only audience promised.
   for(const deck of data.decks){
    normalizeDeckAvatar(deck);
    normalizeAccessories(deck);
    if (!isDeckFormat(deck.format)) delete deck.format;
    if(deck.visibility==='public'&&!Object.hasOwn(topics,deck.id))deck.visibility='unlisted';
   }
   return reply({shares:sharesFor(user.id),topics,userId:user.id,version:row?.version||0,data});
  }
  if(request.method!=='POST')throw new IssueError('Method not allowed.',405);
  if(!assertSameOrigin(request))throw new IssueError('Invalid request origin.',403);
  if(!request.headers.get('Content-Type')?.includes('application/json'))throw new IssueError('Send JSON.',415);
  const reader=request.body?.getReader();if(!reader)throw new IssueError('Missing deck data.');
  let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxLibraryBytes){await reader.cancel();throw new IssueError('Deck collection exceeds 4 MB.',413);}chunks.push(value);}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{throw new IssueError('Invalid deck data.');}
  if(body.userId!==user.id)throw new IssueError('Your account changed. Reload before editing decks.',409);
  if(!Number.isSafeInteger(body.version)||body.version<0)throw new IssueError('Invalid deck version.');
  const data=body.data;
  if(!data||!Array.isArray(data.decks)||data.decks.length>100)throw new IssueError('Save up to 100 decks.');
  const ids=new Set();
  for(const d of data.decks){
   if(size>maxStoredBytes && Buffer.byteLength(JSON.stringify(d))>maxStoredBytes)throw new IssueError('A single deck exceeds 1 MB.',413);
   if(!d||typeof d.id!=='string'||d.id.length>80||ids.has(d.id)||typeof d.name!=='string'||d.name.length>70||typeof d.tokui!=='string'||d.tokui.length>30||!Array.isArray(d.personalities)||![5,6].includes(d.personalities.length)||!Array.isArray(d.cards)||!Array.isArray(d.senseiDeck)||d.cards.length>200||d.senseiDeck.length>200)throw new IssueError('Invalid deck.');
   if(d.cards.some(c=>!c)||d.senseiDeck.some(c=>!c))throw new IssueError('Invalid card.');
   if(d.advancement!==undefined&&!['anger','discard'].includes(d.advancement))throw new IssueError('Invalid advancement method.');
   if(d.visibility!==undefined&&!['private','unlisted','public'].includes(d.visibility))throw new IssueError('Invalid deck visibility.');
   d.visibility=d.visibility||'private';
   normalizeDeckAvatar(d);
   normalizeAccessories(d);
   try {
    if(d.personalities.length===6&&!backers.supportsSixthLevel(d))throw new Error('Six levels require a GT Main Personality stack.');
    const backer=backers.validateDeck(d);
    // Save only canonical backer identity. Never retain caller-supplied mechanics or image markup.
    d.backer=backer?{id:backer.id,name:backer.name,image:backer.image,type:backer.type,number:backer.number,set:backer.set}:null;
   } catch(e) { throw new IssueError(e.message); }
   ids.add(d.id);
   for(const c of [...d.cards,...d.senseiDeck,...d.personalities,d.mastery,d.sensei,d.backer].filter(Boolean)){
    if(typeof c.id!=='string'||c.id.length>160||typeof c.name!=='string'||c.name.length>200||c.qty!==undefined&&(!Number.isInteger(c.qty)||c.qty<1||c.qty>90))throw new IssueError('Invalid card.');
   }
  }
  if(data.active!==null&&!ids.has(data.active))throw new IssueError('Invalid active deck.');
  const version=db.transaction(()=>{
   const row=db.prepare('SELECT data,version FROM account_decks WHERE user_id=?').bind(user.id).first();
   if((row?.version||0)!==body.version)throw new IssueError('Decks changed on another device. Export your changes, then reload.',409);
   const saved=row?decodeLibrary(row.data):null;
   const previous=new Map((saved?.decks ?? []).map(deck=>[deck.id,deck]));
   collectionFolders(data,saved,previous);
   try{
    for(const deck of data.decks){
     checkFormat(deck,previous.get(deck.id));
     const error=gatefoldStackError(deck.personalities);
     if(error){
       const prior=previous.get(deck.id);
       // Save unrelated edits to legacy drafts while their owners repair the stack.
       const priorFaces=(prior?.personalities || []).filter(gatefoldPair).map(card=>card.id);
       const newFace=deck.personalities.filter(gatefoldPair).some(card=>{
         const index=priorFaces.indexOf(card.id);
         if(index<0)return true;
         priorFaces.splice(index,1);
         return false;
       });
       if(!gatefoldStackError(prior?.personalities) || newFace || (deck.visibility==='public' && prior.visibility!=='public'))throw new Error(error);
     }
     assertNoBannedCards(deck);
     assertTokuiRestrictions(deck);
     assertNoHiTechAllyAdditions(deck,previous.get(deck.id));
    }
   }
   catch(e){throw new IssueError(e.message);}
   // Older open browser tabs may send legacy link-only decks back unchanged.
   const topics=ownerTopics(db,user.id);
   for(const deck of data.decks)if(deck.visibility==='public'&&previous.get(deck.id)?.visibility==='public'&&!Object.hasOwn(topics,deck.id)&&body.listPublic!==true)deck.visibility='unlisted';
   syncDiscussions(db,user,data.decks,previous);
   const next=body.version+1;
   db.prepare('INSERT INTO account_decks(user_id,data,version,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,version=excluded.version,updated_at=excluded.updated_at').bind(user.id,encodeLibrary(data),next,new Date().toISOString()).run();
   // Rebuild only this owner's public projection in the same transaction.
   const oldShares=sharesFor(user.id);
   db.prepare('DELETE FROM public_decks WHERE user_id=?').bind(user.id).run();
   for(const deck of data.decks.filter(d=>d.visibility!=='private')){
    db.prepare('INSERT INTO public_decks(share_id,user_id,deck_id,data) VALUES(?,?,?,?)').bind((Object.hasOwn(oldShares,deck.id)&&!(deck.visibility==='unlisted'&&Object.hasOwn(topics,deck.id))?oldShares[deck.id]:crypto.randomUUID()),user.id,deck.id,JSON.stringify(sharedDeck(deck))).run();
   }
   return next;
  });
  return reply({version,shares:sharesFor(user.id),topics:ownerTopics(db,user.id)});
 }catch(e){return reply({error:e instanceof IssueError?e.message:'Unable to sync decks. Please try again.'},e instanceof IssueError?e.status:500);}
}

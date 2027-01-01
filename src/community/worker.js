import { deliverNotificationMail, scheduleNotificationMail } from './notification-mail.js';
import { mailSchema, mailRequest } from './mail.js';
import { uploadSchema, uploadRequest } from './uploads.js';
import { arenaReportsSchema, arenaReportsRequest } from './arena-reports.js';
import { arenaChatSchema, arenaChatRequest, presenceWindow } from './arena-chat.js';
import { arenaLobbySchema, setArenaTable, listArenaTables, setArenaInvite, resolveArenaInvite, clearArenaInvite } from './arena-lobby.js';
import { arenaLearningSchema, startPractice, finishPractice, recordMultiplayer } from './arena-learning.js';
import { decksRequest } from './decks-api.js';
import { publishOfficialDecks } from './official-decks.js';
import { coverRequest } from './profile-cover.js';
import { avatarRequest } from './avatar-upload.js';
import { DurableObject } from 'cloudflare:workers';
import { database } from './database.js';
import { authSchema, authRequest } from './auth.js';
import { forumDb } from './forum.js';
import { publicTopic } from './topic-page.js';
import { migrateKurtUsername, migrateKaoxtIdentity, grantKaoxtAdministrator, grantJarrettAdministrator } from './account-migrations.js';
import { onRequestGet, onRequestPost } from './forum-api.js';
import { messageImageRequest } from './message-images.js';
import { forumImageRequest } from './forum-images.js';
import { API_SECURITY_HEADERS } from './security.js';
export class Community extends DurableObject{
 arenaVisitors = new Map();
 retryMailSchedule = false;
 constructor(ctx,env){super(ctx,env);this.db=database(ctx.storage);this.communityEnv={...env,DB:this.db};ctx.blockConcurrencyWhile(async()=>{authSchema(this.db);uploadSchema(this.db);await forumDb(this.communityEnv);if(migrateKurtUsername(this.db)==='conflict')console.warn('Requested account rename could not run: username already in use.');if(migrateKaoxtIdentity(this.db)==='conflict')console.warn('Requested Kaoxt identity restore could not run: username already in use.');grantKaoxtAdministrator(this.db);
  if (grantJarrettAdministrator(this.db) === 'applied') console.info('Applied the requested Jarrett administrator grant.');
  // A failed collection import must never take the community service offline.
  try { publishOfficialDecks(this.db); } catch (error) { console.error('Official deck publication rolled back', error); }
  arenaReportsSchema(this.db);
  arenaLobbySchema(this.db);
  arenaLearningSchema(this.db);
  arenaChatSchema(this.db);
  mailSchema(this.db);
  await this.#scheduleMail({ifMissing:true});});}
 getPublicTopic(id, news){return publicTopic(this.db,id,news);}
 setArenaTable(id, table){setArenaTable(this.db,id,table);}
 listArenaTables(){return listArenaTables(this.db);}
 setArenaInvite(id, code = null){return setArenaInvite(this.db,id,code);}
 resolveArenaInvite(code){return resolveArenaInvite(this.db,code);}
 clearArenaInvite(id){clearArenaInvite(this.db,id);}
 startArenaPractice(format){return startPractice(this.db,format);}
 finishArenaPractice(ticket,counts){return finishPractice(this.db,ticket,counts);}
 recordArenaMatch(counts,format){return recordMultiplayer(this.db,counts,format);}
 async alarm(){
  await deliverNotificationMail(this.communityEnv);
  await scheduleNotificationMail(this.communityEnv,this.ctx.storage);
 }
 async #scheduleMail(options){
  // A committed post must still succeed if its alarm cannot be scheduled.
  // Retry on the next request, even if it is a read.
  this.retryMailSchedule=false;
  try { await scheduleNotificationMail(this.communityEnv,this.ctx.storage,options); }
  catch { this.retryMailSchedule=true; console.warn('Could not schedule notification email.'); }
 }
 async fetch(request){
  const u=new URL(request.url);
  const response=await this.#route(request,u);
  const wrote=response.ok && request.method==='POST' &&
   ['/api/forum','/api/decks','/api/arena-reports','/api/admin/arena-reports','/api/arena-lobby'].includes(u.pathname);
  if(wrote||this.retryMailSchedule)await this.#scheduleMail();
  return response;
 }
 async #route(request,u){
  if(u.pathname==='/api/arena-lobby'){
   const response=await arenaChatRequest(request,this.communityEnv,this.arenaVisitors);
   // Keep recent check-ins in memory across the object's idle hibernation
   // interval. Leave no timer or visitor history once everyone is gone.
   if(response.ok){
    clearTimeout(this.visitorExpiry);
    this.visitorExpiry=setTimeout(()=>this.arenaVisitors.clear(),presenceWindow);
   }
   return response;
  }
  if(u.pathname==='/api/mail'||u.pathname.startsWith('/api/mail/')||u.pathname==='/api/admin/mailboxes')return mailRequest(request,this.communityEnv);
  if(u.pathname.startsWith('/api/admin/uploads')||u.pathname.startsWith('/api/files/'))return uploadRequest(request,this.communityEnv);
  if(u.pathname.startsWith('/api/covers/')||['/api/auth/cover','/api/auth/cover-remove'].includes(u.pathname))return coverRequest(request,this.communityEnv);
  if(u.pathname.startsWith('/api/avatars/')||['/api/auth/avatar','/api/auth/avatar-remove'].includes(u.pathname))return avatarRequest(request,this.communityEnv);
  if(u.pathname.startsWith('/api/auth/'))return authRequest(request,this.communityEnv);
  if(u.pathname==='/api/arena-reports'||u.pathname==='/api/admin/arena-reports')return arenaReportsRequest(request,this.communityEnv);
  if(u.pathname==='/api/decks')return decksRequest(request,this.communityEnv);
  const context={request,env:this.communityEnv};
  if(u.pathname==='/api/forum/message-images'||u.pathname.startsWith('/api/forum/message-images/'))return messageImageRequest(request,this.communityEnv);
  if(u.pathname==='/api/forum/images'||u.pathname.startsWith('/api/forum/images/'))return forumImageRequest(request,this.communityEnv);
  if(u.pathname==='/api/forum'&&request.method==='GET')return onRequestGet({...context,visitors:this.arenaVisitors});
  if(u.pathname==='/api/forum'&&request.method==='POST')return onRequestPost(context);
  return Response.json({error:'Not found.'},{status:404,headers:{...API_SECURITY_HEADERS,'Cache-Control':'no-store'}});
 }
}

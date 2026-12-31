import { IssueError, textField } from './issues.js';
import { memberGroup } from './forum-permissions.js';
import { hash } from './session.js';
export const messageSchema = [
 `CREATE TABLE IF NOT EXISTS forum_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, sender_id TEXT NOT NULL REFERENCES forum_members(id), recipient_id TEXT NOT NULL REFERENCES forum_members(id), body TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT)`,
 'CREATE INDEX IF NOT EXISTS forum_messages_recipient ON forum_messages(recipient_id,read_at,id)',
 'CREATE INDEX IF NOT EXISTS forum_messages_pair ON forum_messages(sender_id,recipient_id,id)',
 `CREATE TABLE IF NOT EXISTS forum_message_images (
   id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES forum_members(id),
   message_id INTEGER REFERENCES forum_messages(id) ON DELETE CASCADE,
   size INTEGER NOT NULL,created_at TEXT NOT NULL,ready INTEGER NOT NULL DEFAULT 0)`,
 'CREATE INDEX IF NOT EXISTS forum_message_images_owner ON forum_message_images(owner_id,created_at)',
 'CREATE INDEX IF NOT EXISTS forum_message_images_message ON forum_message_images(message_id,created_at)',
 `CREATE TABLE IF NOT EXISTS forum_message_options (
   member_id TEXT NOT NULL REFERENCES forum_members(id), peer_id TEXT NOT NULL REFERENCES forum_members(id),
   folder TEXT NOT NULL DEFAULT 'inbox' CHECK(folder IN ('inbox','new','drafts')),
   muted INTEGER NOT NULL DEFAULT 0 CHECK(muted IN (0,1)), deleted_through INTEGER NOT NULL DEFAULT 0,
   PRIMARY KEY(member_id,peer_id))`,
];
const folders=['inbox','new','drafts'];
const displayName="COALESCE(NULLIF(p.display_name,''),m.author)";
const profileFields=`m.id AS member_id,${displayName} AS author,
 COALESCE(CASE WHEN a.url!='' THEN a.url WHEN a.id IS NOT NULL THEN '/api/avatars/'||a.id END,m.avatar_url) AS avatar_url,m.avatar_color`;
const profileJoins=`LEFT JOIN account_preferences p ON p.user_id=m.user_id LEFT JOIN account_avatars a ON a.user_id=m.user_id`;
const sorts={
 recent:'l.id DESC',oldest:'l.id ASC',replies:'l.reply_count DESC,l.id DESC',
 member:`${displayName} COLLATE NOCASE,l.id DESC`
};
const filters={all:'1',read:'l.unread=0',unread:'l.unread>0',muted:'l.muted=1'};
// The two directions share a message history, but only the requesting member's cutoff applies.
const cutoff='COALESCE((SELECT deleted_through FROM forum_message_options WHERE member_id=? AND peer_id=?),0)';
const visiblePair=`((sender_id=? AND recipient_id=?) OR (recipient_id=? AND sender_id=?)) AND id>${cutoff}`;
const pairParams=(owner,peer)=>[owner,peer,owner,peer,owner,peer];

// The list, its unfiltered totals and folder actions share the same visibility rules.
const folderMessages=`WITH mine AS (
   SELECT recipient_id AS peer_id,id,subject,0 AS unread FROM forum_messages WHERE sender_id=?
   UNION ALL SELECT sender_id,id,subject,read_at IS NULL FROM forum_messages WHERE recipient_id=?
 ), visible AS (
   SELECT x.*,COALESCE(o.folder,'inbox') AS folder,COALESCE(o.muted,0) AS muted
   FROM mine x LEFT JOIN forum_message_options o ON o.member_id=? AND o.peer_id=x.peer_id
   WHERE x.id>COALESCE(o.deleted_through,0) AND (?='all' OR COALESCE(o.folder,'inbox')=?)
 )`;
const folderParams=(owner,folder)=>[owner,owner,owner,folder,folder];

function folderSummary(db,owner,folder){
 const {ids,count,through,unread}=db.prepare(`${folderMessages}
   SELECT COUNT(*) AS count,COALESCE(MAX(id),0) AS through,COALESCE(SUM(unread),0) AS unread,
     group_concat(id) AS ids
   FROM (SELECT MAX(id) AS id,SUM(unread) AS unread FROM visible GROUP BY peer_id ORDER BY id)`)
   .bind(...folderParams(owner,folder)).first();
 // Latest IDs uniquely identify conversations. A swap between folders can leave
 // both count and through unchanged, so check the entire set at confirmation.
 return {count,through,unread,snapshot:hash(JSON.stringify([owner,folder,ids]))};
}

export function messageMembers(db,me,query) {
 if(!me || me.banned)throw new IssueError('Messaging is disabled for this account.',403);
 const term=(query||'').trim().slice(0,80);
 if(!term)return {members:[]};
 // A registration creates a forum member before their first post. Restrict
 // results to actual accounts, and search only their current public names.
 const members=db.prepare(`SELECT * FROM (
   SELECT ${profileFields},${memberGroup}
   FROM forum_members m JOIN auth_accounts account ON account.id=m.user_id ${profileJoins}
   WHERE m.banned=0 AND m.id!=?
 ) WHERE instr(lower(author),lower(?))>0
 ORDER BY author=? COLLATE NOCASE DESC,instr(lower(author),lower(?))=1 DESC,author COLLATE NOCASE,member_id LIMIT 10`)
   .bind(me.id,term,term,term).all().results;
 return {members};
}

export async function unreadMessages(db, me) {
 if(!me || me.banned)return 0;
 return (await db.prepare(`SELECT COUNT(*) AS n FROM forum_messages x
   LEFT JOIN forum_message_options o ON o.member_id=x.recipient_id AND o.peer_id=x.sender_id
   WHERE x.recipient_id=? AND x.read_at IS NULL AND x.id>COALESCE(o.deleted_through,0) AND COALESCE(o.muted,0)=0`).bind(me.id).first()).n;
}
export async function messageView(db, me, q) {
 if(!me || me.banned)throw new IssueError('Sign in with an active account to view messages.',403);
 const peer=q.get('member');
 if(peer){
  if(peer===me.id)throw new IssueError('Member not found.',404);
  const before=q.has('before')?Number(q.get('before')):Number.MAX_SAFE_INTEGER;
  if(!Number.isSafeInteger(before)||before<1)throw new IssueError('Invalid message cursor.');
  const pair=pairParams(me.id,peer);
  const [self,conversation,history]=await db.batch([
   db.prepare(`SELECT ${profileFields} FROM forum_members m ${profileJoins} WHERE m.id=?`).bind(me.id),
   // Match the inbox heading across every page. Apply this member's deletion
   // cutoff to both the latest subject and the legacy first-message preview.
   db.prepare(`WITH visible AS (
     SELECT MIN(id) AS first_id,MAX(id) AS latest_id,MAX(CASE WHEN subject!='' THEN id END) AS subject_id
     FROM forum_messages WHERE ${visiblePair}
   )
   SELECT ${profileFields},m.banned,COALESCE(o.folder,'inbox') AS folder,COALESCE(o.muted,0) AS muted,
     v.latest_id AS latestId,heading.subject,substr(first.body,1,160) AS first_body
     FROM forum_members m ${profileJoins} CROSS JOIN visible v
     LEFT JOIN forum_messages first ON first.id=v.first_id
     LEFT JOIN forum_messages heading ON heading.id=v.subject_id
     LEFT JOIN forum_message_options o ON o.member_id=? AND o.peer_id=m.id WHERE m.id=?`).bind(...pair,me.id,peer),
   db.prepare(`SELECT id,sender_id,subject,body,created_at,read_at,
     (SELECT json_group_array(id) FROM forum_message_images
       WHERE message_id=forum_messages.id AND ready=1 AND owner_id=forum_messages.sender_id) AS attachments
     FROM forum_messages
     WHERE ${visiblePair} AND id<? ORDER BY id DESC LIMIT 51`).bind(...pair,before)
  ]);
  if(!conversation.results.length)throw new IssueError('Member not found.',404);
  const {folder,muted,latestId,subject,first_body,...member}=conversation.results[0],rows=history.results;
  const messages=rows.slice(0,50).reverse().map(row=>({...row,attachments:JSON.parse(row.attachments)}));
  return {member,me:self.results[0],folder,muted:!!muted,latestId,subject:subject||'',first_body:first_body||'',messages,hasMore:rows.length>50,myMemberId:me.id};
 }
 const folder=q.get('folder')??'inbox';
 if(folder!=='all'&&!folders.includes(folder))throw new IssueError('Invalid message folder.');
 const sort=q.get('sort')??'recent',filter=q.get('filter')??'all',scope=q.get('scope')??'all';
 if(!Object.hasOwn(sorts,sort))throw new IssueError('Invalid message sort.');
 if(!Object.hasOwn(filters,filter))throw new IssueError('Invalid message filter.');
 if(!['all','members','messages'].includes(scope))throw new IssueError('Invalid message search scope.');
 const query=(q.get('q')||'').trim().slice(0,120);
 const inBodies=query&&scope!=='members',inNames=query&&scope!=='messages';
 const matches=[];
 if(inBodies)matches.push('l.match_id IS NOT NULL');
 if(inNames)matches.push(`instr(lower(${displayName}),lower(?))>0`);
 const offset=Math.min(100000,Math.max(0,Math.floor(Number(q.get('page'))-1)||0))*50;
 // Search within visible history without shrinking reply or unread counts.
 // A matching older message changes the preview, never the latest ID used for actions.
 const page=db.prepare(`${folderMessages}, latest AS (
   SELECT x.peer_id,MIN(x.id) AS first_id,MAX(x.id) AS id,COUNT(*)-1 AS reply_count,
     MAX(CASE WHEN x.subject!='' THEN x.id END) AS subject_id,
     SUM(x.unread) AS unread,x.folder,x.muted,
     ${inBodies?'MAX(CASE WHEN instr(lower(msg.body),lower(?))>0 OR instr(lower(x.subject),lower(?))>0 THEN x.id END)':'NULL'} AS match_id
   FROM visible x
   ${inBodies?'JOIN forum_messages msg ON msg.id=x.id':''}
   GROUP BY x.peer_id
 )
 SELECT ${profileFields},l.folder,l.muted,l.unread,l.reply_count,substr(first.body,1,160) AS first_body,
   COALESCE(NULLIF(hit.subject,''),heading.subject,'') AS subject,
   COALESCE(hit.body,x.body) AS body,x.created_at,x.id FROM latest l
 JOIN forum_messages x ON x.id=l.id JOIN forum_messages first ON first.id=l.first_id
 LEFT JOIN forum_messages heading ON heading.id=l.subject_id
 LEFT JOIN forum_messages hit ON hit.id=l.match_id
 JOIN forum_members m ON m.id=l.peer_id ${profileJoins}
 WHERE ${filters[filter]}${matches.length?' AND ('+matches.join(' OR ')+')':''}
 ORDER BY ${sorts[sort]} LIMIT 51 OFFSET ?`)
   .bind(...folderParams(me.id,folder),...(inBodies?[query,query]:[]),...(inNames?[query]:[]),offset);
 const [rows,summary]=db.transaction(()=>[page.all().results,folderSummary(db,me.id,folder)]);
 return {myMemberId:me.id,folderSummary:summary,conversations:rows.slice(0,50).map(row=>({...row,muted:!!row.muted})),hasMore:rows.length>50};
}

export function messageFolder(db,me,{operation,folder,through,count,snapshot}){
 if(folder!=='all'&&!folders.includes(folder))throw new IssueError('Invalid message folder.');
 if(!['read','empty'].includes(operation))throw new IssueError('Invalid folder action.');
 if(!Number.isSafeInteger(through)||through<1||!Number.isSafeInteger(count)||count<1||
    typeof snapshot!=='string'||!/^[a-f0-9]{64}$/.test(snapshot))throw new IssueError('Invalid folder snapshot.');
 db.transaction(()=>{
  const current=folderSummary(db,me.id,folder);
  if(current.snapshot!==snapshot||current.count!==count||current.through!==through)
   throw new IssueError('This folder has changed. Reload your messages and try again.',409);
  const params=folderParams(me.id,folder);
  if(operation==='read'){
   db.prepare(`${folderMessages} UPDATE forum_messages SET read_at=?
     WHERE id IN (SELECT id FROM visible WHERE unread=1)`).bind(...params,new Date().toISOString()).run();
  }else{
   // As for a single deletion, advance only this member's cutoffs. Future
   // replies start fresh in Inbox and the other participants retain their copies.
   db.prepare(`${folderMessages} INSERT INTO forum_message_options(member_id,peer_id,deleted_through)
     SELECT ?,peer_id,MAX(id) FROM visible GROUP BY peer_id
     ON CONFLICT(member_id,peer_id) DO UPDATE SET deleted_through=excluded.deleted_through,folder='inbox',muted=0`)
     .bind(...params,me.id).run();
  }
 });
}

export async function markMessagesRead(db,me,peer,through) {
 await db.prepare(`UPDATE forum_messages SET read_at=? WHERE recipient_id=? AND sender_id=?
   AND id<=? AND id>${cutoff} AND read_at IS NULL`).bind(new Date().toISOString(),me.id,peer,through,me.id,peer).run();
}

export function messageBulk(db,me,{operation,conversations,folder}) {
 if(!['read','mute','unmute','move'].includes(operation))throw new IssueError('Invalid conversation action.');
 if(operation==='move'?!folders.includes(folder):folder!==undefined)throw new IssueError('Invalid message folder.');
 if(!Array.isArray(conversations)||!conversations.length||conversations.length>50)throw new IssueError('Select 1 to 50 conversations.');
 const peers=new Set();
 const selection=JSON.stringify(conversations.map(item=>{
  const member=textField(item?.member,'Member',1,128),through=item.through;
  if(member===me.id||member.includes('\0')||peers.has(member)||!Number.isSafeInteger(through)||through<1)
   throw new IssueError('Invalid conversation selection.');
  peers.add(member);
  return {member,through};
 }));
 // A single JSON binding keeps a full page of 50 selections below the SQL parameter limit.
 const selected=`WITH selected AS (
   SELECT ? AS owner,json_extract(value,'$.member') AS peer,json_extract(value,'$.through') AS through_id
   FROM json_each(?)
 ), visible AS (
   SELECT s.*,COALESCE(o.deleted_through,0) AS cutoff FROM selected s
   LEFT JOIN forum_message_options o ON o.member_id=s.owner AND o.peer_id=s.peer
   WHERE s.through_id>COALESCE(o.deleted_through,0)
 )`;
 // Validate all snapshots and apply the change in the same SQLite transaction.
 db.transaction(()=>{
  const count=db.prepare(`${selected} SELECT COUNT(*) AS n FROM visible v
    JOIN forum_messages x ON x.id=v.through_id
    WHERE (x.sender_id=v.owner AND x.recipient_id=v.peer) OR (x.recipient_id=v.owner AND x.sender_id=v.peer)`)
    .bind(me.id,selection).first('n');
  if(count!==conversations.length)throw new IssueError('One or more conversations are no longer available.',404);
  if(operation==='read'){
   db.prepare(`${selected} UPDATE forum_messages AS x SET read_at=? FROM visible v
     WHERE x.recipient_id=v.owner AND x.sender_id=v.peer AND x.read_at IS NULL
       AND x.id>v.cutoff AND x.id<=v.through_id`).bind(me.id,selection,new Date().toISOString()).run();
  }else{
   const column=operation==='move'?'folder':'muted',value=operation==='move'?folder:+(operation==='mute');
   db.prepare(`${selected} INSERT INTO forum_message_options(member_id,peer_id,${column})
     SELECT owner,peer,? FROM visible WHERE 1
     ON CONFLICT(member_id,peer_id) DO UPDATE SET ${column}=excluded.${column}`).bind(me.id,selection,value).run();
  }
 });
}

export async function messageOptions(db,me,data) {
 const peer=textField(data.member,'Member',1,128);
 if(peer===me.id)throw new IssueError('Choose another member.');
 const keys=['folder','muted','deleteThrough'].filter(key=>Object.hasOwn(data,key));
 if(keys.length!==1)throw new IssueError('Choose one conversation option.');
 const key=keys[0],remove=key==='deleteThrough';
 if(key==='folder'&&!folders.includes(data.folder))throw new IssueError('Invalid message folder.');
 if(key==='muted'&&typeof data.muted!=='boolean')throw new IssueError('Choose whether to mute this conversation.');
 if(remove&&(!Number.isSafeInteger(data.deleteThrough)||data.deleteThrough<1))throw new IssueError('Invalid message ID.');
 const column=remove?'deleted_through':key,value=key==='muted'?+data.muted:data[key];
 // Validate and change the owner's options in one statement. A stale deletion
 // must never reveal older history or hide a reply that arrived after the click.
 const result=await db.prepare(`INSERT INTO forum_message_options(member_id,peer_id,${column})
   SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM forum_messages WHERE ${visiblePair}${remove?' AND id=?':''})
   ON CONFLICT(member_id,peer_id) DO UPDATE SET ${column}=excluded.${column}${remove?",folder='inbox',muted=0":''}`)
   .bind(me.id,peer,value,...pairParams(me.id,peer),...(remove?[value]:[])).run();
 if(!result.meta.changes)throw new IssueError('Conversation not found.',404);
}
export async function sendMessage(db, me, data) {
 if(me.banned)throw new IssueError('Messaging is disabled for this account.',403);
 const peer=textField(data.member,'Member',1,128);
 if(peer===me.id)throw new IssueError('Choose another member.');
 // Existing reply forms omit subject. Explicit compose requests must provide
 // a nonempty, single-line subject, even when this pair already has a history.
 const subject=data.subject===undefined?'':textField(data.subject,'Subject',1,160);
 if(/[\x00-\x1f\x7f]/.test(subject))throw new IssueError('Use one line for the subject.');
 const images=data.attachments===undefined?[]:data.attachments;
 if(!Array.isArray(images)||images.length>4||new Set(images).size!==images.length||
    images.some(id=>typeof id!=='string'||!id||id.length>128))
   throw new IssueError('Choose up to four distinct images.');
 // Image-only messages are valid only if every draft binds successfully in
 // the transaction below. An unavailable or foreign upload rolls back the post.
 const body=textField(data.body,'Message',images.length?0:1,5000);
 return db.transaction(()=>{
   const recipient=db.prepare(`SELECT m.id FROM forum_members m JOIN auth_accounts a ON a.id=m.user_id
     WHERE m.id=? AND m.banned=0`).bind(peer).first();
   if(!recipient)throw new IssueError('This member cannot receive messages.',404);
   const time=Date.now(),created=new Date(time).toISOString(),since=new Date(time-86400000).toISOString();
   const result=db.prepare(`INSERT INTO forum_messages(sender_id,recipient_id,subject,body,created_at)
     SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM forum_messages WHERE sender_id=? AND created_at>?)<100`)
     .bind(me.id,peer,subject,body,created,me.id,since).run();
   if(!result.meta.changes)throw new IssueError('You can send up to 100 messages per day.',429);
   const id=result.meta.last_row_id;
   for(const image of images){
     const attached=db.prepare(`UPDATE forum_message_images SET message_id=?
       WHERE id=? AND owner_id=? AND ready=1 AND message_id IS NULL AND created_at>? AND created_at<=?`)
       .bind(id,image,me.id,since,created).run();
     if(!attached.meta.changes)throw new IssueError('An image is unavailable. Upload it again before sending.');
   }
   return {id};
 });
}

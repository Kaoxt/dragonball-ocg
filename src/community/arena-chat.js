import { ensureMember, forumInput, limitForumWrites, mayPost, selfMember } from './forum.js';
import { lobbyMentions, syncMentionVisibility } from './forum-mentions.js';
import { IssueError, textField } from './issues.js';
import { API_SECURITY_HEADERS } from './security.js';
import { assertSameOrigin, hash, isAdminUser, readSession, sessionToken } from './session.js';
import { IMAGE_PATH } from '../../public/forum/format.js';

const maxMessages = 50;
const historyWindow = 24 * 60 * 60 * 1000;
export const presenceWindow = 35_000;

export function visibleChatImage(db, imageId) {
  // Chat is capped on insert. An old attachment must stop being public after
  // the time limit even when nobody has posted to trigger physical cleanup.
  return db.prepare(`SELECT 1 FROM arena_chat c JOIN forum_members m ON m.id=c.member_id
    WHERE c.image_id=? AND m.banned=0 AND c.created_at>? LIMIT 1`)
    .bind(imageId,Date.now()-historyWindow).first();
}
const imagePath = new RegExp('^' + IMAGE_PATH + '$');

export function arenaChatSchema(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT, member_id TEXT NOT NULL REFERENCES forum_members(id),
    body TEXT NOT NULL, created_at INTEGER NOT NULL, mentions TEXT, edited_at INTEGER, image_id TEXT
  )`).run();
  const columns = db.prepare('PRAGMA table_info(arena_chat)').all().results;
  if (!columns.some(c => c.name === 'mentions')) db.prepare('ALTER TABLE arena_chat ADD COLUMN mentions TEXT').run();
  if (!columns.some(c => c.name === 'edited_at')) db.prepare('ALTER TABLE arena_chat ADD COLUMN edited_at INTEGER').run();
  if (!columns.some(c => c.name === 'image_id')) db.prepare('ALTER TABLE arena_chat ADD COLUMN image_id TEXT').run();
}

const publicProfile = `COALESCE(NULLIF(p.display_name,''),m.author) AS name,
  CASE WHEN a.url!='' THEN a.url WHEN a.id IS NOT NULL THEN '/api/avatars/'||a.id ELSE '' END AS avatarUrl`;
const profileJoins = `LEFT JOIN account_preferences p ON p.user_id=m.user_id
  LEFT JOIN account_avatars a ON a.user_id=m.user_id`;

// Only the active Community instance holds heartbeats. Moving each one to
// the end keeps expiry ordered. Guests have no public identity.
function recordVisit(visitors, request, user, headers, now) {
  for (const [key, seen] of visitors) {
    if (seen > now - presenceWindow) break;
    visitors.delete(key);
  }
  let guest = /(?:^|;\s*)arena_visitor=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.get('Cookie') || '')?.[1];
  if (guest) visitors.delete('guest:' + guest);
  if (!user && !guest) {
    guest = crypto.randomUUID();
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
    headers['Set-Cookie'] = `arena_visitor=${guest}; Path=/api/arena-lobby; HttpOnly; SameSite=Strict${secure}`;
  }
  const key = user ? hash(sessionToken(request)) : 'guest:' + guest;
  visitors.delete(key);
  visitors.set(key, now);
}

function roster(db, visitors, now, canPost) {
  // Look up only active lobby sessions. Grouping by account keeps multiple
  // devices together while logout, bans and profile edits take effect immediately.
  const sessions = [];
  for (const id of visitors.keys()) if (!id.startsWith('guest:')) sessions.push(id);
  const guests = visitors.size - sessions.length;
  const members = sessions.length ? db.prepare(`SELECT ${publicProfile}${canPost ? ',m.id AS memberId' : ''}
    FROM auth_sessions s
    JOIN auth_accounts u ON u.id=s.user_id AND u.password_version=s.password_version
    JOIN forum_members m ON m.user_id=s.user_id
    ${profileJoins}
    WHERE s.token_hash IN (SELECT value FROM json_each(?)) AND s.expires_at>? AND m.banned=0
    GROUP BY s.user_id ORDER BY name COLLATE NOCASE, s.user_id`)
    .bind(JSON.stringify(sessions), now).all().results : [];
  return {members, guests, online:members.length + guests};
}

// Check only this member's valid sessions against the same transient site
// heartbeats as the lobby. Neither the session keys nor visit times are public.
export function memberOnline(db, visitors, memberId, now = Date.now()) {
  if (!visitors?.size) return false;
  return db.prepare(`SELECT s.token_hash FROM forum_members m
    JOIN auth_accounts u ON u.id=m.user_id
    JOIN auth_sessions s ON s.user_id=u.id AND s.password_version=u.password_version
    WHERE m.id=? AND m.banned=0 AND s.expires_at>?`).bind(memberId,now).all().results
    .some(row => visitors.get(row.token_hash) > now - presenceWindow);
}

function recentMessages(db, now, editorId) {
  // Resolve current public profile fields and moderation at read time. Never
  // return account IDs, cookies, table credentials or private match messages.
  const rows = db.prepare(`SELECT c.id, c.created_at AS at, c.body AS text, c.mentions, c.edited_at AS editedAt,
    c.member_id=? AS owned, c.image_id AS imageId, ${publicProfile}
    FROM arena_chat c JOIN forum_members m ON m.id=c.member_id
    ${profileJoins}
    WHERE m.banned=0 AND c.created_at>? ORDER BY c.id DESC LIMIT ?`)
    .bind(editorId, now - historyWindow, maxMessages).all().results.reverse();
  return rows.map(({mentions,editedAt,owned,imageId,...message}) => ({
    ...message, ...(mentions && {mentions:JSON.parse(mentions)}),
    ...(imageId && {imageUrl:'/api/forum/images/' + imageId}),
    ...(editedAt && {editedAt}), ...(owned && {canEdit:true})
  }));
}

function cleanMessage(text) {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
}

function writeMessage(db, member, body, text, now) {
  db.transaction(() => {
    let id = body.id, imageId = null;
    if (body.action === 'edit' || body.action === 'delete') {
      const current = db.prepare(`SELECT * FROM
        (SELECT id,member_id,image_id FROM arena_chat WHERE created_at>? ORDER BY id DESC LIMIT ?) WHERE id=?`)
        .bind(now-historyWindow,maxMessages,id).first();
      if (!current) throw new IssueError('This message is no longer available.',404);
      if (current.member_id !== member.id) throw new IssueError('You can only change your own messages.',403);
      if (body.action === 'delete') {
        db.prepare("DELETE FROM forum_notifications WHERE kind='arena' AND post_id=?").bind(id).run();
        db.prepare('DELETE FROM arena_chat WHERE id=?').bind(id).run();
        return;
      }
      imageId = current.image_id;
    }
    if (body.imageUrl === null) imageId = null;
    else if (body.imageUrl !== undefined) {
      if (typeof body.imageUrl !== 'string' || !imagePath.test(body.imageUrl)) throw new IssueError('Invalid image URL.');
      imageId = body.imageUrl.split('/').pop();
    }
    if (imageId && !db.prepare('SELECT id FROM forum_images WHERE id=? AND user_id=?').bind(imageId,member.user_id).first())
      throw new IssueError('Choose an image you uploaded.',403);
    if (!text && !imageId) throw new IssueError('Enter a message or attach an image.');
    // Verify selections against the original text, then shift the spans to
    // match the whitespace in the stored message (including emoji offsets).
    const mentions = lobbyMentions(db,body.text,body.mentions).map(({start,end,memberId}) => ({
      start:cleanMessage(body.text.slice(0,start+1)).length-1,
      end:cleanMessage(body.text.slice(0,end)).length, memberId
    }));
    const spans = mentions.length ? JSON.stringify(mentions) : null;
    const recipients = [...new Set(mentions.map(tag => tag.memberId))];
    if (body.action === 'edit') {
      db.prepare('UPDATE arena_chat SET body=?,mentions=?,image_id=?,edited_at=? WHERE id=?').bind(text,spans,imageId,now,id).run();
      syncMentionVisibility(db,'arena',id,recipients,[]).run();
    } else {
      id = db.prepare('INSERT INTO arena_chat(member_id,body,created_at,mentions,image_id) VALUES(?,?,?,?,?)')
        .bind(member.id,text,now,spans,imageId).run().meta.last_row_id;
      db.prepare(`DELETE FROM arena_chat WHERE created_at<=? OR id IN
        (SELECT id FROM arena_chat ORDER BY id DESC LIMIT -1 OFFSET ?)`).bind(now-historyWindow,maxMessages).run();
    }
    // Edits retain each original alert's read state. Never copy chat text.
    if (recipients.length) db.prepare(`INSERT INTO forum_notifications(recipient_id,actor_id,kind,post_id,created_at,reason)
      SELECT id,?,'arena',?,?,'mention' FROM forum_members
      WHERE banned=0 AND id!=? AND id IN (SELECT value FROM json_each(?))
      ON CONFLICT(recipient_id,kind,post_id) WHERE kind!='reaction' DO NOTHING`)
      .bind(member.id,id,new Date(now).toISOString(),member.id,JSON.stringify(recipients)).run();
  });
}

export async function arenaChatRequest(request, env, visitors) {
  const headers = {...API_SECURITY_HEADERS, 'Cache-Control':'no-store'};
  const reply = (data, status = 200) => Response.json(data,{status,headers});
  try {
    const post = request.method === 'POST';
    if (!post && request.method !== 'GET') throw new IssueError('Method not allowed.',405);
    if ((post || request.headers.has('Origin')) && !assertSameOrigin(request))
      throw new IssueError('Invalid request origin.',403);
    const db = env.DB;
    const user = await readSession(request,env);
    if (!post && new URL(request.url).searchParams.get('presence') === '1') {
      recordVisit(visitors,request,user,headers,Date.now());
      return new Response(null,{status:204,headers});
    }
    const admin = isAdminUser(user);
    if (post && !user) throw new IssueError('Sign in to send a lobby message.',401);
    if (post) {
      const body = await forumInput(request);
      if (body.action !== undefined && !['edit','delete'].includes(body.action)) throw new IssueError('Invalid message action.');
      if (body.action && (!Number.isSafeInteger(body.id) || body.id < 1)) throw new IssueError('Choose a message.');
      if (body.text === undefined) body.text = '';
      const text = body.action === 'delete' ? null : cleanMessage(textField(body.text, 'Message', 0, 240));
      if (!body.action && !text && !body.imageUrl) throw new IssueError('Enter a message or attach an image.');
      const member = await ensureMember(db,user,env);
      await mayPost(db,member,admin);
      await limitForumWrites(db,user.id,'arena-chat',10,60);
      writeMessage(db,member,body,text,Date.now());
    }
    const member = await selfMember(db,user);
    const canPost = !!user && (admin || (!member?.banned && !!db.prepare('SELECT posting_open FROM forum_settings WHERE id=1').first('posting_open')));
    const now = Date.now();
    recordVisit(visitors,request,user,headers,now);
    const presence = roster(db,visitors,now,canPost);
    return reply({messages:recentMessages(db,now,canPost ? member?.id ?? null : null), ...presence, canPost, signedIn:!!user});
  } catch (error) {
    if (error instanceof IssueError) return reply({error:error.message},error.status);
    return reply({error:'Lobby chat is temporarily unavailable. Please try again.'},503);
  }
}

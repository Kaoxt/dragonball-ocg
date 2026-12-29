import { ensureMember, forumInput, limitForumWrites, mayPost, selfMember } from './forum.js';
import { IssueError, textField } from './issues.js';
import { API_SECURITY_HEADERS } from './security.js';
import { assertSameOrigin, isAdminUser, readSession } from './session.js';

const maxMessages = 50;
const historyWindow = 24 * 60 * 60 * 1000;
const presenceWindow = 35_000;

export function arenaChatSchema(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT, member_id TEXT NOT NULL REFERENCES forum_members(id),
    body TEXT NOT NULL, created_at INTEGER NOT NULL
  )`).run();
}

// Only the active Community instance needs this count. No visitor or polling
// history goes to disk. Moving each heartbeat to the end keeps expiry ordered.
function recordPresence(visitors, request, user, headers, now) {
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
  const key = user ? 'member:' + user.id : 'guest:' + guest;
  visitors.delete(key);
  visitors.set(key, now);
  return visitors.size;
}

function recentMessages(db, now) {
  // Resolve current public profile fields and moderation at read time. Never
  // return account IDs, cookies, table credentials or private match messages.
  return db.prepare(`SELECT c.id, c.created_at AS at, c.body AS text,
    COALESCE(NULLIF(p.display_name,''),m.author) AS name,
    CASE WHEN a.url!='' THEN a.url WHEN a.id IS NOT NULL THEN '/api/avatars/'||a.id ELSE '' END AS avatarUrl
    FROM arena_chat c JOIN forum_members m ON m.id=c.member_id
    LEFT JOIN account_preferences p ON p.user_id=m.user_id
    LEFT JOIN account_avatars a ON a.user_id=m.user_id
    WHERE m.banned=0 AND c.created_at>? ORDER BY c.id DESC LIMIT ?`)
    .bind(now - historyWindow, maxMessages).all().results.reverse();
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
    const admin = isAdminUser(user);
    if (post && !user) throw new IssueError('Sign in to send a lobby message.',401);
    if (post) {
      const body = await forumInput(request);
      const text = textField(body.text, 'Message', 1, 240)
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')
        .replace(/\s+/g,' ').trim();
      if (!text) throw new IssueError('Enter a message.');
      const member = await ensureMember(db,user,env);
      await mayPost(db,member,admin);
      await limitForumWrites(db,user.id,'arena-chat',10,60);
      const now = Date.now();
      db.batch([
        db.prepare('INSERT INTO arena_chat(member_id,body,created_at) VALUES(?,?,?)').bind(member.id,text,now),
        db.prepare(`DELETE FROM arena_chat WHERE created_at<=? OR id IN
          (SELECT id FROM arena_chat ORDER BY id DESC LIMIT -1 OFFSET ?)`).bind(now-historyWindow,maxMessages)
      ]);
    }
    const member = await selfMember(db,user);
    const canPost = !!user && (admin || (!member?.banned && !!db.prepare('SELECT posting_open FROM forum_settings WHERE id=1').first('posting_open')));
    const now = Date.now();
    const online = recordPresence(visitors,request,user,headers,now);
    return reply({messages:recentMessages(db,now), online, canPost, signedIn:!!user});
  } catch (error) {
    if (error instanceof IssueError) return reply({error:error.message},error.status);
    return reply({error:'Lobby chat is temporarily unavailable. Please try again.'},503);
  }
}

import {ranks} from '../../public/forum/ranks.js';
import {deliverDigests} from './forum-follows.js';
import { IssueError } from './issues.js';
import { MENTION, escapedAt } from '../../public/forum/format.js';

export const notificationSchema = [
  `CREATE TABLE IF NOT EXISTS forum_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT, recipient_id TEXT NOT NULL REFERENCES forum_members(id),
    actor_id TEXT NOT NULL REFERENCES forum_members(id), kind TEXT NOT NULL, post_id INTEGER NOT NULL,
    topic_id INTEGER REFERENCES forum_topics(id), reply_id INTEGER REFERENCES forum_replies(id),
    created_at TEXT NOT NULL, read_at TEXT, active INTEGER NOT NULL DEFAULT 1,
    followed_category_id INTEGER REFERENCES forum_categories(id), reason TEXT, in_list INTEGER NOT NULL DEFAULT 1,
    CHECK((kind IN ('topic','reply','reaction') AND topic_id IS NOT NULL) OR
      (kind IN ('arena','arena-report','rank') AND topic_id IS NULL AND reply_id IS NULL AND followed_category_id IS NULL)))`,
  "CREATE UNIQUE INDEX IF NOT EXISTS notification_post ON forum_notifications(recipient_id,kind,post_id) WHERE kind!='reaction'",
  "CREATE UNIQUE INDEX IF NOT EXISTS notification_reaction ON forum_notifications(actor_id,topic_id,COALESCE(reply_id,0)) WHERE kind='reaction'",
  'CREATE INDEX IF NOT EXISTS forum_notifications_inbox ON forum_notifications(recipient_id,active,id DESC)',
  'CREATE INDEX IF NOT EXISTS forum_notifications_unread ON forum_notifications(recipient_id,read_at,active)',
  'CREATE INDEX IF NOT EXISTS forum_notifications_topic ON forum_notifications(topic_id)',
  'CREATE INDEX IF NOT EXISTS forum_notifications_post ON forum_notifications(kind,post_id)',
];

export async function migrateNotificationSources(db) {
  const schema = await db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='forum_notifications'").first('sql');
  if (schema.includes("'reaction'")) return;
  // SQLite cannot extend the source CHECK in place. Keep inbox IDs,
  // including the high-water mark if the newest forum post was deleted.
  const fields = 'id,recipient_id,actor_id,kind,post_id,topic_id,reply_id,created_at,read_at,active,followed_category_id,reason';
  await db.batch([
    db.prepare('ALTER TABLE forum_notifications RENAME TO forum_notifications_legacy'),
    db.prepare(notificationSchema[0]),
    db.prepare(`INSERT INTO forum_notifications(${fields}) SELECT ${fields} FROM forum_notifications_legacy`),
    db.prepare(`UPDATE sqlite_sequence SET seq=MAX(seq,COALESCE((SELECT seq FROM sqlite_sequence
      WHERE name='forum_notifications_legacy'),0)) WHERE name='forum_notifications'`),
    db.prepare('DROP TABLE forum_notifications_legacy'),
    ...notificationSchema.slice(1).map(sql => db.prepare(sql)),
  ]);
}

// Preserve offsets into the original post so only resolved handles are rewritten.
function scanPost(body, enforceLimit) {
  let fence;
  const prose = String(body).replace(/[^\r\n]+/g, line => {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
    } else if (marker) fence = marker[1];
    // A backtick inside a copied quote cannot close code in the author's prose.
    else return /^\s*>/.test(line) ? line.replace(/`/g, ' ') : line;
    return ' '.repeat(line.length);
  });

  // Treat links and selected display labels as opaque, even if they contain @ or backticks.
  const pattern = new RegExp([
    /^[^\S\r\n]*>[^\r\n]*/.source, '`+', MENTION,
    /!?\[[^\[\]\r\n]*\]\([^\s<>]+\)|(?:https?:\/\/|www\.|mailto:)[^\s<>]+/.source,
    /@([a-z0-9_]{1,40})(?![\p{L}\p{M}\p{N}_@/]|[.-][\p{L}\p{N}_])/.source
  ].join('|'), 'gimu');
  const ids = new Set(), handles = [], refs = [];
  let match;
  while ((match = pattern.exec(prose))) {
    const [text, label, id, handle] = match;
    if (escapedAt(prose, match.index)) continue;
    if (text[0] === '`') {
      // Like the renderer, match inline spans across lines by backtick run length.
      const ticks = /`+/g;
      ticks.lastIndex = pattern.lastIndex;
      let closing;
      while ((closing = ticks.exec(prose)) && closing[0].length !== text.length) {}
      if (closing) pattern.lastIndex = ticks.lastIndex;
    } else if (id && label.length <= 160) {
      ids.add(id.toLowerCase());
      if (enforceLimit && ids.size > 10) throw new IssueError('Mention up to 10 different members in one post.');
    } else if (handle && /^[A-Za-z0-9_]+$/.test(handle) && (!match.index || /[\s([{,:;!?]/.test(prose[match.index-1]))) {
      handles.push({index:match.index, handle});
    } else if (text.startsWith('> ')) {
      const ref = /^> \[[^\]\r\n]+ wrote:\]\(\/forums\/#?topic\/([1-9]\d{0,14})(?:\?reply=([1-9]\d{0,14}))?\)$/.exec(text);
      if (ref) refs.push([Number(ref[1]), ref[2] ? Number(ref[2]) : null]);
    }
  }
  return {ids, handles, refs};
}

export function mentionedMembers(body, enforceLimit = true) {
  return [...scanPost(body, enforceLimit).ids];
}

// Give each recipient one reason, even when also following the forum.
// A quote takes precedence over a direct tag in the same post.
function directTargets(recipients, quoted) {
  return {
    sql: recipients.length ? 'VALUES ' + recipients.map(() => '(?,?)').join(',') : 'SELECT NULL,NULL WHERE 0',
    values: recipients.flatMap(id => [id, quoted.includes(id) ? 'quote' : 'mention']),
  };
}

export function mentionInsert(db, { kind, postId, actorId, recipients, quoted, createdAt }) {
  if (!recipients.length) return null;
  const targets = directTargets(recipients, quoted);
  const isReply = kind === 'reply', source = isReply ? 'r' : 't';
  return db.prepare(`WITH direct(member_id,reason) AS (${targets.sql})
    INSERT OR IGNORE INTO forum_notifications(recipient_id,actor_id,kind,post_id,topic_id,reply_id,created_at,reason)
    SELECT recipient.id,?,'${kind}',${source}.id,t.id,${isReply ? 'r.id' : 'NULL'},?,direct.reason
    FROM ${isReply ? 'forum_replies r JOIN forum_topics t ON t.id=r.topic_id' : 'forum_topics t'}
    CROSS JOIN direct JOIN forum_members recipient ON recipient.id=direct.member_id
    WHERE ${source}.id=? AND t.hidden=0 ${isReply ? 'AND r.hidden=0' : ''}
    AND recipient.banned=0 AND recipient.id!=?`)
    .bind(...targets.values, actorId, createdAt, postId, actorId);
}

export function syncMentionVisibility(db, kind, postId, recipients, quoted) {
  const targets = directTargets(recipients, quoted);
  return db.prepare(`WITH direct(member_id,reason) AS (${targets.sql})
    UPDATE forum_notifications SET
      active=(followed_category_id IS NOT NULL OR recipient_id IN (SELECT member_id FROM direct)
        OR EXISTS(SELECT 1 FROM forum_follow_events f WHERE f.member_id=recipient_id
          AND f.kind=forum_notifications.kind AND f.post_id=forum_notifications.post_id AND f.due_at=0)),
      reason=(SELECT reason FROM direct WHERE member_id=recipient_id)
    WHERE kind=? AND post_id=?`).bind(...targets.values, kind, postId);
}

export const visibleJoins = `FROM forum_notifications n
  LEFT JOIN forum_topics t ON t.id=n.topic_id AND t.hidden=0
  JOIN forum_members m ON m.id=n.actor_id AND m.banned=0
  LEFT JOIN forum_replies r ON n.kind IN ('reply','reaction') AND r.id=n.reply_id AND r.topic_id=t.id`;
export const visibleWhere = `n.recipient_id=? AND n.active=1 AND (n.kind IN ('arena','rank')
  OR (n.kind='reaction' AND t.id IS NOT NULL AND (n.reply_id IS NULL OR r.hidden=0))
  OR (n.kind='arena-report' AND (n.reason='report-update' OR EXISTS (
    SELECT 1 FROM forum_members recipient JOIN auth_accounts a ON a.id=recipient.user_id
    WHERE recipient.id=n.recipient_id AND a.role='admin')))
  OR (n.kind='topic' AND n.post_id=t.id) OR (n.kind='reply' AND r.id=n.post_id AND r.hidden=0))`;

export function notificationTarget(row) {
  if (row.kind==='rank') {
    return {topicTitle:ranks.find(rank=>rank.posts===row.post_id)?.name || 'New rank', url:'/forums/#member/'+row.recipient_id};
  }
  if (row.frequency === 'daily' || row.frequency === 'weekly') {
    return {digest:row.frequency,digestCount:row.entry_count,topicTitle:row.topic_title,
      url:row.followed_category_id ? '/forums/#list?category='+row.followed_category_id : '/forums/topic/'+row.topic_id+'?reply='+row.reply_id};
  }
  if (row.kind === 'arena-report') {
    const reports = row.reason === 'report-update' ? 'mine' : 'admin';
    return {topicTitle:`Arena report #${row.post_id}`, url:`/forums/#game-issues?reports=${reports}&report=${row.post_id}`};
  }
  if (row.kind === 'arena') return {topicTitle:'Arena Lobby Chat', url:`/arena/?lobbyMessage=${row.post_id}`};
  return {topicTitle:row.topic_title, url:`/forums/topic/${row.topic_id}${row.reply_id ? '?reply=' + row.reply_id : ''}`};
}

export async function unreadNotifications(db, member) {
  if (!member || member.banned) return 0;
  deliverDigests(db,member);
  return (await db.prepare(`SELECT COUNT(*) AS n ${visibleJoins} WHERE ${visibleWhere} AND n.in_list=1 AND n.read_at IS NULL`).bind(member.id).first()).n;
}

export async function notifications(db, member, cursor) {
  const unreadCount = await unreadNotifications(db, member);
  if (!member || member.banned) return { notifications: [], unreadCount, hasMore: false, nextCursor: null };
  const rows = (await db.prepare(`SELECT n.id,n.kind,n.recipient_id,n.post_id,n.topic_id,n.reply_id,n.created_at,n.read_at,n.reason,n.followed_category_id,event.frequency,event.entry_count,t.title AS topic_title,c.name AS followed_forum,
    m.id AS member_id,COALESCE(NULLIF(p.display_name,''),m.author) AS author,
    COALESCE(CASE WHEN a.url!='' THEN a.url WHEN a.id IS NOT NULL THEN '/api/avatars/'||a.id END,m.avatar_url) AS avatar_url,m.avatar_color
    ${visibleJoins} LEFT JOIN forum_categories c ON c.id=n.followed_category_id
    LEFT JOIN forum_follow_events event ON event.member_id=n.recipient_id AND event.kind=n.kind AND event.post_id=n.post_id AND event.due_at=0
    LEFT JOIN account_preferences p ON p.user_id=m.user_id LEFT JOIN account_avatars a ON a.user_id=m.user_id
    WHERE ${visibleWhere} AND n.in_list=1 ${cursor ? 'AND n.id<?' : ''} ORDER BY n.id DESC LIMIT 21`)
    .bind(member.id, ...(cursor ? [cursor] : [])).all()).results;
  const page = rows.slice(0, 20);
  return {
    notifications: page.map(row => ({
      id: row.id, reason: row.reason || (row.frequency && row.kind==='reply' ? 'topic-follow' : null),
      actor: { member_id: row.member_id, author: row.author, avatar_url: row.avatar_url, avatar_color: row.avatar_color },
      topicId: row.topic_id, replyId: row.reply_id, followedForum: row.followed_forum,
      createdAt: row.created_at, readAt: row.read_at,
      ...notificationTarget(row),
    })),
    unreadCount, hasMore: rows.length > 20, nextCursor: rows.length > 20 ? page.at(-1).id : null,
  };
}


// Resolve all handles in one lookup, using the same public name as the member
// picker. A private login or an ambiguous display name must never select someone.
function lookupHandles(db, handles) {
  const names = new Set(handles.map(tag => tag.handle.toLowerCase()));
  return db.prepare(`SELECT lower(COALESCE(NULLIF(p.display_name,''),m.author)) AS handle, MIN(m.id) AS id
    FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id
    WHERE handle IN (SELECT value FROM json_each(?))
    GROUP BY handle HAVING COUNT(*)=1 AND MAX(m.banned)=0`).bind(JSON.stringify([...names])).all();
}

// Chat stays plain text. A picker selection may identify a name containing
// spaces or punctuation. Mask it as one handle of the same UTF-16 length so
// the forum scanner still handles boundaries, code, links and escapes.
export function lobbyMentions(db, body, selected = []) {
  if (!Array.isArray(selected) || selected.some(tag => !Number.isInteger(tag?.start)))
    throw new IssueError('Invalid lobby mentions.');
  const picks = new Map();
  let masked = body;
  if (selected.length) {
    let previousEnd = 0;
    for (const {start,end,memberId} of [...selected].sort((a,b) => a.start - b.start)) {
      if (!Number.isInteger(end) || start < previousEnd ||
          end > body.length || end <= start + 1 || end > start + 41 || body[start] !== '@' ||
          typeof memberId !== 'string' || !memberId) throw new IssueError('Invalid lobby mention. Select the member again.');
      picks.set(start, {start,end,memberId});
      masked = masked.slice(0,start+1) + '_'.repeat(end-start-1) + masked.slice(end);
      previousEnd = end;
    }
    const ids = [...new Set(selected.map(tag => tag.memberId))];
    const {results} = db.prepare(`SELECT m.id,COALESCE(NULLIF(p.display_name,''),m.author) AS name
      FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id
      WHERE m.banned=0 AND m.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all();
    const names = new Map(results.map(row => [row.id,row.name]));
    for (const {start,end,memberId} of picks.values()) {
      const name = names.get(memberId), label = body.slice(start+1,end);
      if (name === label) continue;
      // Editing a typed @PLAYER returns its resolved span as a selection.
      // Keep the original spelling and the scanner's ASCII-only case rules.
      if (name && /^[A-Za-z0-9_]+$/.test(name) && /^[A-Za-z0-9_]+$/.test(label) &&
          name.toLowerCase() === label.toLowerCase()) continue;
      throw new IssueError('A tagged member changed their name or is unavailable. Select the member again.');
    }
  }
  const {handles} = scanPost(masked, false);
  const typed = handles.filter(tag => !picks.has(tag.index));
  if (handles.length - typed.length !== picks.size)
    throw new IssueError('A tagged name must appear separately in the message.');
  const members = new Map(typed.length ? lookupHandles(db,typed).results.map(row => [row.handle,row.id]) : []);
  const mentions = [];
  for (const {index,handle} of handles) {
    const picked = picks.get(index);
    if (picked) {
      if (picked.end !== index+handle.length+1) throw new IssueError('Invalid lobby mention. Select the member again.');
      mentions.push(picked);
    } else {
      const memberId = members.get(handle.toLowerCase());
      if (memberId) mentions.push({start:index,end:index+handle.length+1,memberId});
    }
  }
  if (new Set(mentions.map(tag => tag.memberId)).size > 10) throw new IssueError('Notify up to 10 members in one message.');
  return mentions;
}

async function resolveHandles(db, body, handles, ids) {
  const {results} = await lookupHandles(db, handles);
  const members = new Map(results.map(row => [row.handle,row.id]));
  let cursor = 0, expanded = '';
  for (const {index,handle} of handles) {
    const id = members.get(handle.toLowerCase());
    if (!id) continue;
    ids.add(id);
    expanded += body.slice(cursor,index) + '@[' + handle + '](member:' + id + ')';
    cursor = index + handle.length + 1;
  }
  expanded += body.slice(cursor);
  if (expanded.length > 10000) throw new IssueError('Your post exceeds 10,000 characters with member tags. Shorten it or remove some tags.');
  return expanded;
}

export async function preparePost(db, body, enforceLimit = true) {
  const {ids, handles, refs} = scanPost(body,enforceLimit);
  if (enforceLimit && refs.length > 10) throw new IssueError('Quote up to 10 posts in one message.');
  if (ids.size) {
    const {results} = await db.prepare('SELECT id FROM forum_members WHERE banned=0 AND id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify([...ids])).all();
    ids.clear();
    for (const {id} of results) ids.add(id);
  }
  // Prior stored posts already contain resolved tags. Never reinterpret old
  // plain text against today's display names when computing an edit's changes.
  if (enforceLimit && handles.length) body = await resolveHandles(db,body,handles,ids);
  const quoted = new Set();
  if (refs.length) {
    const links = refs.slice(0,10);
    const {results} = await db.prepare(`WITH links(topic_id,reply_id) AS (VALUES ${links.map(() => '(?,?)').join(',')})
      SELECT DISTINCT m.id FROM links l
      JOIN forum_topics t ON t.id=l.topic_id AND t.hidden=0
      LEFT JOIN forum_replies r ON r.id=l.reply_id AND r.topic_id=t.id AND r.hidden=0
      JOIN forum_members m ON m.id=COALESCE(r.member_id,t.member_id) AND m.banned=0
      WHERE l.reply_id IS NULL OR r.id IS NOT NULL`).bind(...links.flat()).all();
    for (const {id} of results) { ids.add(id); quoted.add(id); }
  }
  if (enforceLimit && ids.size > 10) throw new IssueError('Notify up to 10 members in one post.');
  const recipients = [...ids];
  return {body, recipients, quoted:[...quoted]};
}

import {IssueError} from './issues.js';

const frequencies = ['immediate','daily','weekly','none'];
const defaults = {frequency:'immediate', publicly:false};
const preferenceColumns = `frequency TEXT NOT NULL CHECK(frequency IN ('immediate','daily','weekly','none')),
  publicly INTEGER NOT NULL CHECK(publicly IN (0,1))`;

export async function followSchema(db, addColumns) {
  // A legacy category follow generated alerts. A legacy topic follow was
  // only a bookmark. Never publish an existing member's follows by default.
  for (const [table,frequency] of [['forum_follows','none'],['forum_category_follows','immediate']]) {
    // Existing follows have no reliable date. Leave it unknown.
    await addColumns(db,table,{frequency:`TEXT NOT NULL DEFAULT '${frequency}'`,publicly:'INTEGER NOT NULL DEFAULT 0',followed_at:'TEXT'});
  }
  await db.batch([
    db.prepare('CREATE INDEX IF NOT EXISTS public_topic_followers ON forum_follows(topic_id,followed_at DESC,member_id) WHERE publicly=1'),
    db.prepare('CREATE INDEX IF NOT EXISTS public_category_followers ON forum_category_follows(category_id,followed_at DESC,member_id) WHERE publicly=1'),
    db.prepare(`CREATE TABLE IF NOT EXISTS forum_follow_preferences (
      member_id TEXT PRIMARY KEY REFERENCES forum_members(id) ON DELETE CASCADE, ${preferenceColumns})`),
    // Until due_at the event is private to this subscription. Once delivered
    // keep one receipt per alert for digest counts and later mention edits.
    db.prepare(`CREATE TABLE IF NOT EXISTS forum_follow_events (
      member_id TEXT NOT NULL REFERENCES forum_members(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, post_id INTEGER NOT NULL, frequency TEXT NOT NULL, due_at INTEGER NOT NULL,
      topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
      category_id INTEGER REFERENCES forum_categories(id) ON DELETE CASCADE,
      reply_id INTEGER REFERENCES forum_replies(id) ON DELETE CASCADE,
      entry_count INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(member_id,kind,post_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS follow_due ON forum_follow_events(member_id,due_at) WHERE due_at>0'),
    db.prepare('CREATE INDEX IF NOT EXISTS follow_topic ON forum_follow_events(topic_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS follow_reply ON forum_follow_events(reply_id)')
  ]);
}

function options({frequency, publicly}) {
  if (!frequencies.includes(frequency) || typeof publicly !== 'boolean')
    throw new IssueError('Choose a notification frequency and follow visibility.');
  return {frequency, publicly};
}

export function followPreferences(db, member, changes) {
  if (!member) return defaults;
  if (changes) {
    const {frequency,publicly} = options(changes);
    db.prepare(`INSERT INTO forum_follow_preferences(member_id,frequency,publicly) VALUES(?,?,?)
      ON CONFLICT(member_id) DO UPDATE SET frequency=excluded.frequency,publicly=excluded.publicly`)
      .bind(member.id,frequency,+publicly).run();
    return {frequency,publicly};
  }
  const row = db.prepare('SELECT frequency,publicly FROM forum_follow_preferences WHERE member_id=?').bind(member.id).first();
  return row ? {...row,publicly:!!row.publicly} : defaults;
}

const topicScope = {table:'forum_follows', key:'topic_id', kind:'reply'};
const categoryScope = {table:'forum_category_follows', key:'category_id', kind:'topic'};
const visibleFollower = 'f.publicly=1 AND m.banned=0';

function followTarget(db, id, category) {
  const target = db.prepare(category ? 'SELECT id FROM forum_categories WHERE id=?' :
    'SELECT id FROM forum_topics WHERE id=? AND hidden=0').bind(id).first();
  if (!target) throw new IssueError(category ? 'Forum not found.' : 'Discussion not found.',404);
}

// Fetch on dialog open, independently of cached topics and read tracking.
// Filter before counting and paging, including for staff and the follower.
export function followerPage(db, scope, id, current, memberSelect, paginate) {
  if (scope !== 'topic' && scope !== 'category') throw new IssueError('Choose a topic or forum.');
  const category = scope === 'category';
  followTarget(db,id,category);
  const {table,key} = category ? categoryScope : topicScope;
  const from = `FROM ${table} f JOIN forum_members m ON m.id=f.member_id`;
  const where = `WHERE f.${key}=? AND ${visibleFollower}`;
  const total = db.prepare(`SELECT COUNT(*) AS n ${from} ${where}`).bind(id).first('n');
  const pagination = paginate(total,current,20);
  const rows = db.prepare(`SELECT ${memberSelect},f.followed_at ${from}
    LEFT JOIN account_preferences p ON p.user_id=m.user_id LEFT JOIN account_avatars a ON a.user_id=m.user_id
    ${where} ORDER BY f.followed_at DESC,f.member_id LIMIT ? OFFSET ?`)
    .bind(id,pagination.pageSize,(pagination.page-1)*pagination.pageSize).all().results;
  return {...pagination,publicFollowers:rows.map(({member_id:memberId,author,avatar_url,avatar_color,followed_at}) =>
    ({memberId,author,avatar_url,avatar_color,followed_at}))};
}

export function followState(db, member, id, category) {
  const {table,key} = category ? categoryScope : topicScope;
  const state = db.prepare(`SELECT COUNT(*) AS follower_count,
    MAX(CASE WHEN member_id=? THEN frequency END) AS frequency,
    MAX(CASE WHEN member_id=? THEN publicly END) AS publicly FROM ${table} WHERE ${key}=?`)
    .bind(member?.id ?? '',member?.id ?? '',id).first();
  const publicFollowers = state.follower_count ? db.prepare(`SELECT m.id AS memberId,COALESCE(NULLIF(p.display_name,''),m.author) AS author
    FROM ${table} f JOIN forum_members m ON m.id=f.member_id LEFT JOIN account_preferences p ON p.user_id=m.user_id
    WHERE f.${key}=? AND ${visibleFollower} ORDER BY author COLLATE NOCASE,m.id LIMIT 50`).bind(id).all().results : [];
  const settings = state.frequency ? {frequency:state.frequency,publicly:!!state.publicly} : followPreferences(db,member);
  return {following:!!state.frequency,follower_count:state.follower_count,...settings,publicFollowers};
}

export function updateFollow(db, member, id, category, data) {
  if (typeof data.following !== 'boolean') throw new IssueError('Invalid follow setting.');
  const {table,key,kind} = category ? categoryScope : topicScope;
  return db.transaction(() => {
    followTarget(db,id,category);
    const current = followState(db,member,id,category);
    const settings = options({...current,...data});
    if (!data.following || current.frequency !== settings.frequency) {
      db.prepare(`DELETE FROM forum_follow_events WHERE member_id=? AND kind=? AND ${key}=? AND due_at>0`)
        .bind(member.id,kind,id).run();
    }
    if (data.following) {
      const extra = category ? '' : ',last_read_reply';
      const position = category ? '' : ',(SELECT COALESCE(MAX(id),0) FROM forum_replies WHERE topic_id=?)';
      // Date the public follow, never a preceding private subscription.
      const followedAt = settings.publicly ? new Date().toISOString() : null;
      db.prepare(`INSERT INTO ${table}(${key},member_id,frequency,publicly,followed_at${extra}) VALUES(?,?,?,?,?${position})
        ON CONFLICT(${key},member_id) DO UPDATE SET frequency=excluded.frequency,publicly=excluded.publicly,
          followed_at=CASE WHEN publicly=excluded.publicly THEN followed_at ELSE excluded.followed_at END`)
        .bind(id,member.id,settings.frequency,+settings.publicly,followedAt,...(category ? [] : [id])).run();
    } else {
      db.prepare(`DELETE FROM ${table} WHERE ${key}=? AND member_id=?`).bind(id,member.id).run();
    }
    return followState(db,member,id,category);
  });
}

// Called in the posting transaction after direct mentions/quotes. Their
// notifications take priority, so nobody gets an extra alert in a later digest.
export function recordFollows(db, kind, postId, actorId, topicId, createdAt, excludeId=actorId) {
  const topic = kind === 'topic';
  const {table,key} = topic ? categoryScope : topicScope;
  const tomorrow = new Date(createdAt);
  tomorrow.setUTCHours(24,0,0,0);
  const monday = tomorrow.getTime() + ((8-tomorrow.getUTCDay())%7)*86400000;
  const events = db.prepare(`INSERT INTO forum_follow_events(member_id,kind,post_id,topic_id,category_id,reply_id,frequency,due_at)
    SELECT f.member_id,?,?,t.id,${topic?'t.category_id,NULL':'NULL,?'},f.frequency,
      CASE f.frequency WHEN 'daily' THEN ? WHEN 'weekly' THEN ? ELSE 0 END
    FROM forum_topics t JOIN ${table} f ON f.${key}=${topic?'t.category_id':'t.id'}
    JOIN forum_members m ON m.id=f.member_id
    WHERE t.id=? AND t.hidden=0 AND f.frequency!='none' AND m.banned=0 AND m.id NOT IN (?,?)
      AND (f.frequency='immediate' OR NOT EXISTS (SELECT 1 FROM forum_notifications n
        WHERE n.recipient_id=m.id AND n.kind=? AND n.post_id=?))`)
    .bind(kind,postId,...(topic ? [] : [postId]),tomorrow.getTime(),monday,topicId,actorId,excludeId,kind,postId).run();
  if (events.meta.changes) {
    db.prepare(`INSERT INTO forum_notifications(recipient_id,actor_id,kind,post_id,topic_id,reply_id,created_at,followed_category_id)
      SELECT member_id,?,kind,post_id,topic_id,reply_id,?,category_id FROM forum_follow_events
      WHERE topic_id=? AND kind=? AND post_id=? AND due_at=0
      ON CONFLICT(recipient_id,kind,post_id) WHERE kind!='reaction' DO UPDATE SET followed_category_id=excluded.followed_category_id`)
      .bind(actorId,createdAt,topicId,kind,postId).run();
  }
}

// The inbox and site-wide unread count share this path. Deliver on the first
// check after midnight UTC (Monday for weekly), even across worker restarts.
// One visible topic/reply anchors each subscription's digest in the inbox.
export function deliverDigests(db, member, now=Date.now()) {
  if (!member || member.banned) return;
  if (!db.prepare('SELECT 1 FROM forum_follow_events WHERE member_id=? AND due_at>0 AND due_at<=? LIMIT 1').bind(member.id,now).first()) return;
  db.transaction(() => {
    const due = db.prepare(`SELECT e.*,m.id AS actor_id,COUNT(*) OVER period AS total,
        ROW_NUMBER() OVER (period ORDER BY e.post_id) AS position
      FROM forum_follow_events e JOIN forum_topics t ON t.id=e.topic_id AND t.hidden=0
      LEFT JOIN forum_replies r ON r.id=e.reply_id AND r.hidden=0
      JOIN forum_members m ON m.id=CASE e.kind WHEN 'topic' THEN t.member_id ELSE r.member_id END AND m.banned=0
      WHERE e.member_id=? AND e.due_at>0 AND e.due_at<=?
        AND NOT EXISTS (SELECT 1 FROM forum_notifications n
          WHERE n.recipient_id=e.member_id AND n.kind=e.kind AND n.post_id=e.post_id)
      WINDOW period AS (PARTITION BY e.kind,COALESCE(e.category_id,e.topic_id),e.frequency,e.due_at)
      ORDER BY e.due_at,e.post_id`).bind(member.id,now).all().results;
    for (const row of due) {
      if (row.position !== 1) continue;
      db.prepare(`INSERT INTO forum_notifications(recipient_id,actor_id,kind,post_id,topic_id,reply_id,created_at,followed_category_id)
        VALUES(?,?,?,?,?,?,?,?)`).bind(member.id,row.actor_id,row.kind,row.post_id,row.topic_id,row.reply_id,
          new Date(row.due_at).toISOString(),row.category_id).run();
      db.prepare('UPDATE forum_follow_events SET due_at=0,entry_count=? WHERE member_id=? AND kind=? AND post_id=?')
        .bind(row.total,member.id,row.kind,row.post_id).run();
    }
    db.prepare('DELETE FROM forum_follow_events WHERE member_id=? AND due_at>0 AND due_at<=?').bind(member.id,now).run();
  });
}

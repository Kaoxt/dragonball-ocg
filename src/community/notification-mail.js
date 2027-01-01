import { rate } from './auth-validation.js';
import { deliverDigests } from './forum-follows.js';
import { visibleJoins, visibleWhere, notificationTarget } from './forum-mentions.js';
import { DOMAIN, emailAddress } from './mail-filter.js';
import { notificationChannel } from './notification-preferences.js';
import { hash } from './session.js';

const site = 'https://' + DOMAIN;
const options = site + '/forums/#notifications?options=1';
const enabled = env => env.MAIL_SEND_ENABLED === 'true' && !!env.MAIL_OUTBOUND?.send;
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

function siteLink(url) {
  const link = new URL(url, site);
  if (!url.startsWith('/') || link.origin !== site || link.username || link.password)
    throw new Error('Invalid notification link.');
  return link.href;
}

export function sendNotificationEmail(env, to, {subject, heading, message, url, label, code, entries=[]}) {
  const link = siteLink(url);
  if (!enabled(env) || !to || emailAddress(to) !== to || /[\r\n\0]/.test(subject))
    throw new Error('Invalid notification email.');
  // The logo is public and identical in every email. No tracking URLs.
  const footer = link === options ? '' : 'Manage or stop email notifications';
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;background:#111216;color:#f4f6f9;font:16px/1.5 Arial,sans-serif">
    <div style="max-width:540px;margin:auto;padding:32px 16px">
      <img style="display:block;margin:0 auto" src="${site}/assets/news/navigation-logo-456.webp" width="182" height="68" alt="Dragon Ball OCG">
      <div style="margin:20px 0;padding:24px;background:#1b1d23;border-top:4px solid #dc0034">
        <h1 style="margin:0;font-size:22px">${escape(heading)}</h1>
        <p style="margin:14px 0 22px">${escape(message)}</p>
        ${code ? `<p style="font:bold 32px monospace;letter-spacing:5px;margin:0 0 24px">${escape(code)}</p>` : ''}
        ${entries.map(e=>`<p><a style="color:#fff" href="${escape(siteLink(e.url))}">${escape(e.title)}</a></p>`).join('')}
        <a style="display:inline-block;padding:12px 20px;background:#c8002f;color:#fff;font-weight:bold;text-decoration:none" href="${escape(link)}">${escape(label)}</a>
      </div>
      ${footer ? `<a style="color:#c7ccd5;font-size:14px" href="${options}">${footer}</a>` : ''}
    </div></body></html>`;
  const text = ['Dragon Ball OCG', heading, message, code, ...entries.map(e=>e.title+'\n'+siteLink(e.url)),
    label + '\n' + link, footer && footer + '\n' + options].filter(Boolean).join('\n\n');
  return env.MAIL_OUTBOUND.send({from:'notifications@' + DOMAIN, to, subject, text, html});
}

// Capture consent when the event occurs, independent of whether the bell is
// enabled. Store references only and re-check visibility before delivery.
export function notificationMailSchema(db) {
  db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS notification_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT, member_id TEXT NOT NULL REFERENCES forum_members(id) ON DELETE CASCADE,
      channel TEXT NOT NULL, event_id INTEGER NOT NULL, due_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)`),
    db.prepare('DELETE FROM notification_outbox WHERE due_at<0'),
    db.prepare('CREATE INDEX IF NOT EXISTS mail_due ON notification_outbox(due_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS mail_recipient ON notification_outbox(member_id,channel)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS notification_pause (
      member_id TEXT PRIMARY KEY REFERENCES forum_members(id) ON DELETE CASCADE)`),
    ...['forum_notifications','forum_messages'].map(table => {
      const channel = table === 'forum_messages' ? "'messenger'" : notificationChannel('NEW');
      return db.prepare(`CREATE TRIGGER IF NOT EXISTS enqueue_${table} AFTER INSERT ON ${table}
        BEGIN INSERT INTO notification_outbox(member_id,channel,event_id,due_at)
          SELECT p.member_id,${channel},NEW.id,unixepoch()*1000
          FROM forum_notification_preferences p JOIN notification_email e USING(member_id)
          WHERE p.member_id=NEW.recipient_id AND e.address IS NOT NULL
          AND json_extract(p.channels,'$.'||${channel}||'.email')=1
          ${table === 'forum_messages' ? `AND NOT EXISTS (SELECT 1 FROM forum_message_options
            WHERE member_id=NEW.recipient_id AND peer_id=NEW.sender_id AND muted=1)` : ''};
        END`);
    }),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS cancel_notification_mail AFTER UPDATE OF channels ON forum_notification_preferences
      BEGIN DELETE FROM notification_outbox WHERE member_id=NEW.member_id
        AND json_extract(NEW.channels,'$.'||channel||'.email') IS NOT 1; END`),
    db.prepare(`CREATE TRIGGER IF NOT EXISTS change_notification_address AFTER UPDATE OF address ON notification_email
      WHEN OLD.address IS NOT NEW.address
      BEGIN DELETE FROM notification_outbox WHERE member_id=NEW.member_id; END`)
  ]);
}

export function revisitNotifications(db, member) {
  if (member) db.prepare('DELETE FROM notification_pause WHERE member_id=?').bind(member.id).run();
}

// Only opted-in subscriptions need an alarm while their owner is away.
// Others retain the standard lazy inbox digest behavior.
const digestMembers = `SELECT a.member_id AS id,
    (SELECT MIN(due_at) FROM forum_follow_events WHERE member_id=a.member_id AND due_at>0) AS due
  FROM notification_email a JOIN forum_notification_preferences p USING(member_id)
  JOIN forum_members m ON m.id=a.member_id AND m.banned=0
  WHERE a.address IS NOT NULL AND json_extract(p.channels,'$.following.email')=1`;

export async function scheduleNotificationMail(env, storage, {ifMissing=false}={}) {
  if (!enabled(env)) return;
  const due = env.DB.prepare(`SELECT MIN(due) AS due FROM (
    SELECT MIN(due_at) AS due FROM notification_outbox WHERE due_at>=0
    UNION ALL SELECT MIN(due) FROM (${digestMembers}))`).first('due');
  if (due == null) return;
  const next = Math.max(Date.now() + 1000, due);
  const scheduled = await storage.getAlarm();
  // During a cold start an existing alarm may be the event waking this object.
  if (scheduled == null || (!ifMissing && next < scheduled)) await storage.setAlarm(next);
}

// No private bodies, user-authored links, or reaction voter identities in mail.
function messageNotice(db, memberId, eventId) {
  const sender = db.prepare(`SELECT x.sender_id FROM forum_messages x
    JOIN forum_members m ON m.id=x.sender_id AND m.banned=0
    LEFT JOIN forum_message_options o ON o.member_id=x.recipient_id AND o.peer_id=x.sender_id
    WHERE x.recipient_id=? AND x.id=? AND x.read_at IS NULL AND COALESCE(o.muted,0)=0
      AND x.id>COALESCE(o.deleted_through,0)
      AND NOT EXISTS (SELECT 1 FROM forum_messenger_disabled WHERE member_id=x.recipient_id)`)
    .bind(memberId,eventId).first('sender_id');
  return sender && {heading:'New private message', message:'You have a new message on Dragon Ball OCG.',
    url:'/forums/#messages?member='+encodeURIComponent(sender), label:'Open conversation'};
}

const followJoins = `LEFT JOIN forum_follow_events f ON f.member_id=n.recipient_id AND f.kind=n.kind
    AND f.post_id=n.post_id AND f.due_at=0`;
const stillFollowing = `(EXISTS (SELECT 1 FROM forum_follows WHERE member_id=f.member_id
    AND topic_id=f.topic_id AND f.kind='reply' AND frequency=f.frequency)
  OR EXISTS (SELECT 1 FROM forum_category_follows WHERE member_id=f.member_id
    AND category_id=f.category_id AND f.kind='topic' AND frequency=f.frequency))`;

function forumNotice(db, job, ids) {
  const row = db.prepare(`SELECT n.*,f.frequency,f.entry_count ${visibleJoins} ${followJoins}
    WHERE ${visibleWhere} AND n.id=? AND ${notificationChannel('n')}=?
    AND (?!='following' OR ${stillFollowing})`).bind(job.member_id,job.event_id,job.channel,job.channel).first();
  if (!row) return;
  const {url,topicTitle,digest} = notificationTarget(row);
  if (digest) {
    // A single email per daily/weekly period, even across subscriptions.
    const group = db.prepare(`SELECT q.id AS job_id,n.topic_id,n.reply_id,n.followed_category_id,
        COALESCE(c.name,t.title) AS title,f.entry_count,f.frequency
      ${visibleJoins} ${followJoins}
      LEFT JOIN forum_categories c ON c.id=n.followed_category_id
      JOIN notification_outbox q ON q.member_id=n.recipient_id AND q.event_id=n.id AND q.channel='following'
      WHERE ${visibleWhere} AND n.created_at=? AND f.frequency=? AND ${stillFollowing}
        AND ${notificationChannel('n')}='following' AND q.due_at>=0`)
      .bind(job.member_id,row.created_at,digest).all().results;
    let total=0;
    for (const entry of group) {
      if (entry.job_id!==job.id) ids.push(entry.job_id);
      total+=entry.entry_count;
    }
    // Omit link-like or control text so email clients cannot auto-link a
    // user-authored address or URL. Keep large digests short.
    const entries=group.slice(0,12).map(entry=>{
      const fallback=entry.followed_category_id?'Forum #'+entry.followed_category_id:'Topic #'+entry.topic_id;
      const title=/^[\p{L}\p{N} ,!?'’+&()\-]{1,100}$/u.test(entry.title)?entry.title:fallback;
      return {title:title+' · '+entry.entry_count+(entry.entry_count===1?' new post':' new posts'),url:notificationTarget(entry).url};
    });
    return {heading:(digest==='daily'?'Daily':'Weekly')+' forum digest',
      message:`There ${total===1?'is 1 new post':'are '+total+' new posts'} in content you follow.`,
      url:ids.length>1?'/forums/#followed':url,label:'View followed content',entries};
  }
  if (job.channel==='following') {
    return {heading:'New post in followed content',
      message:row.kind==='topic'?'A new topic was posted in a forum you follow.':'Someone replied to a topic you follow.',
      url,label:row.kind==='topic'?'View topic':'View reply'};
  }
  if (row.kind==='arena') return {heading:'Arena mention',message:'You were mentioned in the Arena lobby.',url,label:'Open lobby'};
  if (row.kind==='arena-report') return {heading:'Arena report update',message:'There’s a new reply to an Arena report.',url,label:'View report'};
  if (row.kind==='rank') return {heading:'New forum rank',message:'You reached the rank of '+topicTitle+'!',url,label:'View profile'};
  if (row.kind==='reaction') return {heading:'New reaction',message:'Someone reacted to your post.',url,label:'View post'};
  return {heading:'New forum activity',message:row.reason==='quote'?'Someone quoted your post.':'You were mentioned in a post.',url,label:'View post'};
}

function claim(db, id) {
  const job = db.prepare(`SELECT q.*,e.address,p.once FROM notification_outbox q
    JOIN notification_email e USING(member_id) JOIN forum_notification_preferences p USING(member_id)
    JOIN forum_members m ON m.id=q.member_id AND m.banned=0 JOIN auth_accounts a ON a.id=m.user_id
    WHERE q.id=? AND q.due_at>=0 AND e.address IS NOT NULL AND json_extract(p.channels,'$.'||q.channel||'.email')=1`)
    .bind(id).first();
  const ids = [id];
  const notice = job && (job.channel==='messenger' ? messageNotice(db,job.member_id,job.event_id) : forumNotice(db,job,ids));
  const group = JSON.stringify(ids);
  const paused = job?.channel==='following' && job.once;
  if (notice && (!paused ||
      db.prepare('INSERT OR IGNORE INTO notification_pause(member_id) VALUES(?)').bind(job.member_id).run().meta.changes)) {
    try {
      rate(db,'notification:'+hash(job.address),20,3600);
      // Claim before external I/O. A provider timeout or restart can leave the
      // result unknown, so never automatically repeat an uncertain delivery.
      db.prepare('UPDATE notification_outbox SET due_at=-1 WHERE id IN (SELECT value FROM json_each(?))').bind(group).run();
      return {job,group,notice,paused};
    } catch (error) {
      if (error.status!==429) throw error;
      if (paused) revisitNotifications(db,{id:job.member_id});
    }
  }
  db.prepare('DELETE FROM notification_outbox WHERE id IN (SELECT value FROM json_each(?))').bind(group).run();
}

export async function deliverNotificationMail(env, now=Date.now()) {
  if (!enabled(env)) return;
  const db=env.DB;
  for (const member of db.prepare(`${digestMembers} AND due<=? ORDER BY due LIMIT 10`).bind(now).all().results)
    deliverDigests(db, member, now);
  const next = db.prepare('SELECT id FROM notification_outbox WHERE due_at BETWEEN 0 AND ? ORDER BY due_at,id LIMIT 1').bind(now);
  for (let count=0;count<10;count++) {
    const id = next.first('id');
    if (!id) break;
    const item = db.transaction(()=>claim(db,id));
    if (!item) continue;
    const {job,group,notice,paused} = item;
    try {
      await sendNotificationEmail(env, job.address, {...notice,subject:'Dragon Ball OCG · '+notice.heading});
    } catch (error) {
      // A definite rate-limit rejection can safely be retried. Address
      // changes and opt-outs delete these rows, even during a send.
      if (error?.status===429 && paused) revisitNotifications(db,{id:job.member_id});
      if (error?.status===429 && job.attempts<2) {
        db.prepare('UPDATE notification_outbox SET due_at=?,attempts=attempts+1 WHERE id IN (SELECT value FROM json_each(?))')
          .bind(now+60000*(1+job.attempts),group).run();
        continue;
      }
      console.warn('Notification email delivery could not be confirmed.');
    }
    db.prepare('DELETE FROM notification_outbox WHERE id IN (SELECT value FROM json_each(?))').bind(group).run();
  }
}

import {IssueError} from './issues.js';
import {followPreferences} from './forum-follows.js';

const defaults = {
  mentions:{list:true,email:false}, following:{list:true,email:false},
  reactions:{list:true,email:false}, achievements:{list:true,email:false},
  arena:{list:true,email:false}, messenger:{email:false}
};

// Direct mentions/quotes take priority over a subscription for the same post.
// Use the same reason for in-app alerts and for the outbound email queue.
export function notificationChannel(row) {
  return `CASE WHEN ${row}.kind IN ('arena','arena-report') THEN 'arena'
    WHEN ${row}.kind='reaction' THEN 'reactions'
    WHEN ${row}.kind='rank' THEN 'achievements'
    WHEN ${row}.reason IN ('quote','mention') THEN 'mentions' ELSE 'following' END`;
}

export function notificationPreferencesSchema(db) {
  db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS forum_notification_preferences (
      member_id TEXT PRIMARY KEY REFERENCES forum_members(id) ON DELETE CASCADE,
      channels TEXT NOT NULL, auto_topic INTEGER NOT NULL, auto_reply INTEGER NOT NULL, once INTEGER NOT NULL)`),
    // Snapshot at creation. Re-enabling the list should never surface a backlog
    // of unread alerts for events that were email-only or disabled at the time.
    db.prepare(`CREATE TRIGGER IF NOT EXISTS notification_list_preference AFTER INSERT ON forum_notifications
      WHEN (SELECT json_extract(channels,'$.'||${notificationChannel('NEW')}||'.list')
        FROM forum_notification_preferences WHERE member_id=NEW.recipient_id)=0
      BEGIN UPDATE forum_notifications SET in_list=0 WHERE id=NEW.id; END`)
  ]);
}

export function automaticFollows(db,member) {
  const row=member && db.prepare('SELECT auto_topic,auto_reply FROM forum_notification_preferences WHERE member_id=?').bind(member.id).first();
  return {autoTopic:!!row?.auto_topic,autoReply:!!row?.auto_reply};
}

function object(value) {
  return value && typeof value==='object' && !Array.isArray(value);
}

export function notificationPreferences(db,member,status,changes) {
  const row=member && db.prepare('SELECT * FROM forum_notification_preferences WHERE member_id=?').bind(member.id).first();
  const channels={...structuredClone(defaults),...JSON.parse(row?.channels || '{}')};
  const prefs={...followPreferences(db,member),autoTopic:!!row?.auto_topic,autoReply:!!row?.auto_reply,
    once:!!row?.once,channels,...status};
  if(!changes)return prefs;
  if(changes.channels!==undefined){
    if(!object(changes.channels))throw new IssueError('Choose a notification type.');
    for(const [group,updates] of Object.entries(changes.channels)) {
      if(!Object.hasOwn(defaults,group)||!object(updates))throw new IssueError('Choose a notification type.');
      for(const [key,value] of Object.entries(updates)) {
        if(!Object.hasOwn(defaults[group],key)||typeof value!=='boolean')throw new IssueError('Choose a notification method.');
        if(key==='email' && value && (!status.verified || !status.emailAvailable))
          throw new IssueError('Verify an email address before enabling email notifications.');
        channels[group][key]=value;
      }
    }
  }
  for(const key of ['autoTopic','autoReply','once','publicly','stopEmail']){
    if(changes[key]===undefined)continue;
    if(typeof changes[key]!=='boolean')throw new IssueError('Choose a valid notification setting.');
    if(key!=='stopEmail')prefs[key]=changes[key];
  }
  if(changes.stopEmail)for(const group of Object.values(channels))group.email=false;
  if(changes.frequency!==undefined)prefs.frequency=changes.frequency;
  return db.transaction(()=>{
    if(changes.frequency!==undefined||changes.publicly!==undefined)followPreferences(db,member,prefs);
    db.prepare(`INSERT INTO forum_notification_preferences(member_id,channels,auto_topic,auto_reply,once) VALUES(?,?,?,?,?)
      ON CONFLICT(member_id) DO UPDATE SET channels=excluded.channels,auto_topic=excluded.auto_topic,
        auto_reply=excluded.auto_reply,once=excluded.once`)
      .bind(member.id,JSON.stringify(channels),+prefs.autoTopic,+prefs.autoReply,+prefs.once).run();
    return prefs;
  });
}

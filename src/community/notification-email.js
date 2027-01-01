import { randomInt, timingSafeEqual } from 'node:crypto';
import { IssueError } from './issues.js';
import { hash } from './session.js';
import { rate, registrationEmail } from './auth-validation.js';
import { sendNotificationEmail } from './notification-mail.js';

// A sign-in address is only a suggestion. Confirmation never changes the
// account's login, recovery method or preferences for individual channels.
export function notificationEmailSchema(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS notification_email (
    member_id TEXT PRIMARY KEY REFERENCES forum_members(id) ON DELETE CASCADE,
    address TEXT, pending_address TEXT, code_hash TEXT, expires_at INTEGER, attempts INTEGER
  )`).run();
}

export function notificationEmailStatus(db, memberId, userId) {
  const row = memberId && db.prepare('SELECT * FROM notification_email WHERE member_id=?').bind(memberId).first();
  return {
    address: row?.address || db.prepare('SELECT email FROM auth_accounts WHERE id=?').bind(userId).first('email'),
    verified: !!row?.address,
    pendingAddress: row?.expires_at > Date.now() && row.attempts > 0 ? row.pending_address : null
  };
}

const resetCode = 'pending_address=NULL,code_hash=NULL,expires_at=NULL,attempts=NULL';
const codeHash = (memberId, address, code) => hash([memberId, address, code].join('\n'));

function confirm(db, memberId, code) {
  const row = db.prepare('SELECT * FROM notification_email WHERE member_id=?').bind(memberId).first();
  if (!row?.code_hash || row.expires_at <= Date.now() || row.attempts <= 0)
    throw new IssueError('Request a new verification code.');
  if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
      !timingSafeEqual(Buffer.from(codeHash(memberId, row.pending_address, code)), Buffer.from(row.code_hash))) {
    db.prepare('UPDATE notification_email SET attempts=attempts-1 WHERE member_id=?').bind(memberId).run();
    throw new IssueError(row.attempts > 1 ? 'Incorrect verification code. Please try again.' : 'Request a new verification code.');
  }
  db.prepare('UPDATE notification_email SET address=pending_address,'+resetCode+' WHERE member_id=?').bind(memberId).run();
  return {verified:true};
}

export async function verifyNotificationEmail(env, memberId, data) {
  const db = env.DB;
  if (data.code !== undefined) return confirm(db, memberId, data.code);
  if (env.MAIL_SEND_ENABLED !== 'true' || !env.MAIL_OUTBOUND?.send)
    throw new IssueError('Email delivery is unavailable. Please try again later.', 503);
  const address = registrationEmail(data.address);
  if (!address) throw new IssueError('Enter a valid email address.');
  // Bound both sides of verification, even if several accounts target one inbox.
  rate(db, 'verify:minute:'+memberId, 1, 60);
  rate(db, 'verify:member:'+memberId, 4, 3600);
  rate(db, 'verify:address:'+hash(address), 4, 3600);
  rate(db, 'verify:total', 120, 3600);
  const code = String(randomInt(1000000)).padStart(6,'0');
  const digest = codeHash(memberId, address, code);
  db.prepare(`INSERT INTO notification_email(member_id,pending_address,code_hash,expires_at,attempts)
    VALUES(?,?,?,?,5) ON CONFLICT(member_id) DO UPDATE SET pending_address=excluded.pending_address,
    code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=5`)
    .bind(memberId, address, digest, Date.now()+600000).run();
  try {
    await sendNotificationEmail(env, address, {
      subject:'Verify your Dragon Ball OCG notification email',
      heading:'Confirm your email address',
      code, message:'Enter this code in Notification Settings within 10 minutes. If you didn’t request it, you can ignore this email.',
      url:'/forums/#notifications?options=1', label:'Notification settings'
    });
  } catch {
    db.prepare('UPDATE notification_email SET '+resetCode+' WHERE member_id=? AND code_hash=?').bind(memberId,digest).run();
    throw new IssueError('Could not send a verification code. Please try again in a minute.', 503);
  }
  return {sent:true,address};
}

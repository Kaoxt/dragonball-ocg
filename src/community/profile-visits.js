import { IssueError } from './issues.js';

const visitorLimit = 5;

export function profileVisitors(db, me, memberId, memberSelect) {
  if (!me || me.banned || me.id !== memberId) return {};
  const visitorsEnabled = !!me.visitors_enabled;
  // Resolve only current public names and avatars. Historical visits never
  // copy a profile, a session token, an IP address or a private login name.
  const recentVisitors = visitorsEnabled ? db.prepare(`SELECT ${memberSelect},v.visited_at
    FROM forum_profile_visits v JOIN forum_members m ON m.user_id=v.visitor_user_id
    LEFT JOIN account_preferences p ON p.user_id=m.user_id
    LEFT JOIN account_avatars a ON a.user_id=m.user_id
    WHERE v.profile_user_id=? AND m.banned=0 AND m.visitors_enabled=1
    ORDER BY v.id DESC LIMIT ?`).bind(me.user_id,visitorLimit).all().results : [];
  return {visitorsEnabled,recentVisitors};
}

export function clearProfileVisits(db, userId) {
  db.prepare('DELETE FROM forum_profile_visits WHERE profile_user_id=? OR visitor_user_id=?')
    .bind(userId,userId).run();
}

export function updateProfileVisits(db, me, {action,expectedMemberId,enabled,id}) {
  if (!me || me.id !== expectedMemberId) throw new IssueError('Account changed. Reload the profile.',409);
  if (me.banned) throw new IssueError('Profile visits are disabled for this account.',403);
  if (action === 'profileVisitors') {
    if (typeof enabled !== 'boolean') throw new IssueError('Choose whether to enable profile visitors.');
    db.transaction(() => {
      db.prepare('UPDATE forum_members SET visitors_enabled=? WHERE id=?').bind(+enabled,me.id).run();
      if (!enabled) clearProfileVisits(db,me.user_id);
    });
    return;
  }

  if (typeof id !== 'string' || !id) throw new IssueError('Choose a profile.');
  if (!me.visitors_enabled || me.id === id) return;
  db.transaction(() => {
    const profile = db.prepare(`SELECT m.user_id FROM forum_members m JOIN auth_accounts a ON a.id=m.user_id
      WHERE m.id=? AND m.banned=0 AND m.visitors_enabled=1`).bind(id).first();
    // Do not reveal an account's preference to a visitor.
    if (!profile) return;
    // Replacing the unique pair gives a return visit a fresh, ordered ID
    // even when two visits have the same timestamp. Retain only five pairs.
    db.prepare('INSERT OR REPLACE INTO forum_profile_visits(profile_user_id,visitor_user_id,visited_at) VALUES(?,?,?)')
      .bind(profile.user_id,me.user_id,new Date().toISOString()).run();
    db.prepare(`DELETE FROM forum_profile_visits WHERE id IN (
      SELECT id FROM forum_profile_visits WHERE profile_user_id=? ORDER BY id DESC LIMIT -1 OFFSET ?)`)
      .bind(profile.user_id,visitorLimit).run();
  });
}

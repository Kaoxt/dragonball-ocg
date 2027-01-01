import { IssueError } from './issues.js';
import { clearProfileVisits } from './profile-visits.js';

// These bits belong to a forum profile, never to the site's administrator role.
// Existing role-based moderators retain precisely their two previous powers.
const bits = {edit:1, reports:2, topics:4, issues:8};
const keys = Object.keys(bits);
function granted(role, member) {
  if (!member || member.banned) return [];
  if (role === 'moderator') return ['edit','reports'];
  if (role !== 'member') return [];
  return keys.filter(key => member.moderator_permissions & bits[key]);
}
export function forumPermissions(session, member) {
  return session?.role === 'admin' && !member?.banned ? keys : granted(session?.role, member);
}

const moderator = `m.banned=0 AND (account.role='moderator' OR
  (account.role='member' AND m.moderator_permissions!=0))`;
// Use the same group on posts, public profiles and message autocomplete.
// Site publishers without an account can never qualify as moderators.
export const memberGroup = `COALESCE((SELECT CASE
  WHEN account.role='admin' THEN 'Administrator'
  WHEN ${moderator} THEN 'Moderator' END
  FROM auth_accounts account WHERE account.id=m.user_id),'Member') AS member_group`;

const filters = {all:'1', moderators:moderator, admins:"account.role='admin'", banned:'m.banned=1'};
const assignable = role => role === 'member' || role === 'moderator';
export function adminMembers(db, q, offset, memberSelect, counts) {
  const filter = q.get('group') || 'all';
  if (!Object.hasOwn(filters, filter)) throw new IssueError('Invalid member group.');
  const term = (q.get('q') || '').trim().slice(0,80);
  const name = "COALESCE(NULLIF(p.display_name,''),m.author)";
  const rows = db.prepare(`SELECT ${memberSelect},m.about,m.banned,m.created_at,${counts},
    account.username,account.role,m.moderator_permissions,${memberGroup}
    FROM forum_members m LEFT JOIN auth_accounts account ON account.id=m.user_id
    LEFT JOIN account_preferences p ON p.user_id=m.user_id
    LEFT JOIN account_avatars a ON a.user_id=m.user_id
    WHERE (${filters[filter]}) AND (instr(lower(${name}),lower(?))>0 OR instr(lower(account.username),lower(?))>0)
    ORDER BY account.username=? COLLATE NOCASE DESC, ${name}=? COLLATE NOCASE DESC,
      m.created_at DESC,m.id LIMIT 21 OFFSET ?`).bind(term,term,term,term,offset).all().results;
  return rows.map(({role,moderator_permissions,...row}) => ({
    ...row, can_assign_moderator:assignable(role) && !row.banned,
    permissions:granted(role, {banned:row.banned,moderator_permissions})
  }));
}
export const moderatorCount = `(SELECT COUNT(*) FROM forum_members m
  JOIN auth_accounts account ON account.id=m.user_id WHERE ${moderator})`;

export function updateForumMember(db, session, data) {
  if (session?.role !== 'admin') throw new IssueError('Administrator access required.',403);
  const memberId = data.id;
  if (typeof memberId !== 'string' || !memberId) throw new IssueError('Choose a member.');
  db.transaction(() => {
    const target = db.prepare(`SELECT account.id,account.role,m.banned FROM forum_members m
      JOIN auth_accounts account ON account.id=m.user_id WHERE m.id=?`).bind(memberId).first();
    if (!target) throw new IssueError('Member account not found.',404);
    if (target.id === session.id || !assignable(target.role))
      throw new IssueError('This account cannot be managed here.',403);
    if (data.action === 'memberPermissions') {
      const {permissions} = data;
      if (!Array.isArray(permissions) || permissions.length > keys.length ||
        !permissions.every(key => keys.includes(key)) || new Set(permissions).size !== permissions.length)
        throw new IssueError('Choose valid moderator permissions.');
      if (target.banned && permissions.length) throw new IssueError('Unban this member before assigning permissions.',409);
      const mask = permissions.reduce((value,key) => value | bits[key], 0);
      db.prepare('UPDATE forum_members SET moderator_permissions=? WHERE id=?').bind(mask,memberId).run();
    } else {
      if (typeof data.banned !== 'boolean' || typeof data.clearAbout !== 'boolean')
        throw new IssueError('Invalid member settings.');
      // Unbanning must not silently restore elevated access.
      db.prepare(`UPDATE forum_members SET banned=?,about=CASE WHEN ? THEN '' ELSE about END,
        moderator_permissions=CASE WHEN ? OR banned THEN 0 ELSE moderator_permissions END WHERE id=?`)
        .bind(+data.banned,+data.clearAbout,+data.banned,memberId).run();
      if (data.banned) clearProfileVisits(db,target.id);
      if (!data.banned && !target.banned) return;
    }
    // Retire the old broad grant atomically when setting or revoking individual powers.
    if (target.role === 'moderator')
      db.prepare("UPDATE auth_accounts SET role='member' WHERE id=? AND role='moderator'").bind(target.id).run();
  });
}

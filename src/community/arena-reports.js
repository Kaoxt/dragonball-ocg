import {arenaIssueSchema, visibleIssueForum, issueStatus, publishArenaIssue} from './arena-issues.js';
import { readSession, assertSameOrigin, isAdminUser } from './session.js';
import { API_SECURITY_HEADERS } from './security.js';
import { IssueError, textField } from './issues.js';
import { ensureMember, limitForumWrites } from './forum.js';

const reply = (data, status=200) => Response.json(data, {
  status, headers: {...API_SECURITY_HEADERS, 'Cache-Control':'no-store'}
});
const pageSize = 20;
const commentPageSize = 30;
const summary = `r.id,r.created_at AS createdAt,reporter,comment,mode,format,turn_number AS turnNumber,phase,
  t.id AS topicId,${issueStatus} AS issueStatus`;
const reportTables = `arena_reports r LEFT JOIN arena_report_topics link ON link.report_id=r.id
  LEFT JOIN forum_topics t ON t.id=link.topic_id AND t.hidden=0 AND t.category_id=${visibleIssueForum}`;

export function arenaReportsSchema(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL, reporter TEXT NOT NULL, comment TEXT NOT NULL,
    mode TEXT NOT NULL, format TEXT NOT NULL, turn_number INTEGER NOT NULL,
    phase TEXT NOT NULL, details TEXT NOT NULL,
    reporter_id TEXT REFERENCES forum_members(id)
  )`).run();
  const columns = db.prepare('PRAGMA table_info(arena_reports)').all().results;
  if (!columns.some(c => c.name === 'reporter_id'))
    db.prepare('ALTER TABLE arena_reports ADD COLUMN reporter_id TEXT REFERENCES forum_members(id)').run();
  db.prepare('CREATE INDEX IF NOT EXISTS arena_reports_by_member ON arena_reports(reporter_id,id)').run();
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_report_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL REFERENCES arena_reports(id),
    member_id TEXT NOT NULL REFERENCES forum_members(id), is_admin INTEGER NOT NULL CHECK(is_admin IN (0,1)),
    body TEXT NOT NULL, created_at INTEGER NOT NULL
  )`).run();
  db.prepare('CREATE INDEX IF NOT EXISTS arena_report_thread ON arena_report_comments(report_id,id)').run();
  arenaIssueSchema(db);
}

async function readSubmission(request) {
  if (!assertSameOrigin(request)) throw new IssueError('Invalid request origin.',403);
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new IssueError('Send JSON.',415);
  const reader = request.body?.getReader();
  if (!reader) throw new IssueError('Missing report.');
  let size = 0;
  const chunks = [];
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 160 * 1024) {
      await reader.cancel();
      throw new IssueError('Report is too large.',413);
    }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new IssueError('Invalid report.'); }
}

function check(ok) {
  if (!ok) throw new IssueError('Invalid Arena report.');
}
function count(n) {
  check(Number.isSafeInteger(n) && n >= 0);
  return n;
}
function field(value, max, min=0) {
  return textField(value,'Report field',min,max).replace(/\b[a-f0-9]{32,}\b/gi,'[redacted]');
}

// Treat all game data as user submitted. Only persist public counters and battle events.
function saveReport(db, user, member, data) {
  check(data && ['practice','multiplayer'].includes(data.mode) && ['z','gt','expanded','legacy'].includes(data.format));
  check(['waiting','setup','playing','finished'].includes(data.status));
  check(Array.isArray(data.players) && [1,2].includes(data.players.length) && count(data.seat) < data.players.length);
  check(Array.isArray(data.log) && data.log.length <= 80);
  const players = data.players.map(p => ({
    name:field(p?.name,48,1), personality:field(p.personality,160),
    level:count(p.level), anger:count(p.anger), stages:count(p.stages),
    handCount:count(p.handCount), deckCount:count(p.deckCount)
  }));
  const log = data.log.map(e => ({
    text:field(e?.text,500,1), at:count(e.at)
  })).filter(e => !e.text.includes(' : ') && !e.text.startsWith(': '));
  const details = {
    matchId:field(data.matchId || '',64), version:count(data.version), status:data.status,
    seat:data.seat, players, log, lastError:field(data.lastError ?? '',500)
  };
  const consent = !!member && !member.banned && data.publicReport === true;
  const title = consent ? field(data.issueTitle ?? '',100).replace(/[\x00-\x1f\x7f]+/g,' ').trim() : '';
  const createdAt = Date.now(), comment = field(data.comment ?? '',2000), phase = field(data.phase,64,1);
  const reporter = user?.display_name || user?.username || 'Guest';
  const result = db.prepare(`INSERT INTO arena_reports
    (created_at,reporter,reporter_id,comment,mode,format,turn_number,phase,details) VALUES(?,?,?,?,?,?,?,?,?)`)
    .bind(createdAt, reporter, member?.id ?? null, comment, data.mode, data.format,
      count(data.turnNumber), phase, JSON.stringify(details)).run();
  const id = result.meta.last_row_id;
  // Keep the private report even if publishing fails. A later startup can
  // safely retry with an anonymous summary, never the original message.
  let issue = {topicId:null, publicReport:false};
  try {
    issue = publishArenaIssue(db, {id,created_at:createdAt,mode:data.mode,format:data.format,
      turn_number:data.turnNumber,phase,comment}, member, consent, title);
  } catch {
    console.error('Arena issue publication rolled back.');
  }
  return reply({id, linked:!!member && !member.banned, ...issue},201);
}

function parameter(params, key) {
  if (!params.has(key)) return null;
  const value = Number(params.get(key));
  check(Number.isSafeInteger(value) && value > 0);
  return value;
}

function readReports(db, viewer, before) {
  const rows = db.prepare(`SELECT ${summary} FROM ${reportTables}
    WHERE ${viewer.admin ? '' : 'reporter_id=? AND '}r.id < ? ORDER BY r.id DESC LIMIT ?`)
    .bind(...(viewer.admin ? [] : [viewer.member.id]), before, pageSize + 1).all().results;
  const reports = rows.slice(0,pageSize);
  return reply({reports, nextBefore:rows.length > pageSize ? reports.at(-1).id : null});
}

// Never load the attached battle log or other players' details for a member.
function findReport(db, viewer, id) {
  const row = db.prepare(`SELECT ${summary}, reporter_id ${viewer.admin ? ', details' : ''}
    FROM ${reportTables} WHERE r.id=? ${viewer.admin ? '' : 'AND reporter_id=?'}`)
    .bind(id, ...(viewer.admin ? [] : [viewer.member.id])).first();
  if (!row) throw new IssueError('Report not found.',404);
  return row;
}

const memberName = "COALESCE(NULLIF(p.display_name,''),m.author)";
function contact(db, row) {
  const members = `SELECT m.id AS memberId, ${memberName} AS name, m.banned
    FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id`;
  if (row.reporter_id) {
    const recipient = db.prepare(members + ' WHERE m.id=?').bind(row.reporter_id).first();
    return {recipient:recipient?.name ?? null, candidate:null, canReply:recipient?.banned === 0};
  }
  // Legacy reports only recorded a display name. Never grant access by name.
  // Only suggest a unique public profile that already existed at submission.
  if (row.reporter !== 'Guest') {
    const matches = db.prepare(members + ` WHERE ${memberName}=? COLLATE NOCASE LIMIT 2`)
      .bind(row.reporter).all().results;
    if (matches.length === 1 && !matches[0].banned) {
      const {memberId, name} = matches[0];
      const existed = db.prepare(`SELECT 1 FROM forum_members m JOIN auth_accounts a ON a.id=m.user_id
        WHERE m.id=? AND a.created_at<=?`).bind(memberId,new Date(row.createdAt).toISOString()).first();
      if (existed) return {recipient:null, candidate:{memberId,name}, canReply:true};
    }
  }
  return {recipient:null, candidate:null, canReply:false};
}

function readThread(db, row, before = Number.MAX_SAFE_INTEGER) {
  const rows = db.prepare(`SELECT c.id, c.created_at AS createdAt, c.body, c.is_admin AS isAdmin,
    ${memberName} AS author FROM arena_report_comments c JOIN forum_members m ON m.id=c.member_id
    LEFT JOIN account_preferences p ON p.user_id=m.user_id
    WHERE c.report_id=? AND c.id<? ORDER BY c.id DESC LIMIT ?`)
    .bind(row.id,before,commentPageSize+1).all().results;
  const comments = rows.slice(0,commentPageSize).reverse().map(c => ({...c, isAdmin:!!c.isAdmin}));
  return {...contact(db,row), comments, nextBefore:rows.length > commentPageSize ? comments[0].id : null};
}

function addComment(db, viewer, id, data) {
  const body = textField(data?.body,'Comment',1,2000);
  const {admin,member} = viewer;
  if (member.banned) throw new IssueError('Commenting is disabled for this account.',403);
  return db.transaction(() => {
    const row = findReport(db,viewer,id);
    const {canReply,candidate} = contact(db,row);
    if (!canReply) throw new IssueError('This report has no available recipient.',409);
    if (candidate || data.confirmMemberId !== undefined) {
      if (!admin || !candidate || data.confirmMemberId !== candidate.memberId)
        throw new IssueError('Review the reporter’s profile and confirm the recipient before sending.',409);
      db.prepare('UPDATE arena_reports SET reporter_id=? WHERE id=? AND reporter_id IS NULL')
        .bind(candidate.memberId,id).run();
      row.reporter_id = candidate.memberId;
    }
    const now = Date.now();
    db.prepare(`INSERT INTO arena_report_comments(report_id,member_id,is_admin,body,created_at)
      VALUES(?,?,?,?,?)`).bind(id,member.id,+admin,body,now).run();
    // One fresh alert per thread. A new ID keeps stale read receipts from
    // clearing later replies. Leave all report text out of the inbox.
    db.prepare(`INSERT OR REPLACE INTO forum_notifications(recipient_id,actor_id,kind,post_id,created_at,reason)
      SELECT m.id,?,'arena-report',?,?,? FROM forum_members m JOIN auth_accounts a ON a.id=m.user_id
      WHERE m.id!=? AND m.banned=0 AND ${admin ? 'm.id=?' : "a.role='admin'"}`)
      .bind(member.id,id,new Date(now).toISOString(),admin ? 'report-update' : 'report-reply',
        member.id,...(admin ? [row.reporter_id] : [])).run();
    return readThread(db,row);
  });
}

export async function arenaReportsRequest(request, env) {
  const {pathname,searchParams} = new URL(request.url);
  try {
    const admin = pathname === '/api/admin/arena-reports', post = request.method === 'POST';
    if ((!admin && pathname !== '/api/arena-reports') || (!post && request.method !== 'GET'))
      return reply({error:'Method not allowed.'},405);
    const db = env.DB, data = post ? await readSubmission(request) : null;
    const user = await readSession(request,env);
    if (admin && !isAdminUser(user)) throw new IssueError('Administrator access required.',user ? 403 : 401);
    const id = parameter(searchParams,'id');
    const member = user ? await ensureMember(db,user,env) : null;
    if (post && !admin && !id) return saveReport(db,user,member,data);
    if (!member) throw new IssueError('Sign in to access your reports.',401);
    const viewer = {admin,member};
    if (post) {
      check(id);
      await limitForumWrites(db,user.id,'arena-report-comments',20,60);
      return reply({thread:addComment(db,viewer,id,data)},201);
    }
    const before = parameter(searchParams,'before') ?? Number.MAX_SAFE_INTEGER;
    if (!id) return readReports(db,viewer,before);
    const row = findReport(db,viewer,id);
    const {details,reporter_id,...report} = row;
    return reply({report:admin ? {...report,...JSON.parse(details)} : report, thread:readThread(db,row,before)});
  } catch (error) {
    if (error instanceof IssueError) return reply({error:error.message},error.status);
    return reply({error:'Arena reports are temporarily unavailable. Please try again.'},503);
  }
}

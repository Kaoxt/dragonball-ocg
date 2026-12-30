import {catalog} from '../../public/cards/catalog.js';
import {IssueError} from './issues.js';
import {recordFollows} from './forum-follows.js';

// Remember the seeded subforum by ID across administrator renames. Never
// substitute the parent forum, Announcements, or another same-named board.
export const issueForum = '(SELECT issue_category_id FROM forum_settings WHERE id=1)';
export const visibleIssueForum = `(SELECT c.id FROM forum_categories c JOIN forum_categories parent ON parent.id=c.parent_id
  WHERE c.id=${issueForum} AND c.archived=0 AND parent.archived=0)`;
export const issueCategoryFlag = 'CASE WHEN c.id=' + issueForum + ' THEN 1 ELSE 0 END AS is_issue_forum';
export const issueStatus = `CASE WHEN t.category_id=${issueForum}
  THEN COALESCE((SELECT status FROM forum_issue_status WHERE topic_id=t.id),'open') END`;

export const validIssueStatus = status => ['open','in_progress','fixed','closed'].includes(status);
export function setIssueStatus(db, topicId, status) {
  if (!validIssueStatus(status))
    throw new IssueError('Choose a valid issue status.');
  const result = db.prepare(`INSERT INTO forum_issue_status(topic_id,status)
    SELECT id,? FROM forum_topics WHERE id=? AND category_id=${issueForum}
    ON CONFLICT(topic_id) DO UPDATE SET status=excluded.status`).bind(status,topicId).run();
  if (!result.meta.changes) throw new IssueError('Issue not found.',404);
  return {ok:true, topicId, issueStatus:status};
}

function reopenAccess(db, topicId, memberId) {
  return db.prepare(`SELECT t.locked, s.posting_open,
      (SELECT COUNT(*) FROM forum_replies WHERE member_id=? AND created_at>?)>=50 AS at_limit
    FROM forum_topics t JOIN forum_settings s ON s.id=1
    WHERE t.id=? AND t.hidden=0 AND t.category_id=${visibleIssueForum}`)
    .bind(memberId,new Date(Date.now()-86400000).toISOString(),topicId).first();
}

export function canReopenIssue(db, topic, memberId) {
  if (!['fixed','closed'].includes(topic.issue_status)) return false;
  const access = reopenAccess(db,topic.id,memberId);
  return !!access && !access.locked && !!access.posting_open && !access.at_limit;
}

// Recheck permission and transition status together. Reopening never changes
// a moderator's topic lock or grants access to a linked private report.
export function reopenIssue(db, topicId, memberId) {
  return db.transaction(() => {
    const access = reopenAccess(db,topicId,memberId);
    if (!access) throw new IssueError('Issue not found.',404);
    if (access.locked) throw new IssueError('This discussion is locked.',409);
    if (!access.posting_open) throw new IssueError('The forum is temporarily read-only.',409);
    if (access.at_limit) throw new IssueError('You reached the limit of 50 replies per day.',429);
    if (!db.prepare('SELECT 1 FROM forum_members WHERE id=? AND banned=0').bind(memberId).first())
      throw new IssueError('Posting is disabled for this account.',403);
    const result = db.prepare(`UPDATE forum_issue_status SET status='open'
      WHERE topic_id=? AND status IN ('fixed','closed')`).bind(topicId).run();
    if (!result.meta.changes) throw new IssueError('Only fixed or closed issues can be reopened.',409);
    return {ok:true, topicId, issueStatus:'open'};
  });
}

const formats = new Map([['expanded','Expanded'],['z','Z Focused'],['gt','GT Focused'],['legacy','Legacy']]);
const phases = new Set(['Draw','Planning','Power Up','Declare','Combat','Attack','Defense','Discard','Rejuvenation']);
const normalize = text => ' ' + text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim() + ' ';
let titles;
function reportedCard(comment) {
  // Use complete, distinctive printed titles, never fragments taken from the
  // reporter's message. Single-word matches are too often ordinary prose.
  titles ??= Array.from(new Set(catalog.map(card=>card.name)))
    .filter(name => name.length >= 8 && name.includes(' '))
    .sort((a,b) => b.length-a.length)
    .map(name => ({name,key:normalize(name)}));
  const text = normalize(comment);
  return titles.find(card => text.includes(card.key))?.name;
}
const symptoms = [
  [/^(?=[\s\S]*\bzoom\w*)(?=[\s\S]*\b(?:select|confirm|ok\b|choose|picker|submit|button))/i,
    'Zoomed card picker hides confirmation', 'The card picker appears zoomed in. The player cannot reach the confirmation button to finish choosing cards.'],
  [/\b(zoom|enlarge|preview|magnify|inspect)\w*\b/i, 'Card preview and selection', 'A player reported trouble viewing a card while choosing cards.'],
  [/\b(confirm|confirmation|deselect|select|selection|choose|choosing|click|tap|drag)\w*\b/i, 'Card selection and confirmation', 'A player reported trouble selecting cards or confirming a choice.'],
  [/\b(freeze|froze|frozen|stuck|lock|hang|unresponsive|stall)\w*\b/i, 'Game stopped responding', 'A player reported being unable to continue a game.'],
  [/\b(shuffle|rearrange|reorder|draw|drew)\w*\b/i, 'Drawing and shuffling', 'A player reported an issue with drawing or ordering cards.'],
  [/\b(endurance|damage|banish|prevent)\w*\b/i, 'Damage resolution', 'A player reported a problem resolving damage or prevention.'],
  [/\b(power|effect|drill|mastery|sensei|trigger|rule|resolve|activate)\w*\b/i, 'Card effects and rules', 'A player reported an issue with a card effect or rule.'],
  [/\b(disconnect|connect|rejoin|reconnect)\w*\b/i, 'Connection and rejoining', 'A player reported a connection problem.']
];

// Never interpolate historical free text, names, private replies or attachments.
// Only the initial message explicitly submitted for publication may be copied.
function publicIssue(row, share, title) {
  const [, subject, description] = symptoms.find(([pattern]) => pattern.test(row.comment)) ||
    [null, 'Gameplay issue', 'A player reported a problem during a game.'];
  const card = reportedCard(row.comment);
  const phase = phases.has(row.phase) ? row.phase : '';
  const context = [
    row.mode === 'practice' ? 'Practice' : row.mode === 'multiplayer' ? 'Multiplayer' : '',
    formats.get(row.format),
    Number.isInteger(row.turn_number) && row.turn_number > 0 && row.turn_number <= 999 ? 'Turn ' + row.turn_number : '',
    phase
  ].filter(Boolean).join(' · ');
  return {
    title: share && title || [card || 'Arena',subject,phase].filter(Boolean).join(' · '),
    body: [share && row.comment || description, card && !share ? 'Card mentioned · ' + card : '', context]
      .filter(Boolean).join('\n\n')
  };
}

function issueBoard(db) {
  return db.prepare(`SELECT id FROM forum_categories WHERE id=${visibleIssueForum}
    AND read_only=0 AND (SELECT posting_open FROM forum_settings WHERE id=1)=1`).first();
}

const reportPublisher = 'publisher:arena-reports';

// The publisher can group duplicate reports. Only administrators get original
// submissions in the opening post. Never join the private conversation, player
// identity or match details, or copy the comment into the editable public body.
export function adminReportComments(db, topic) {
  if (!db.prepare('SELECT 1 FROM forum_members WHERE id=? AND user_id=?')
    .bind(topic.member_id,reportPublisher).first()) return [];
  return db.prepare(`SELECT r.id,r.comment FROM arena_report_topics link
    JOIN arena_reports r ON r.id=link.report_id WHERE link.topic_id=?
    ORDER BY r.id LIMIT 20`).bind(topic.id).all().results;
}

function siteMember(db) {
  const user = reportPublisher;
  db.prepare(`INSERT OR IGNORE INTO forum_members(id,user_id,author,avatar_url,avatar_color,created_at)
    VALUES(?,?,'Arena Reports','/assets/news/navigation-logo-456.webp','#ca1030',?)`)
    .bind(crypto.randomUUID(),user,new Date().toISOString()).run();
  return db.prepare('SELECT id FROM forum_members WHERE user_id=? AND banned=0').bind(user).first();
}

function insertIssue(db, board, author, row, share=false, title='', historical=false) {
  const issue = publicIssue(row,share,title);
  if (historical) issue.title += ' · Report #' + row.id;
  const timestamp = new Date(row.created_at).toISOString();
  const result = db.prepare(`INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at)
    VALUES(?,?,?,?,?,?)`).bind(author.id,board.id,issue.title,issue.body,timestamp,timestamp).run();
  return result.meta.last_row_id;
}

// The mapping is also a durable receipt. A deleted topic leaves a NULL link,
// so re-opening the database cannot undo moderation or bypass posting limits.
function link(db, id, topicId) {
  db.prepare('INSERT INTO arena_report_topics(report_id,topic_id) VALUES(?,?)').bind(id,topicId).run();
}

export function arenaIssueSchema(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS arena_report_topics (
    report_id INTEGER PRIMARY KEY REFERENCES arena_reports(id) ON DELETE CASCADE,
    topic_id INTEGER REFERENCES forum_topics(id) ON DELETE SET NULL
  )`).run();
  db.prepare('CREATE INDEX IF NOT EXISTS arena_report_topic ON arena_report_topics(topic_id)').run();
  try {
    db.transaction(() => {
      const board = issueBoard(db);
      if (!board) return;
      const reports = db.prepare(`SELECT id,created_at,mode,format,turn_number,phase,comment FROM arena_reports r
        WHERE NOT EXISTS (SELECT 1 FROM arena_report_topics WHERE report_id=r.id) ORDER BY id`).iterate();
      let author;
      for (const row of reports) {
        author ??= siteMember(db);
        if (!author) return;
        link(db,row.id,insertIssue(db,board,author,row,false,'',true));
      }
    });
  } catch {
    // Retry on startup without preventing private reports or unrelated forums from loading.
    console.error('Arena issue import rolled back.');
  }
}

export function publishArenaIssue(db, row, member, consent, title) {
  return db.transaction(() => {
    const board = issueBoard(db);
    const share = !!member && consent;
    const author = board && !member?.banned ? (share ? member : siteMember(db)) : null;
    let topicId = null, published = false;
    if (author) {
      // Respect the forum's daily topic budget, including ordinary topics.
      // Anonymous users can never supply the title, body or identity. Reuse
      // an identical public issue after reaching the shared daily budget.
      const since = new Date(Date.now()-86400000).toISOString();
      const count = db.prepare('SELECT COUNT(*) AS n FROM forum_topics WHERE member_id=? AND created_at>?')
        .bind(author.id,since).first().n;
      if (count < 10) {
        topicId = insertIssue(db,board,author,row,share,title);
        // Notify only for this newly created public topic. An anonymous
        // summary uses the site's identity even in a follower's inbox.
        recordFollows(db,'topic',topicId,author.id,topicId,new Date(row.created_at).toISOString(),member?.id);
        published = share;
      } else if (!share) {
        const issue = publicIssue(row,false);
        topicId = db.prepare(`SELECT id FROM forum_topics WHERE category_id=? AND member_id=? AND hidden=0
          AND created_at>? AND title=? AND body=? ORDER BY id DESC LIMIT 1`)
          .bind(board.id,author.id,since,issue.title,issue.body).first()?.id ?? null;
      }
    }
    link(db,row.id,topicId);
    return {topicId,publicReport:published};
  });
}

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
export function setIssueStatus(db, topicId, status, admin) {
  if (!validIssueStatus(status))
    throw new IssueError('Choose a valid issue status.');
  const result = db.prepare(`INSERT INTO forum_issue_status(topic_id,status)
    SELECT id,? FROM forum_topics WHERE id=? AND category_id=${issueForum} ${admin ? '' : 'AND hidden=0'}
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

// Keep the previous generated text for exact comparisons during migration.
const privatePlaceholder = 'The player sent the details to the Arena team privately. If you encountered this issue, please reply with the action you took and what happened next.';

// Only choose complete, prewritten descriptions. Never interpolate a fragment
// of a private message, including a name, credential, error message or URL.
function gameplayProblem(comment) {
  const text = normalize(comment);
  const finished = /\b(?:game|match) (?:is |has )?(?:over|ends?|ended|finishes|finished)\b|\b(?:after|following) (?:a |the )?(?:win|loss|victory|defeat|concession)\b/.test(text);
  const restart = /\b(?:reset|restart|rematch|play again|(?:new|another) (?:game|match))\b/.test(text);
  if (restart && finished) return {
    title:'Unable to start a new game after a match ends',
    description:'After a match ends, the player cannot reset the Arena to start a new game.'
  };
  if (/\b(?:computer|cpu|opponent|bot) (?:doesnt|wont|cannot|cant|will not|does not) (?:act|move|respond|play|pass|take (?:its |their )?turn)\b/.test(text)) return {
    title:'The opponent’s turn does not advance',
    description:'Play stops on the opponent’s turn. The player is waiting for the next action and cannot continue the match.'
  };
  if (/\b(?:cant|cannot|unable to|couldnt|wont let me) (?:end|finish) (?:the |my )?(?:turn|combat)\b/.test(text)) return {
    title:'Unable to finish combat or end the turn',
    description:'The player cannot advance to the next step after trying to end combat or finish the turn.'
  };
  if (/\b(?:cant|cannot|unable to|couldnt|wont let me) (?:join|enter|connect to) (?:a |the |my )?(?:room|table|match|game)\b/.test(text)) return {
    title:'Unable to join an Arena game',
    description:'The player tried to join a game but could not enter the Arena table.'
  };
}

function anonymousDescription(row, card, fallback) {
  if (!row.comment.trim()) return 'No description was submitted with this report.';
  const text = normalize(row.comment);
  const mentions = pattern => pattern.test(text);
  if (mentions(/\bzoom\w*/) && mentions(/\b(ok|confirm\w*|button)\b/)) {
    const workaround = mentions(/\b(reload\w*|refresh\w*)( (the )?page)? (fixes|fixed|works|solves)\b/);
    return 'The card picker appears zoomed in. The player cannot reach the confirmation button to finish choosing cards.'
      + (workaround ? ' Reloading the page temporarily restores the controls.' : '');
  }
  if (mentions(/\bresolve for (the )?computer\b/) && mentions(/\bno blocks?\b/) && mentions(/\bdamage\b/))
    return 'The computer has no block available. After the player clicks “Resolve for computer”, the attack does not deal the expected damage.';
  if (row.format === 'z' && row.phase === 'Draw')
    return 'A player reported a problem in the Focused Z draw step. The active player should draw three cards directly, without reordering the top six as in Expanded.';
  if (mentions(/\b(cant|cannot|unable to|wont let me|couldnt) (click|press|tap|reach) (the )?(ok|confirm|submit)\b/))
    return 'The player cannot use the confirmation button to complete the action.';
  if (mentions(/\b(cant|cannot|unable to|wont let me|couldnt) (select|choose|target|pick)\b/))
    return 'The game will not let the player choose a target' + (mentions(/\bdeck\b/) ? ' from the deck.' : '.');
  if (mentions(/\b(no damage|doesnt (do|deal) (any )?damage|damage (isnt|wasnt|not) (applied|dealt))\b/))
    return 'The player expected the attack to deal damage, but no damage was applied.';
  if (mentions(/\b(anger|level(s|ing)? up|level down|lower\w* (the )?level|levell?ing)\b/))
    return 'The player reported a problem with anger or a change in personality level.';
  if (mentions(/\b(block\w*|stops? (a |an |the )?(energy |physical )?attack|defend\w*)\b/))
    return 'The player reported a problem with blocking an attack.';
  if (mentions(/\b(discard\w*|rejuvenat\w*)\b/))
    return 'The player reported a problem moving cards to or from the discard pile.';
  if (mentions(/\b(pass|passing|end combat|end turn|end the turn|ending combat)\b/))
    return 'The player reported trouble passing priority or ending the current phase.';
  if (fallback === 'A player reported a problem during a game.') {
    if (card) return 'The player reported a problem with how ' + card + ' works in the Arena.';
    return privatePlaceholder;
  }
  return fallback;
}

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
  const body = (message, reference='') => [message, card && !share ? 'Card mentioned · ' + card : '', reference, context]
    .filter(Boolean).join('\n\n');
  // Include rules as a reference only when the card name identifies one printing.
  const matches = card && !share ? catalog.filter(c=>c.name===card) : [];
  const rules = matches.length===1 && matches[0].rules;
  const reference = rules && 'Card text · ' + rules;
  const originalTitle = [card || 'Arena',subject,phase].filter(Boolean).join(' · ');
  const previous = anonymousDescription(row,card,description);
  const problem = !share && gameplayProblem(row.comment);
  const summary = previous === privatePlaceholder
    ? 'A player reported a problem ' + (phase ? 'during the ' + phase + ' step.' : 'in the Arena.')
      + ' If you saw the same issue, please reply with the steps you took, what you expected and what happened.'
    : previous;
  return {
    title: share && title || problem?.title || originalTitle,
    body: body(share && row.comment || problem?.description || summary,reference),
    originalTitle,
    previousSummary: body(previous,reference),
    originalSummary: body(description)
  };
}

function issueBoard(db) {
  return db.prepare(`SELECT id FROM forum_categories WHERE id=${visibleIssueForum}
    AND read_only=0 AND (SELECT posting_open FROM forum_settings WHERE id=1)=1`).first();
}

const reportPublisher = 'publisher:arena-reports';

// Both prior generators are in circulation. Only replace exact publisher
// output, preserving historical numbers, moderation, timestamps and follows.
function refreshSummaries(db, board) {
  const key = 'arena-public-descriptions-v2';
  if (db.prepare('SELECT 1 FROM auth_settings WHERE key=?').bind(key).first()) return;
  const reports = db.prepare(`SELECT t.id AS topic_id, t.title, t.body, r.id, r.comment, r.mode, r.format, r.turn_number, r.phase
    FROM forum_topics t JOIN forum_members m ON m.id=t.member_id
    JOIN arena_reports r ON r.id=(SELECT MIN(report_id) FROM arena_report_topics WHERE topic_id=t.id)
    WHERE t.category_id=? AND m.user_id=? AND t.edited_at IS NULL AND t.hidden=0`).bind(board.id,reportPublisher).all();
  for (const report of reports.results) {
    const issue = publicIssue(report,false);
    const suffix = report.title === issue.originalTitle ? '' : ' · Report #' + report.id;
    if (report.title !== issue.originalTitle + suffix ||
        (report.body !== issue.originalSummary && report.body !== issue.previousSummary)) continue;
    const title = issue.title + suffix;
    if (title !== report.title || issue.body !== report.body)
      db.prepare('UPDATE forum_topics SET title=?,body=? WHERE id=?').bind(title,issue.body,report.topic_id).run();
  }
  db.prepare("INSERT INTO auth_settings(key,value) VALUES(?,'complete')").bind(key).run();
}

// A shared issue may refer to reports from different players. Use authenticated
// membership, never the topic author or a display name, to find a player's own
// links. The reports API checks access again before returning any details.
export function issueReportIds(db, topic, admin, memberId) {
  if (topic.hidden || (!admin && !memberId)) return [];
  // A forum-only issue can predate the first Arena report on this database.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='arena_report_topics'").first()) return [];
  const rows = db.prepare(`SELECT link.report_id FROM arena_report_topics link
    JOIN arena_reports r ON r.id=link.report_id
    WHERE link.topic_id=? AND ?=${visibleIssueForum} ${admin ? '' : 'AND r.reporter_id=?'}
    ORDER BY link.report_id`)
    .bind(topic.id,topic.category_id,...(admin ? [] : [memberId])).all().results;
  return rows.map(row => row.report_id);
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
      refreshSummaries(db,board);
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

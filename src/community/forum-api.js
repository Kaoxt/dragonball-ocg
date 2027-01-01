import {notificationPreferences,automaticFollows} from './notification-preferences.js';
import {notificationEmailStatus,verifyNotificationEmail} from './notification-email.js';
import {revisitNotifications} from './notification-mail.js';
import {followPreferences, followState, followerPage, updateFollow, recordFollows, deliverDigests} from './forum-follows.js';
import {canReopenIssue, issueCategoryFlag, issueReportIds, issueStatus, reopenIssue, setIssueStatus, validIssueStatus} from './arena-issues.js';
import { discussion, discussionEdits, addDeckFormats } from './deck-discussions.js';
import { adminMembers, forumPermissions, memberGroup, moderatorCount, updateForumMember } from './forum-permissions.js';
import { reportPage, reportPost, unreadReports, readReport } from './forum-reports.js';
import { unreadMessages, messageMembers, messageView, sendMessage, markMessagesRead, messageOptions, messageBulk, messageFolder, messageAvailability } from './forum-messages.js';
import { recordTopicView } from './topic-views.js';
import { postReactions, reactionPage, setReaction, memberFollowers, setMemberFollow, visibleSolution, setSolution } from './forum-social.js';
import { profileVisitors, updateProfileVisits } from './profile-visits.js';
import { ANNOUNCEMENTS_ID, importLegacyNews } from './forum-news.js';
import { NEWS_CATEGORIES } from '../../public/forum/format.js';
import { ranks } from '../../public/forum/ranks.js';
import { preparePost, mentionInsert, syncMentionVisibility, notifications, unreadNotifications } from './forum-mentions.js';
import { limitForumWrites, forumHandle, forumInput, releaseUrl, IssueError, textField, id, page, requireAdmin, memberSelect, memberJoin, counts, selfMember, ensureMember, mayPost, validCategory } from './forum.js';
import { markForumRead, markTopicRead, topicUnreadSql } from './forum-reads.js';
import { advancedSearch } from './forum-search.js';
import { previousLogin } from './session.js';
import { memberOnline } from './arena-chat.js';
const deckLink=(db,topicId)=>db.prepare('SELECT listed,body_override FROM deck_discussions WHERE topic_id=?').bind(topicId).first();
function canPinLock(topic, linked) {
  return !!topic && !topic.hidden && topic.category_id!==ANNOUNCEMENTS_ID && (!linked || !!linked.listed && topic.category_id===2);
}
function canEdit(post,member,admin,staff,deck,parent=null) {
  if(member?.banned || (deck && !deck.listed))return false;
  if(admin)return true;
  if(!member || post.hidden || parent?.hidden || (!parent && post.category_id===ANNOUNCEMENTS_ID))return false;
  if(staff)return true;
  return (!deck || !!parent) && member.id===post.member_id && Date.now()-Date.parse(post.created_at)<86400000;
}
function newsCategory(value) {
  if (typeof value !== 'string' || !Object.hasOwn(NEWS_CATEGORIES,value)) throw new IssueError('Choose a valid news category.');
  return value;
}
function categoryForPost(value, categoryId, admin, previous) {
  if (value === undefined) return categoryId === ANNOUNCEMENTS_ID ? previous ?? 'site-updates' : null;
  requireAdmin(admin);
  if (categoryId !== ANNOUNCEMENTS_ID) throw new IssueError('News categories are only available for Announcements.');
  return newsCategory(value);
}
const protectCategory=c=>({...c,read_only:c.id===ANNOUNCEMENTS_ID?1:c.read_only});
const categories = async db => (await db.prepare(`SELECT c.*,${issueCategoryFlag} FROM forum_categories c ORDER BY position,id`).all()).results.map(protectCategory);
const sections = async db => (await db.prepare('SELECT * FROM forum_sections ORDER BY position,id').all()).results;
const overviewFields = `
 (SELECT COUNT(*) FROM forum_topics t WHERE t.category_id=c.id AND t.hidden=0) AS topic_count,
 (SELECT COUNT(*) FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id WHERE t.category_id=c.id AND t.hidden=0 AND r.hidden=0) AS reply_count,
 (SELECT t.id FROM forum_topics t WHERE t.category_id=c.id AND t.hidden=0 ORDER BY t.updated_at DESC,t.id DESC LIMIT 1) AS latest_id,
 (SELECT t.title FROM forum_topics t WHERE t.category_id=c.id AND t.hidden=0 ORDER BY t.updated_at DESC,t.id DESC LIMIT 1) AS latest_title,
 (SELECT t.updated_at FROM forum_topics t WHERE t.category_id=c.id AND t.hidden=0 ORDER BY t.updated_at DESC,t.id DESC LIMIT 1) AS latest_at`;
const unreadSql=`(SELECT COUNT(*) FROM forum_replies ur WHERE ur.topic_id=t.id AND ur.hidden=0 AND ur.id>f.last_read_reply AND ur.member_id!=f.member_id)`;
const latestReply = `(SELECT lr.id FROM forum_replies lr WHERE lr.topic_id=t.id AND lr.hidden=0 ORDER BY lr.id DESC LIMIT 1)`;
const latestPostedAt = 'COALESCE(last_reply.created_at,t.created_at)';
const replyCount = '(SELECT COUNT(*) FROM forum_replies r WHERE r.topic_id=t.id AND r.hidden=0)';
const latestFields = `lm.id AS latest_member_id,COALESCE(NULLIF(lp.display_name,''),lm.author) AS latest_author,COALESCE(CASE WHEN la.url!='' THEN la.url WHEN la.id IS NOT NULL THEN '/api/avatars/'||la.id END,lm.avatar_url) AS latest_avatar_url,lm.avatar_color AS latest_avatar_color,${latestPostedAt} AS latest_posted_at,last_reply.id AS latest_reply_id`;
const lastReplyJoin = `LEFT JOIN forum_replies last_reply ON last_reply.id=${latestReply}`;
const latestJoins = `${lastReplyJoin} JOIN forum_members lm ON lm.id=COALESCE(last_reply.member_id,t.member_id) LEFT JOIN account_preferences lp ON lp.user_id=lm.user_id LEFT JOIN account_avatars la ON la.user_id=lm.user_id`;
const memberLikes = counts.slice(counts.indexOf('(SELECT COUNT(*) FROM forum_likes'));
// Keep the internal editor ID off all responses. Lists omit names from edit notes.
const topicFieldsFrom = `t.id,t.category_id,t.title,t.body,t.github_release_url,t.pinned,t.locked,t.hidden,
  t.created_at,t.updated_at,t.news_category,t.view_count,t.edited_at,t.edit_hidden,${issueStatus} AS issue_status,${memberLikes},${latestFields},c.name AS category_name,${memberSelect},((SELECT COUNT(*) FROM forum_topics ft WHERE ft.member_id=m.id AND ft.hidden=0)+(SELECT COUNT(*) FROM forum_replies fr JOIN forum_topics ft ON ft.id=fr.topic_id WHERE fr.member_id=m.id AND fr.hidden=0 AND ft.hidden=0)) AS post_count,${replyCount} AS reply_count FROM forum_topics t JOIN forum_categories c ON c.id=t.category_id ${memberJoin} ${latestJoins}`;
const topicSelect = `SELECT ${topicFieldsFrom}`;
function editedBy(topic=false){
  const visible='t.edit_hidden=0'+(topic?' AND t.category_id!='+ANNOUNCEMENTS_ID:'');
  return `CASE WHEN ${visible} AND t.edited_at IS NOT NULL THEN (
    SELECT COALESCE(NULLIF(ep.display_name,''),editor.author)
    FROM forum_members editor LEFT JOIN account_preferences ep ON ep.user_id=editor.user_id
    WHERE editor.id=t.editor_id AND editor.banned=0
  ) END AS edited_by`;
}
// Use the same read positions as the topic list. Guests get the News
// seven-day window, measured from visible posts rather than moderation updates.
async function categoryOverview(db,session,me,parentId=null){
  const now=Date.now();
  const values=session?[session.id,me?.id||'']:[new Date(now-7*86400000).toISOString(),new Date(now).toISOString()];
  const activity=`EXISTS (SELECT 1 FROM forum_topics t ${session?'':lastReplyJoin}
    WHERE t.category_id=c.id AND t.hidden=0 AND ${session?topicUnreadSql:`${latestPostedAt}>? AND ${latestPostedAt}<=?`})`;
  // Topic lists show only their subforums, but still need every category
  // name for navigation. Skip counts and unrelated activity checks there.
  const fields=parentId?`CASE WHEN c.parent_id=? THEN ${activity} ELSE 0 END`:`${overviewFields}, ${activity}`;
  if(parentId)values.unshift(parentId);
  const rows=await db.prepare(`SELECT c.*, ${issueCategoryFlag}, ${fields} AS has_new FROM forum_categories c ORDER BY c.position,c.id`).bind(...values).all();
  return rows.results.map(protectCategory);
}
function paginate(total,current,pageSize=25){
  const totalPages=Math.max(1,Math.ceil(total/pageSize)),selected=Math.min(current,totalPages);
  return {total,totalPages,page:selected,pageSize,hasMore:selected<totalPages};
}
const topicPages=async(db,from,values,current)=>{
  const {total}=await db.prepare(`SELECT COUNT(*) AS total ${from}`).bind(...values).first();
  return paginate(total,current);
};

// Ranks and activity use the same public posts, even for staff and the author.
const solutionPosts = `SELECT 'reply' AS kind,r.id AS id,r.topic_id,r.created_at AS created_at
  FROM forum_replies r JOIN forum_solutions s ON s.reply_id=r.id JOIN forum_topics t ON t.id=r.topic_id
  WHERE r.member_id=? AND r.hidden=0 AND t.hidden=0`;
function memberPostSources(content){
  const sources=[];
  if(content==='solutions')return [solutionPosts];
  if(content!=='replies')sources.push(`SELECT 'topic' AS kind,id,id AS topic_id,created_at
    FROM forum_topics WHERE member_id=? AND hidden=0`);
  if(content!=='topics')sources.push(`SELECT 'reply' AS kind,r.id AS id,r.topic_id,r.created_at AS created_at
    FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id
    WHERE r.member_id=? AND r.hidden=0 AND t.hidden=0`);
  return sources;
}

function memberRankDates(db,member){
  const total=member.topic_count+member.reply_count;
  const milestones=ranks.map(rank=>rank.posts).filter(posts=>posts>0&&posts<=total);
  if(!milestones.length)return [member.created_at];
  // Only the first posts through the last earned rank need numbering.
  const sources=memberPostSources();
  const earned=db.prepare(`WITH posts AS (
    ${sources.join(' UNION ALL ')} ORDER BY created_at LIMIT ?
  ), numbered AS (
    SELECT created_at,ROW_NUMBER() OVER (ORDER BY created_at) AS n FROM posts
  )
  SELECT created_at FROM numbered WHERE n IN (SELECT value FROM json_each(?)) ORDER BY n`)
    .bind(...sources.map(()=>member.member_id),milestones.at(-1),JSON.stringify(milestones)).all().results;
  return [member.created_at,...earned.map(row=>row.created_at)];
}

// Page the visible IDs before loading bodies, topic metadata and reactions.
async function memberActivity(db,memberId,content,{page,pageSize}){
  const sources=memberPostSources(content);
  return (await db.prepare(`WITH posts AS (
    ${sources.join(' UNION ALL ')}
    ORDER BY created_at DESC,kind,id DESC LIMIT ? OFFSET ?
  )
  SELECT posts.*,t.title,t.category_id,c.name AS category_name,
    COALESCE(NULLIF(p.display_name,''),m.author) AS topic_author,
    CASE WHEN posts.kind='topic' THEN t.body ELSE r.body END AS body,
    ${replyCount} AS reply_count,
    (SELECT COUNT(*) FROM forum_likes l WHERE l.kind=posts.kind AND l.post_id=posts.id) AS like_count
  FROM posts JOIN forum_topics t ON t.id=posts.topic_id
  JOIN forum_categories c ON c.id=t.category_id
  JOIN forum_members m ON m.id=t.member_id
  LEFT JOIN account_preferences p ON p.user_id=m.user_id
  LEFT JOIN forum_replies r ON posts.kind='reply' AND r.id=posts.id
  ORDER BY posts.created_at DESC,posts.kind,posts.id DESC`)
    .bind(...sources.map(()=>memberId),pageSize,(page-1)*pageSize).all()).results;
}

async function memberPage(db,visitors,q,current){
  const content=q.get('content');
  if(content!==null&&!['recent','all','topics','replies','solutions','ranks'].includes(content))throw new IssueError('Invalid activity filter.');
  const member=await db.prepare(`SELECT ${memberSelect},m.about,m.created_at,${counts},${memberGroup},
    COALESCE((SELECT '/api/covers/'||id FROM forum_covers WHERE member_id=m.id),'') AS cover_url,
    (SELECT MAX(posted) FROM (
      SELECT MAX(ft.created_at) AS posted FROM forum_topics ft WHERE ft.member_id=m.id AND ft.hidden=0
      UNION ALL SELECT MAX(fr.created_at) FROM forum_replies fr JOIN forum_topics ft ON ft.id=fr.topic_id
      WHERE fr.member_id=m.id AND fr.hidden=0 AND ft.hidden=0
    )) AS last_post_at
    FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id
    LEFT JOIN account_avatars a ON a.user_id=m.user_id WHERE m.id=?`).bind(q.get('id')||'').first();
  if(!member)throw new IssueError('Member not found.',404);
  member.solution_count=db.prepare(`SELECT COUNT(*) AS n FROM (${solutionPosts})`).bind(member.member_id).first('n');
  member.online=memberOnline(db,visitors,member.member_id);
  if(content==='ranks')return {member,rankDates:memberRankDates(db,member)};
  const total=content==='solutions'?member.solution_count:(content==='replies'?0:member.topic_count)+(content==='topics'?0:member.reply_count);
  const pagination=!content||content==='recent'?paginate(total,1,5):paginate(total,current,20);
  const activity=await memberActivity(db,member.member_id,content,pagination);
  if(content)return {member,activity,...pagination};
  // Older clients use the unfiltered member route for "Topics started".
  const legacy=paginate(member.topic_count,current);
  const topics=(await db.prepare(`${topicSelect} WHERE t.member_id=? AND t.hidden=0 ORDER BY t.id DESC LIMIT ? OFFSET ?`)
    .bind(member.member_id,legacy.pageSize,(legacy.page-1)*legacy.pageSize).all()).results;
  return {member,activity,topics,...legacy};
}
// Only these expressions and literal directions can enter ORDER BY. The
// latest visible post can differ from updated_at after moderating a reply.
const topicSorts={
  updated:latestPostedAt,title:'t.title COLLATE NOCASE',start:'t.created_at',
  views:'t.view_count',replies:replyCount,
  helpful:"(SELECT COUNT(*) FROM forum_likes l WHERE l.kind='topic' AND l.post_id=t.id)"
};
function lastReplyCutoff(q,lastLogin){
  const range=q.get('lastReply')||'any';
  if(range==='any')return null;
  if(range==='login'){
    if(!lastLogin)throw new IssueError('A previous sign-in is required for this filter.',401);
    return lastLogin;
  }
  if(range==='today'){
    const offset=Number(q.get('offset'))*60000;
    if(!Number.isInteger(offset)||Math.abs(offset)>14*3600000)throw new IssueError('Invalid time zone.');
    const day=new Date(Date.now()-offset);
    return new Date(day.setUTCHours(0,0,0,0)+offset).toISOString();
  }
  if(!['5','7','10','15','20','25','30','60','90'].includes(range))throw new IssueError('Invalid last reply range.');
  return new Date(Date.now()-Number(range)*86400000).toISOString();
}
function listQuery(q,session,me,admin,lastLogin){
  const sort=q.get('sort')||'updated',direction=q.get('direction')||(sort==='title'?'asc':'desc');
  if(!Object.hasOwn(topicSorts,sort)||!['asc','desc'].includes(direction))throw new IssueError('Invalid topic sort.');
  const order=direction==='asc'?'ASC':'DESC';
  const filters=[],values=[],member=me?.id||'';
  const advanced=q.get('advanced')==='1';
  if(q.get('moderation')==='1')requireAdmin(admin);
  if(advanced||q.get('moderation')!=='1')filters.push('t.hidden=0');
  if(q.get('category')){filters.push('t.category_id=?');values.push(id(q.get('category')));}
  if(q.has('issue')){
    if(!validIssueStatus(q.get('issue')))throw new IssueError('Invalid issue status.');
    filters.push(issueStatus+'=?');
    values.push(q.get('issue'));
  }
  const search=advanced?advancedSearch(q,replyCount,latestPostedAt):null;
  if(search){
    filters.push(...search.filters);
    values.push(...search.values);
  }else{
    const title=(q.get('q')||'').trim().slice(0,100);
    if(title){filters.push('instr(lower(t.title),lower(?))>0');values.push(title);}
  }
  const filter=q.get('filter')||'all';
  if(!session&&['mine','participated','followed','unread'].includes(filter))throw new IssueError('Sign in to use this filter.',401);
  switch(filter){
    case 'all':break;
    case 'mine':filters.push('t.member_id=?');values.push(member);break;
    case 'participated':
      filters.push('(t.member_id=? OR EXISTS (SELECT 1 FROM forum_replies r WHERE r.topic_id=t.id AND r.hidden=0 AND r.member_id=?))');
      values.push(member,member);break;
    case 'followed':
      filters.push(`(EXISTS (SELECT 1 FROM forum_follows f WHERE f.topic_id=t.id AND f.member_id=?)
        OR EXISTS (SELECT 1 FROM forum_category_follows f WHERE f.category_id=t.category_id AND f.member_id=?))`);
      values.push(member,member);break;
    case 'unanswered':
      filters.push('NOT EXISTS (SELECT 1 FROM forum_replies r WHERE r.topic_id=t.id AND r.hidden=0)');break;
    case 'unread':filters.push(topicUnreadSql);values.push(session.id,member);break;
    default:throw new IssueError('Invalid topic filter.');
  }
  const since=lastReplyCutoff(q,lastLogin);
  if(since){filters.push(latestPostedAt+'>=?');values.push(since);}
  const where=filters.length?'WHERE '+filters.join(' AND '):'';
  const needsLatest=since||search?.needsLatest;
  return {
    where,values,countJoin:needsLatest?lastReplyJoin:'',pageJoin:needsLatest||sort==='updated'?lastReplyJoin:'',
    advanced,post:search?.post,
    sortKey:topicSorts[sort],orderBy:`${advanced?'':'t.pinned DESC,'}sort_key ${order},t.id ${order}`
  };
}
function notificationSettings(env,member,userId,changes) {
  const status={
    ...notificationEmailStatus(env.DB,member?.id,userId),
    emailAvailable:env.MAIL_SEND_ENABLED==='true' && !!env.MAIL_OUTBOUND?.send,
    memberId:member?.id || null
  };
  return notificationPreferences(env.DB,member,status,changes);
}

export const onRequestGet = context => forumHandle(context,false,async({db,session,admin,reply})=>{
  const q=new URL(context.request.url).searchParams,view=q.get('view')||'list',current=page(q.get('page')),offset=(current-1)*20;
  if(view==='reactions')return reply(reactionPage(db,q.get('kind'),id(q.get('id')),q.get('reaction'),current));
  if(view==='followers')return reply(followerPage(db,q.get('scope'),id(q.get('id')),current,memberSelect,paginate));
  // Only the public news surfaces need to run the idempotent historical import.
  const isNews=['news','latestNews','newsTopic','newsLegacy'].includes(view);
  const legacyId=isNews?await importLegacyNews(db):null;
  const me=await selfMember(db,session);
  if(view==='notificationPreferences'){
    if(!session)throw new IssueError('Sign in to view notification preferences.',401);
    return reply(notificationSettings(context.env,me,session.id));
  }
  if(view==='followPreferences'){
    if(!session)throw new IssueError('Sign in to view notification preferences.',401);
    return reply(followPreferences(db,me));
  }
  if(view==='messageMembers'){
    if(!session)throw new IssueError('Sign in to find message recipients.',401);
    return reply(messageMembers(db,me,q.get('q')));
  }
  if(view==='messages'){if(!session)throw new IssueError('Sign in to view messages.',401);return reply(await messageView(db,me,q));}
  const permissions=forumPermissions(session,me),canReview=permissions.includes('reports');
  if(view==='reports'){
    if(!canReview)throw new IssueError('Staff access required.',403);
    return reply(await reportPage(db,session.id,q.has('before')?id(q.get('before')):null));
  }
  if(view==='alerts'){
    if(!session)throw new IssueError('Sign in to view alerts.',401);
    // A passive badge poll must not count as a visit for email throttling.
    if(context.request.headers.get('X-Notification-Visit')==='1')revisitNotifications(db,me);
    return reply({messages:await unreadMessages(db,me),notifications:(await unreadNotifications(db,me))+(canReview?await unreadReports(db,session.id):0)});
  }
  if(view==='mentionMembers'){
    if(!session)throw new IssueError('Sign in to mention a member.',401);
    const query=(q.get('q')||'').trim().slice(0,80);
    const members=(await db.prepare(`SELECT * FROM (
      SELECT ${memberSelect} FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id
      LEFT JOIN account_avatars a ON a.user_id=m.user_id WHERE m.banned=0
    ) WHERE instr(lower(author),lower(?))>0
    ORDER BY author=? COLLATE NOCASE DESC, instr(lower(author),lower(?))=1 DESC, lower(author),member_id LIMIT 8`)
      .bind(query,query,query).all()).results;
    return reply({members});
  }
  if(view==='notifications'){
    if(!session)throw new IssueError('Sign in to view your notifications.',401);
    if(q.get('summary')==='1')return reply({unreadCount:(await unreadNotifications(db,me))+(canReview?await unreadReports(db,session.id):0)});
    revisitNotifications(db,me);
    const inbox=await notifications(db,me,q.has('cursor')?id(q.get('cursor')):null);
    if(canReview){
      inbox.unreadReports=await unreadReports(db,session.id);
      inbox.unreadCount+=inbox.unreadReports;
    }
    return reply(inbox);
  }
  const common={...automaticFollows(db,me),authenticated:!!session,isAdmin:admin,myMemberId:me?.id||null,canPost:!!session&&(!me?.banned||admin),announcementsCategoryId:ANNOUNCEMENTS_ID,postingOpen:!!(await db.prepare('SELECT posting_open FROM forum_settings WHERE id=1').first()).posting_open,sections:await sections(db)};
  if(view==='news'||view==='latestNews'){
    const newsPageSize=5,limit=view==='latestNews'?1:newsPageSize+1;
    const filter=view==='news'&&q.has('newsCategory') ? [newsCategory(q.get('newsCategory'))] : [];
    const articles=(await db.prepare(`${topicSelect} WHERE t.category_id=? AND t.hidden=0
      ${filter.length?'AND t.news_category=?':''} ORDER BY t.created_at DESC,t.id DESC LIMIT ? OFFSET ?`)
      .bind(ANNOUNCEMENTS_ID,...filter,limit,view==='latestNews'?0:(current-1)*newsPageSize).all()).results;
    if(view==='latestNews')return reply({article:articles[0]?{id:articles[0].id,title:articles[0].title,created_at:articles[0].created_at}:null});
    return reply({...common,categories:await categories(db),articles:articles.slice(0,newsPageSize),hasMore:articles.length>newsPageSize,page:current});
  }
  if(view==='section'){
    const section=common.sections.find(s=>s.id===id(q.get('id')));
    if(!section)throw new IssueError('Section not found.',404);
    return reply({...common,section,categories:(await categoryOverview(db,session,me)).filter(c=>c.section_id===section.id)});
  }
  if(view==='categories'){
    const stats=await db.prepare(`SELECT (SELECT COUNT(*) FROM forum_members) AS members,(SELECT COUNT(*) FROM forum_topics WHERE hidden=0) AS topics,((SELECT COUNT(*) FROM forum_topics WHERE hidden=0)+(SELECT COUNT(*) FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id WHERE r.hidden=0 AND t.hidden=0)) AS posts`).first();
    const newestMember=await db.prepare(`SELECT ${memberSelect},m.created_at FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id LEFT JOIN account_avatars a ON a.user_id=m.user_id WHERE m.banned=0 ORDER BY m.created_at DESC,m.rowid DESC LIMIT 1`).first();
    return reply({...common,categories:await categoryOverview(db,session,me),stats,newestMember});
  }
  if(view==='self'){const stats=me?await db.prepare(`SELECT ${counts} FROM forum_members m WHERE m.id=?`).bind(me.id).first():{topic_count:0,reply_count:0,likes_received:0};const follows=me?await db.prepare(`SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN ${unreadSql}>0 THEN 1 ELSE 0 END),0) AS unread FROM forum_topics t LEFT JOIN forum_follows f ON f.topic_id=t.id AND f.member_id=? LEFT JOIN forum_category_follows cf ON cf.category_id=t.category_id AND cf.member_id=? WHERE (f.member_id IS NOT NULL OR cf.member_id IS NOT NULL) AND t.hidden=0`).bind(me.id,me.id).first():{total:0,unread:0};return reply({...common,about:me?.about||'',stats,follows});}
  if(view==='member'){
    const profile=await memberPage(db,context.visitors,q,current);
    Object.assign(profile.member,memberFollowers(db,profile.member.member_id,me));
    return reply({...common,...profile,...profileVisitors(db,me,profile.member.member_id,memberSelect)});
  }
  if(view==='topic'||view==='newsTopic'||view==='newsLegacy'){
    const topic=await db.prepare(`SELECT ${memberGroup},${editedBy(true)},${topicFieldsFrom} WHERE t.id=? ${admin?'':'AND t.hidden=0'} ${isNews?'AND t.category_id='+ANNOUNCEMENTS_ID:''}`).bind(view==='newsLegacy'?legacyId:id(q.get('id'))).first();
    if(!topic)throw new IssueError('Discussion not found.',404);
    // Issue status tracks resolution, independently of discussion permissions.
    if(topic.issue_status){
      topic.can_reply=common.canPost&&!topic.hidden&&(admin||(common.postingOpen&&!topic.locked));
      topic.can_reopen=topic.can_reply&&!admin&&canReopenIssue(db,topic,me?.id||'');
      if(view==='topic'&&!q.has('after')){
        const ids=issueReportIds(db,topic,admin,me?.id);
        if(ids.length)topic[admin?'admin_report_ids':'my_report_ids']=ids;
      }
    }
    const linked=deckLink(db,topic.id);
    const staff=permissions.includes('edit');
    topic.can_manage_topics=admin || (permissions.includes('topics') && canPinLock(topic,linked));
    topic.can_manage_issues=!!topic.issue_status && (admin || permissions.includes('issues'));
    if(linked)topic.deck_body_override=linked.body_override;
    if(linked&&!q.has('after'))topic.deck=discussion(db,{topic:topic.id});
    if(!topic.hidden&&!q.has('after'))topic.view_count=recordTopicView(db,context.request,session,topic.id);
    const after=q.get('reply')?id(q.get('reply'))-1:Math.max(0,Number(q.get('after'))||0);
    const rows=(await db.prepare(`SELECT t.id,t.body,t.created_at,t.edited_at,t.edit_hidden,${editedBy()},t.hidden,${memberSelect},${memberGroup},${memberLikes},((SELECT COUNT(*) FROM forum_topics ft WHERE ft.member_id=m.id AND ft.hidden=0)+(SELECT COUNT(*) FROM forum_replies fr JOIN forum_topics ft ON ft.id=fr.topic_id WHERE fr.member_id=m.id AND fr.hidden=0 AND ft.hidden=0)) AS post_count FROM forum_replies t ${memberJoin} WHERE t.topic_id=? AND t.id>? ${admin?'':'AND t.hidden=0'} ORDER BY t.id LIMIT 21`).bind(topic.id,after).all()).results;
    const visible=rows.slice(0,20);
    const follow=followState(db,me,topic.id,false);
    if(session&&!topic.hidden&&(!q.has('after')||visible.length)){
      const through=visible.filter(r=>!r.hidden).at(-1)?.id||0;
      await markTopicRead(db,session.id,topic.id,through,follow.following?me?.id:null);
    }

    const reaction=postReactions(db,me,topic,visible);
    topic.solution_id=topic.hidden?null:visibleSolution(db,topic.id);
    const replyAuthor=session ? {
      author:session.display_name||me?.author||session.username,
      avatar_url:session.avatar_url||me?.avatar_url||''
    } : null;
    // Use the indexed forum order and the list's unread predicate. Loading
    // more replies should neither rescan the board nor mark a target read.
    const nextUnreadTopicId=view==='topic'&&session&&!q.has('after')
      ? db.prepare(`SELECT t.id FROM forum_topics t
          WHERE t.category_id=? AND t.hidden=0 AND t.id<>? AND ${topicUnreadSql}
          ORDER BY t.pinned DESC,t.updated_at DESC,t.id DESC LIMIT 1`)
        .bind(topic.category_id,topic.id,session.id,me?.id||'').first('id')
      : null;
    return reply({...common,isStaff:staff,replyAuthor,topic:{...reaction(topic,'topic'),...follow,can_edit:canEdit(topic,me,admin,staff,linked)},
      replies:visible.map(r=>({...reaction(r,'reply'),can_edit:canEdit(r,me,admin,staff,linked,topic)})),
      nextUnreadTopicId,hasMore:rows.length>20,categories:await categories(db)});
  }
  if(view==='admin'){
    requireAdmin(admin);
    const members=adminMembers(db,q,offset,memberSelect,counts);
    const stats=await db.prepare(`SELECT (SELECT COUNT(*) FROM forum_topics WHERE hidden=0) AS topics,
      (SELECT COUNT(*) FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id WHERE r.hidden=0 AND t.hidden=0) AS replies,
      (SELECT COUNT(*) FROM forum_members) AS members,${moderatorCount} AS moderators`).first();
    return reply({...common,stats,categories:await categories(db),members:members.slice(0,20),hasMore:members.length>20,page:current});
  }
  if(view==='followed'){
    if(!session)throw new IssueError('Sign in to view followed topics.',401);
    const joins='LEFT JOIN forum_follows f ON f.topic_id=t.id AND f.member_id=? LEFT JOIN forum_category_follows cf ON cf.category_id=t.category_id AND cf.member_id=?';
    const where='WHERE (f.member_id IS NOT NULL OR cf.member_id IS NOT NULL) AND t.hidden=0';
    const values=[me?.id||'',me?.id||''];
    const pagination=await topicPages(db,`FROM forum_topics t ${joins} ${where}`,values,current);
    const rows=(await db.prepare(`${topicSelect} ${joins} ${where} ORDER BY t.updated_at DESC,t.id DESC LIMIT 25 OFFSET ?`).bind(...values,(pagination.page-1)*25).all()).results;
    const unread=rows.length?(await db.prepare(`SELECT t.id,${unreadSql} AS unread_count,(SELECT MIN(ur.id) FROM forum_replies ur WHERE ur.topic_id=t.id AND ur.hidden=0 AND ur.id>f.last_read_reply AND ur.member_id!=f.member_id) AS first_unread FROM forum_follows f JOIN forum_topics t ON t.id=f.topic_id WHERE f.member_id=? AND t.id IN (${rows.map(()=>'?').join(',')})`).bind(me?.id||'',...rows.map(t=>t.id)).all()).results:[];
    addDeckFormats(db,rows);
    return reply({...common,followingView:true,categories:await categories(db),topics:rows.map(({body,...t})=>({...t,...unread.find(r=>r.id===t.id)})),...pagination});
  }
  if(view!=='list')throw new IssueError('Not found.',404);
  const lastLogin=await previousLogin(db,session);
  const {where,values,countJoin,pageJoin,sortKey,orderBy,advanced,post}=listQuery(q,session,me,admin,lastLogin);
  const pagination=await topicPages(db,`FROM forum_topics t ${countJoin} ${where}`,values,current);
  const viewer=session?[session.id,me?.id||'']:[];
  // Rank lightweight IDs first so deep pages only load author statistics
  // and read positions for the selected topics.
  const rows=(await db.prepare(`WITH topic_page AS (
    SELECT t.id,${sortKey} AS sort_key FROM forum_topics t ${pageJoin}
    ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?
  )
  SELECT ${session?topicUnreadSql:'0'} AS unread,${post?'NULLIF('+post.sql+',0) AS matched_reply_id,':''}${topicFieldsFrom}
  JOIN topic_page ON topic_page.id=t.id ORDER BY ${orderBy}`)
    .bind(...values,pagination.pageSize,(pagination.page-1)*pagination.pageSize,...viewer,...(post?.values||[])).all()).results;
  const categoryId=q.get('category')?id(q.get('category')):null;
  const categoryFollow=categoryId?followState(db,me,categoryId,true):null;
  const forums=categoryId?await categoryOverview(db,session,me,categoryId):await categories(db);
  // Bodies are not needed on list pages.
  const topics=rows.map(({body,...t})=>advanced?{...t,updated_at:t.latest_posted_at}:t);
  addDeckFormats(db,topics);
  return reply({...common,categoryFollow,lastLogin,categories:forums,topics,...pagination});
});
export const onRequestPost = context => forumHandle(context,true,async({db,session,admin,reply})=>{
  const data=await forumInput(context.request);
  if(data.action==='news'){requireAdmin(admin);data.categoryId=ANNOUNCEMENTS_ID;}
  const action=data.action==='news'?'topic':data.action;
  if(!admin){
    await limitForumWrites(db,session.id,'writes',120,60);
    if(action==='topicEdit'||action==='replyEdit')await limitForumWrites(db,session.id,'edits',20,600);
  }
  if(action==='profileVisit'||action==='profileVisitors'){
    updateProfileVisits(db,await selfMember(db,session),data);
    return reply({ok:true});
  }
  if(action==='memberPermissions'||action==='memberModerate'){
    requireAdmin(admin);
    updateForumMember(db,session,data);
    return reply({ok:true});
  }
  if(action==='issueStatus'){
    if(!admin&&!forumPermissions(session,await selfMember(db,session)).includes('issues'))
      throw new IssueError('Issue management permission required.',403);
    return reply(setIssueStatus(db,id(data.topicId),data.status,admin));
  }
  if(action==='topicModerate'&&!admin){
    if(!forumPermissions(session,await selfMember(db,session)).includes('topics'))
      throw new IssueError('Topic management permission required.',403);
    if(Object.keys(data).some(key=>!['action','id','pinned','locked'].includes(key)))
      throw new IssueError('Only administrators can change other topic settings.',403);
    if(typeof data.pinned!=='boolean'||typeof data.locked!=='boolean')throw new IssueError('Invalid topic settings.');
    const topicId=id(data.id);
    const topic=db.prepare('SELECT category_id,hidden FROM forum_topics WHERE id=?').bind(topicId).first();
    if(!canPinLock(topic,deckLink(db,topicId)))throw new IssueError('Discussion unavailable.',404);
    db.prepare('UPDATE forum_topics SET pinned=?,locked=? WHERE id=?').bind(+data.pinned,+data.locked,topicId).run();
    return reply({ok:true});
  }
  if(action==='issueReopen'){
    const topicId=id(data.topicId);
    const member=await ensureMember(db,session,context.env);
    await mayPost(db,member,false);
    return reply(reopenIssue(db,topicId,member.id));
  }
  if(action==='report'){
    const member=await ensureMember(db,session,context.env);
    await limitForumWrites(db,session.id,'reports',20,3600);
    await reportPost(db,member,id(data.id),data);
    return reply({ok:true});
  }
  if(action==='reportRead'){
    if(!forumPermissions(session,await selfMember(db,session)).includes('reports'))throw new IssueError('Staff access required.',403);
    await readReport(db,session.id,id(data.id));
    return reply({ok:true});
  }
  if(['messageSend','messagesRead','messageOptions','messageBulk','messageFolder','messageAvailability'].includes(action)){
    const member=await ensureMember(db,session,context.env,data.profileId);
    if(member.banned)throw new IssueError('Messaging is disabled for this account.',403);
    if((['messageBulk','messageFolder','messageAvailability'].includes(action)||data.expectedMemberId!==undefined)&&data.expectedMemberId!==member.id)throw new IssueError('Account changed. Reload your messages.',409);
    if(action==='messageAvailability')return reply(messageAvailability(db,member,data));
    if(action==='messageSend'){await limitForumWrites(db,session.id,'messages',20,60);return reply(await sendMessage(db,member,data),201);}
    if(action==='messageBulk')messageBulk(db,member,data);
    else if(action==='messageFolder'){
      const created=messageFolder(db,member,data);
      if(created)return reply(created,201);
    }
    else if(action==='messageOptions')await messageOptions(db,member,data);
    else await markMessagesRead(db,member,String(data.member||''),id(data.through));
    return reply({ok:true});
  }
  if(action==='notificationPreferences'||action==='notificationEmail'){
    const member=await ensureMember(db,session,context.env);
    if(data.expectedMemberId!=null && data.expectedMemberId!==member.id)
      throw new IssueError('Account changed. Reload notification settings.',409);
    if(member.banned && !(action==='notificationPreferences' && data.stopEmail===true))
      throw new IssueError('Notifications are disabled for this account.',403);
    // Resolve overdue digests under the previous delivery preferences. An
    // opt-in or new address should not receive a backlog from earlier periods.
    deliverDigests(db,member);
    if(action==='notificationEmail'){
      const result=await verifyNotificationEmail(context.env,member.id,data);
      return reply(result.sent?result:notificationSettings(context.env,member,session.id));
    }
    return reply(notificationSettings(context.env,member,session.id,member.banned?{stopEmail:true}:data));
  }
  if(action==='notificationsRead'){
    const all=data.all===true;
    if(!all&&(!Array.isArray(data.ids)||!data.ids.length||data.ids.length>100))throw new IssueError('Choose up to 100 notifications to mark as read.');
    const ids=all?[]:[...new Set(data.ids.map(value=>id(value)))];
    const member=await selfMember(db,session);
    const writes=[];
    if(member){
      deliverDigests(db,member);
      const now=new Date().toISOString(),chunks=all?[[]]:[ids.slice(0,90),ids.slice(90)].filter(chunk=>chunk.length);
      // D1 permits 100 bound parameters per statement, including timestamp/owner.
      for(const chunk of chunks)writes.push(db.prepare(`UPDATE forum_notifications SET read_at=? WHERE recipient_id=? AND read_at IS NULL ${all?'':`AND id IN (${chunk.map(()=>'?').join(',')})`}`).bind(now,member.id,...chunk));
    }
    const canReview=forumPermissions(session,member).includes('reports');
    if(all&&canReview){
      writes.push(db.prepare('INSERT OR IGNORE INTO forum_report_reads(report_id,user_id) SELECT id,? FROM forum_reports').bind(session.id));
    }
    if(writes.length)await db.batch(writes);
    return reply({unreadCount:(await unreadNotifications(db,member))+(canReview?await unreadReports(db,session.id):0)});
  }

  if(action==='markForumRead'){
    await markForumRead(db,session.id,id(data.id));
    return reply({ok:true});
  }
  if(['follow','categoryFollow','followPreferences'].includes(action)){
    const member=await ensureMember(db,session,context.env,data.profileId);
    if(member.banned&&!admin)throw new IssueError('Posting is disabled for this account.',403);
    if(action==='followPreferences')return reply(followPreferences(db,member,data));
    return reply(updateFollow(db,member,id(data.id),action==='categoryFollow',data));
  }
  if(['like','react','memberFollow','solution'].includes(action)){
    const member=await ensureMember(db,session,context.env,data.profileId);
    if(member.banned&&!admin)throw new IssueError('Posting is disabled for this account.',403);
    if(action==='memberFollow')return reply(setMemberFollow(db,member,data));
    if(action==='solution'){
      await mayPost(db,member,admin);
      return reply(setSolution(db,member,data));
    }
    return reply(setReaction(db,member,data,memberLikes));
  }
  if(action==='topicEdit'||action==='replyEdit'){
    const targetId=id(data.id),isTopic=action==='topicEdit';
    const target=await db.prepare(isTopic?'SELECT * FROM forum_topics WHERE id=?':'SELECT * FROM forum_replies WHERE id=?').bind(targetId).first();
    if(!target)throw new IssueError(isTopic?'Discussion not found.':'Reply not found.',404);
    const member=await selfMember(db,session);
    if(data.hideEdit!==undefined&&typeof data.hideEdit!=='boolean')throw new IssueError('Invalid edit note setting.');
    const staff=forumPermissions(session,member).includes('edit');
    if(data.hideEdit&&!staff)throw new IssueError('Staff access required.',403);
    const parent=isTopic?null:db.prepare('SELECT hidden FROM forum_topics WHERE id=?').bind(target.topic_id).first();
    if(!isTopic&&(!parent||(!admin&&parent.hidden)))throw new IssueError('Discussion not found.',404);
    const linked=deckLink(db,isTopic?targetId:target.topic_id);
    if(!canEdit(target,member,admin,staff,linked,parent))
      throw new IssueError(isTopic&&linked?'Edit this deck in the deck builder.':'You do not have permission to edit this post.',403);
    const {body,recipients,quoted}=await preparePost(db,textField(data.body,'Message',2,10000));
    const previous=new Set((await preparePost(db,target.body,false)).recipients);
    const added=recipients.filter(recipient=>!previous.has(recipient));
    const editedAt=new Date().toISOString();
    const editHidden=data.hideEdit===true||(isTopic&&target.category_id===ANNOUNCEMENTS_ID);
    const actor=member||await ensureMember(db,session,context.env,data.profileId);
    const editorId=editHidden?null:actor.id;
    const statements=[],result={ok:true,body,edited_at:editedAt,edit_hidden:+editHidden,
      edited_by:editHidden?null:session.display_name||actor.author};
    // Keep the original publication/activity dates: edits never reorder News.
    if(isTopic){
      const title=textField(data.title,'Title',linked?1:5,160);
      if(linked){
        const {update,bodyOverride}=discussionEdits(db,targetId,title,body);
        statements.push(update);
        result.title=title;
        result.deck_body_override=bodyOverride;
      }
      const url=data.releaseUrl===undefined?target.github_release_url:releaseUrl(data.releaseUrl);
      if(data.releaseUrl!==undefined&&!admin)requireAdmin(admin);
      if(url&&target.category_id!==ANNOUNCEMENTS_ID)throw new IssueError('GitHub release links are only available for Announcements.');
      const label=categoryForPost(data.newsCategory,target.category_id,admin,target.news_category);
      statements.push(db.prepare('UPDATE forum_topics SET title=?,body=?,github_release_url=?,news_category=?,edited_at=?,edit_hidden=?,editor_id=? WHERE id=?').bind(title,body,url,label,editedAt,+editHidden,editorId,targetId));
    }
    else statements.push(db.prepare('UPDATE forum_replies SET body=?,edited_at=?,edit_hidden=?,editor_id=? WHERE id=?').bind(body,editedAt,+editHidden,editorId,targetId));
    const kind=isTopic?'topic':'reply';
    statements.push(syncMentionVisibility(db,kind,targetId,recipients,quoted));
    if(added.length){
      statements.push(mentionInsert(db,{kind,postId:targetId,actorId:actor.id,recipients:added,quoted,createdAt:new Date().toISOString()}));
    }
    await db.batch(statements);
    return reply(result);
  }
  if(action==='topicDelete'||action==='replyDelete'){
    requireAdmin(admin);
    const targetId=id(data.id),isTopic=action==='topicDelete';
    const target=await db.prepare(isTopic?'SELECT * FROM forum_topics WHERE id=?':'SELECT * FROM forum_replies WHERE id=?').bind(targetId).first();
    if(!target)throw new IssueError(isTopic?'Discussion not found.':'Reply not found.',404);
    if(isTopic){
      await db.batch([db.prepare('DELETE FROM forum_notifications WHERE topic_id=?').bind(targetId),db.prepare("DELETE FROM forum_follows WHERE topic_id=?").bind(targetId),db.prepare("DELETE FROM forum_likes WHERE (kind='topic' AND post_id=?) OR (kind='reply' AND post_id IN (SELECT id FROM forum_replies WHERE topic_id=?))").bind(targetId,targetId),db.prepare('DELETE FROM forum_replies WHERE topic_id=?').bind(targetId),db.prepare('DELETE FROM forum_topics WHERE id=?').bind(targetId)]);
    }else{
      await db.batch([db.prepare("DELETE FROM forum_notifications WHERE reply_id=?").bind(targetId),db.prepare("DELETE FROM forum_likes WHERE kind='reply' AND post_id=?").bind(targetId),db.prepare('DELETE FROM forum_replies WHERE id=?').bind(targetId),db.prepare('UPDATE forum_topics SET updated_at=MAX(created_at,COALESCE((SELECT MAX(created_at) FROM forum_replies WHERE topic_id=? AND hidden=0),created_at)) WHERE id=?').bind(target.topic_id,target.topic_id)]);
    }
    return reply({ok:true});
  }
  if(['section','category','topicModerate','replyModerate','settings'].includes(action)){
    requireAdmin(admin);
    if(action==='settings'){
      if(typeof data.postingOpen!=='boolean')throw new IssueError('Choose a valid posting setting.');
      await db.prepare('UPDATE forum_settings SET posting_open=? WHERE id=1').bind(+data.postingOpen).run();
    } else if(action==='section'){
      const name=textField(data.name,'Section name',1,60),description=textField(data.description??'','Description',0,240);
      if(!Number.isInteger(data.position)||Math.abs(data.position)>9999)throw new IssueError('Invalid section order.');
      const existing=data.id?id(data.id):null;
      if(existing&&!await db.prepare('SELECT id FROM forum_sections WHERE id=?').bind(existing).first())throw new IssueError('Section not found.',404);
      if(await db.prepare('SELECT id FROM forum_sections WHERE name=? AND id!=?').bind(name,existing||0).first())throw new IssueError('A section with this name already exists.');
      if(existing)await db.prepare('UPDATE forum_sections SET name=?,description=?,position=? WHERE id=?').bind(name,description,data.position,existing).run();
      else{
        const result=await db.prepare('INSERT INTO forum_sections(name,description,position) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM forum_sections)<100').bind(name,description,data.position).run();
        if(!result.meta.changes)throw new IssueError('You can create up to 100 sections.');
      }
    } else if(action==='category'){
      const name=textField(data.name,'Category name',1,60),description=textField(data.description??'','Description',0,240);
      if(!Number.isInteger(data.position)||Math.abs(data.position)>9999||typeof data.archived!=='boolean'||typeof data.readOnly!=='boolean')throw new IssueError('Invalid category settings.');
      const existing=data.id?id(data.id):null;
      const previous=existing?await db.prepare('SELECT id,section_id,parent_id FROM forum_categories WHERE id=?').bind(existing).first():null;
      if(existing&&!previous)throw new IssueError('Forum not found.',404);
      const sectionId=data.sectionId===undefined?(previous?.section_id||1):id(data.sectionId);
      if(previous?.parent_id && sectionId!==previous.section_id)throw new IssueError('A subforum belongs to the section of its parent forum.');
      if(!await db.prepare('SELECT id FROM forum_sections WHERE id=?').bind(sectionId).first())throw new IssueError('Choose an existing section.');
      if(await db.prepare('SELECT id FROM forum_categories WHERE name=? AND id!=?').bind(name,existing||0).first())throw new IssueError('A category with this name already exists.');
      if(existing)await db.batch([
        db.prepare('UPDATE forum_categories SET name=?,description=?,position=?,archived=?,read_only=?,section_id=? WHERE id=?').bind(name,description,data.position,+data.archived,existing===ANNOUNCEMENTS_ID?1:+data.readOnly,sectionId,existing),
        db.prepare('UPDATE forum_categories SET section_id=? WHERE parent_id=?').bind(sectionId,existing),
      ]);
      else {
        const result=await db.prepare('INSERT INTO forum_categories(name,description,position,archived,read_only,section_id) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM forum_categories)<100').bind(name,description,data.position,+data.archived,+data.readOnly,sectionId).run();
        if(!result.meta.changes)throw new IssueError('You can create up to 100 categories.');
      }
    } else if(action==='topicModerate'){
      for(const key of ['pinned','locked','hidden'])if(typeof data[key]!=='boolean')throw new IssueError('Invalid topic settings.');
      const category=id(data.categoryId);if(!await db.prepare('SELECT id FROM forum_categories WHERE id=?').bind(category).first())throw new IssueError('Category not found.');
      const linked=db.prepare('SELECT listed FROM deck_discussions WHERE topic_id=?').bind(id(data.id)).first();
      if(linked&&(!linked.listed||category!==2))throw new IssueError('Only published deck discussions can be moderated, in the Decks forum.');
      const r=await db.prepare(`UPDATE forum_topics SET pinned=?,locked=?,hidden=?,category_id=?,
        github_release_url=CASE WHEN ?=4 THEN github_release_url ELSE '' END,
        news_category=CASE WHEN ?=4 THEN COALESCE(news_category,'site-updates') END WHERE id=?`)
        .bind(+data.pinned,+data.locked,+data.hidden,category,category,category,id(data.id)).run();
      if(!r.meta.changes)throw new IssueError('Discussion not found.',404);
    } else if(action==='replyModerate'){
      if(typeof data.hidden!=='boolean')throw new IssueError('Invalid visibility.');
      const r=await db.prepare('UPDATE forum_replies SET hidden=? WHERE id=?').bind(+data.hidden,id(data.id)).run();if(!r.meta.changes)throw new IssueError('Reply not found.',404);
    }
    return reply({ok:true});
  }
  if(!['profile','topic','reply'].includes(action))throw new IssueError('Unknown action.');
  // Validate before creating a member or looking up profile data.
  if(action!=='profile'&&data.followTopic!==undefined&&typeof data.followTopic!=='boolean')
    throw new IssueError('Invalid follow setting.');
  const {body,recipients,quoted}=action==='profile'?{body:textField(data.about??'','About me',0,1000)}:
    await preparePost(db,textField(data.body,'Message',2,10000));
  const title=action==='topic'?textField(data.title,'Title',5,160):'';
  const githubUrl=action==='topic'?releaseUrl(data.releaseUrl):'';
  if(githubUrl&&!admin)requireAdmin(admin);
  const member=await ensureMember(db,session,context.env,data.profileId);
  if(member.banned&&!admin)throw new IssueError('Posting is disabled for this account.',403);
  if(action==='profile'){
    await db.prepare('UPDATE forum_members SET about=? WHERE id=?').bind(body,member.id).run();return reply({memberId:member.id});
  }
  await mayPost(db,member,admin);
  const now=new Date().toISOString(),since=new Date(Date.now()-86400000).toISOString();
  function publish(insert,kind,parentId,after) {
    return db.transaction(()=>{
      const result=insert.run();
      if(!result.meta.changes)return result;
      const postId=result.meta.last_row_id;
      const automatic=automaticFollows(db,member);
      if(data.followTopic ?? (kind==='topic'?automatic.autoTopic:automatic.autoReply)){
        const {frequency,publicly}=followPreferences(db,member);
        // Posting in a followed topic must preserve its own frequency and visibility.
        db.prepare(`INSERT OR IGNORE INTO forum_follows(topic_id,member_id,frequency,publicly,followed_at,last_read_reply)
          VALUES(?,?,?,?,?,?)`).bind(parentId||postId,member.id,frequency,+publicly,publicly?now:null,parentId?postId:0).run();
      }
      const sources=memberPostSources();
      const total=db.prepare(`SELECT COUNT(*) AS n FROM (${sources.join(' UNION ALL ')} LIMIT ?)`)
        .bind(member.id,member.id,ranks.at(-1).posts+1).first('n');
      if(ranks.some(rank=>rank.posts===total)){
        db.prepare(`INSERT OR IGNORE INTO forum_notifications(recipient_id,actor_id,kind,post_id,created_at,reason)
          VALUES(?,?,'rank',?,?,'rank')`).bind(member.id,member.id,total,now).run();
      }
      mentionInsert(db,{kind,postId,actorId:member.id,recipients,quoted,createdAt:now})?.run();
      recordFollows(db,kind,postId,member.id,parentId || postId,now);
      after?.run();
      return result;
    });
  }
  if(action==='topic'){
    const category=await validCategory(db,data.categoryId,admin);
    if(githubUrl&&category!==ANNOUNCEMENTS_ID)throw new IssueError('GitHub release links are only available for Announcements.');
    const label=categoryForPost(data.newsCategory,category,admin);
    const insert=db.prepare(`INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at,github_release_url,news_category) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM forum_topics WHERE member_id=? AND created_at>?)<10 AND EXISTS(SELECT 1 FROM forum_members WHERE id=? AND (banned=0 OR ?=1)) AND EXISTS(SELECT 1 FROM forum_settings WHERE posting_open=1 OR ?=1) AND EXISTS(SELECT 1 FROM forum_categories WHERE id=? AND archived=0 AND ((read_only=0 AND id!=4) OR ?=1))`).bind(member.id,category,title,body,now,now,githubUrl,label,member.id,since,member.id,+admin,+admin,category,+admin);
    const result=publish(insert,'topic');
    if(!result.meta.changes)throw new IssueError('Unable to post: the forum settings changed or you reached the limit of 10 topics per day.',429);
    return reply({id:result.meta.last_row_id},201);
  }
  const topicId=id(data.id),topic=await db.prepare('SELECT * FROM forum_topics WHERE id=?').bind(topicId).first();
  if(!topic||topic.hidden)throw new IssueError('Discussion not found.',404);
  if(topic.locked&&!admin)throw new IssueError('This discussion is locked.',409);
  const insert=db.prepare(`INSERT INTO forum_replies(topic_id,member_id,body,created_at) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM forum_replies WHERE member_id=? AND created_at>?)<50 AND EXISTS(SELECT 1 FROM forum_topics WHERE id=? AND hidden=0 AND (locked=0 OR ?=1)) AND EXISTS(SELECT 1 FROM forum_members WHERE id=? AND (banned=0 OR ?=1)) AND EXISTS(SELECT 1 FROM forum_settings WHERE posting_open=1 OR ?=1)`).bind(topicId,member.id,body,now,member.id,since,topicId,+admin,member.id,+admin,+admin);
  const result=publish(insert,'reply',topicId,db.prepare('UPDATE forum_topics SET updated_at=(SELECT MAX(created_at) FROM forum_replies WHERE topic_id=? AND hidden=0) WHERE id=? AND updated_at<(SELECT MAX(created_at) FROM forum_replies WHERE topic_id=? AND hidden=0)').bind(topicId,topicId,topicId));
  if(!result.meta.changes)throw new IssueError('Unable to reply: the discussion settings changed or you reached the limit of 50 replies per day.',429);
  return reply({id:result.meta.last_row_id},201);
});


import { IssueError, id, memberSelect } from './forum.js';
import { ANNOUNCEMENTS_ID } from './forum-news.js';

const choices = ['like','thanks','haha','agree','celebrate'];

const publicReactions = `FROM forum_likes l JOIN forum_members m ON m.id=l.member_id AND m.banned=0`;
const newest = 'l.created_at DESC,l.rowid DESC';

function reactionTarget(db,kind,post) {
  if (!['topic','reply'].includes(kind)) throw new IssueError('Invalid post type.');
  const target = db.prepare(kind==='topic'
    ? 'SELECT member_id,id AS topic_id FROM forum_topics WHERE id=? AND hidden=0'
    : 'SELECT r.member_id,r.topic_id FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id WHERE r.id=? AND r.hidden=0 AND t.hidden=0')
    .bind(post).first();
  if (!target) throw new IssueError('Post not found.',404);
  return target;
}

// Count every public reaction, but look up only the newest three names per post.
// The topic and the visible replies share one query.
const badgeCounts=choices.map(key=>`COUNT(*) FILTER (WHERE reaction='${key}') AS n_${key}`).join(',');
function reactionSummaries(db,viewer,condition,values) {
  return db.prepare(`WITH ranked AS (
      SELECT l.kind,l.post_id,l.member_id,l.reaction,m.author,m.user_id,
        ROW_NUMBER() OVER (PARTITION BY l.kind,l.post_id ORDER BY ${newest}) AS position
      ${publicReactions} WHERE ${condition}
    )
    SELECT kind,post_id,COUNT(*) AS like_count,${badgeCounts},
      MAX(CASE WHEN member_id=? THEN reaction END) AS reaction,
      json_group_array(json_object('member_id',member_id,'author',COALESCE(NULLIF(p.display_name,''),author))
        ORDER BY position) FILTER (WHERE position<=3) AS reactors
    FROM ranked r LEFT JOIN account_preferences p ON position<=3 AND p.user_id=r.user_id
    GROUP BY kind,post_id`).bind(...values,viewer?.id || '').all().results;
}

function summary(row) {
  const reactions=choices.filter(key=>row?.['n_'+key]>0);
  return {reaction:row?.reaction ?? null, reactions,
    reaction_counts:Object.fromEntries(reactions.map(key=>[key,row['n_'+key]])),
    reactors:row ? JSON.parse(row.reactors) : [],liked:!!row?.reaction,like_count:row?.like_count || 0};
}

export function postReactions(db, viewer, topic, replies) {
  const ids=replies.filter(reply=>!reply.hidden).map(reply=>reply.id);
  const rows=topic.hidden ? [] : reactionSummaries(db,viewer,
    `(l.kind='topic' AND l.post_id=?) OR (l.kind='reply' AND l.post_id IN (${ids.map(()=>'?').join(',') || 'NULL'}))`,
    [topic.id,...ids]);
  return (post,kind) => ({...post,...summary(rows.find(r=>r.kind===kind && r.post_id===post.id))});
}

export function reactionPage(db,kind,post,filter,current) {
  reactionTarget(db,kind,post);
  if (filter && filter!=='all' && !choices.includes(filter)) throw new IssueError('Choose a valid reaction.');
  const counts=Object.fromEntries(choices.map(key=>[key,0]));
  const scope='WHERE l.kind=? AND l.post_id=?';
  const groups=db.prepare(`SELECT l.reaction,COUNT(*) AS n ${publicReactions} ${scope} GROUP BY l.reaction`)
    .bind(kind,post).all().results;
  let total=0;
  for (const {reaction,n} of groups) { counts[reaction]=n; total+=n; }
  const selected=filter && filter!=='all';
  const pages=Math.max(1,Math.ceil((selected?counts[filter]:total)/20)),page=Math.min(current,pages);
  const rows=db.prepare(`SELECT ${memberSelect},l.reaction,l.created_at ${publicReactions}
    LEFT JOIN account_preferences p ON p.user_id=m.user_id LEFT JOIN account_avatars a ON a.user_id=m.user_id
    ${scope} ${selected?'AND l.reaction=?':''} ORDER BY ${newest} LIMIT 20 OFFSET ?`)
    .bind(kind,post,...(selected?[filter]:[]),(page-1)*20).all().results;
  return {counts,total,page,pages,people:rows.map(({member_id,author,avatar_url,reaction,created_at})=>
    ({member_id,author,avatar:avatar_url,reaction,created_at}))};
}

export function setReaction(db, member, data, memberLikes) {
  const {kind} = data, post = id(data.id);
  if (data.action==='like' && typeof data.liked!=='boolean') throw new IssueError('Invalid like.');
  const choice = data.action==='like' ? (data.liked ? 'like' : null) : data.reaction;
  if (choice!==null && !choices.includes(choice)) throw new IssueError('Choose a valid reaction.');
  return db.transaction(()=>{
    const target=reactionTarget(db,kind,post);
    if (target.member_id===member.id) throw new IssueError('You cannot react to your own post.',403);
    const replyId = kind==='reply' ? post : null;
    if (choice===null) {
      db.prepare('DELETE FROM forum_likes WHERE kind=? AND post_id=? AND member_id=?').bind(kind,post,member.id).run();
      db.prepare(`UPDATE forum_notifications SET active=0
        WHERE kind='reaction' AND actor_id=? AND topic_id=? AND reply_id IS ?`)
        .bind(member.id,target.topic_id,replyId).run();
    } else {
      const now=new Date().toISOString();
      const added=db.prepare('INSERT OR IGNORE INTO forum_likes(kind,post_id,member_id,reaction,created_at) VALUES(?,?,?,?,?)')
        .bind(kind,post,member.id,choice,now).run();
      // A voter can change or withdraw a reaction without producing repeated alerts.
      if(added.meta.changes){
        db.prepare(`INSERT INTO forum_notifications(recipient_id,actor_id,kind,post_id,topic_id,reply_id,created_at,reason)
          VALUES(?,?,'reaction',?,?,?,?,'reaction') ON CONFLICT DO UPDATE SET active=1`)
          .bind(target.member_id,member.id,post,target.topic_id,replyId,now).run();
      }else{
        db.prepare('UPDATE forum_likes SET reaction=?,created_at=? WHERE kind=? AND post_id=? AND member_id=? AND reaction!=?')
          .bind(choice,now,kind,post,member.id,choice).run();
      }
    }
    const [row]=reactionSummaries(db,member,'l.kind=? AND l.post_id=?',[kind,post]);
    const stats = db.prepare(`SELECT ${memberLikes} FROM forum_members m WHERE m.id=?`).bind(target.member_id).first();
    return {...summary(row),likes_received:stats.likes_received};
  });
}

export function memberFollowers(db, profile, viewer) {
  const counts = db.prepare(`SELECT COUNT(*) AS follower_count, COUNT(*) FILTER(WHERE f.publicly=0) AS anonymous_count
    FROM forum_member_follows f JOIN forum_members m ON m.id=f.follower_id
    WHERE f.profile_id=? AND m.banned=0`).bind(profile).first();
  const mine = viewer && db.prepare('SELECT publicly FROM forum_member_follows WHERE profile_id=? AND follower_id=?')
    .bind(profile,viewer.id).first();
  const public_followers = counts.follower_count===counts.anonymous_count ? [] : db.prepare(`SELECT ${memberSelect}
    FROM forum_member_follows f JOIN forum_members m ON m.id=f.follower_id
    LEFT JOIN account_preferences p ON p.user_id=m.user_id LEFT JOIN account_avatars a ON a.user_id=m.user_id
    WHERE f.profile_id=? AND f.publicly=1 AND m.banned=0 ORDER BY f.rowid DESC LIMIT 6`).bind(profile).all().results;
  return {...counts, public_followers, following:!!mine, following_publicly:!!mine?.publicly};
}

export function setMemberFollow(db, member, {id:profile,following,publicly}) {
  if (typeof profile!=='string' || typeof following!=='boolean' || typeof publicly!=='boolean')
    throw new IssueError('Choose a member and follow visibility.');
  if (member.id===profile) throw new IssueError('You cannot follow yourself.',403);
  if (!following) {
    db.prepare('DELETE FROM forum_member_follows WHERE profile_id=? AND follower_id=?').bind(profile,member.id).run();
  } else {
    if (!db.prepare('SELECT 1 FROM forum_members WHERE id=? AND banned=0').bind(profile).first())
      throw new IssueError('Member unavailable.',404);
    db.prepare(`INSERT INTO forum_member_follows(profile_id,follower_id,publicly) VALUES(?,?,?)
      ON CONFLICT(profile_id,follower_id) DO UPDATE SET publicly=excluded.publicly`).bind(profile,member.id,+publicly).run();
  }
  return memberFollowers(db,profile,member);
}

export function visibleSolution(db, topicId) {
  return db.prepare(`SELECT s.reply_id FROM forum_solutions s JOIN forum_replies r ON r.id=s.reply_id
    WHERE s.topic_id=? AND r.hidden=0`).bind(topicId).first('reply_id');
}

export function setSolution(db, member, {id:replyId,accepted}) {
  const answer = id(replyId);
  if (typeof accepted!=='boolean') throw new IssueError('Invalid solution.');
  return db.transaction(()=>{
    const row = db.prepare(`SELECT t.id,t.member_id,t.category_id,t.locked,r.member_id AS respondent
      FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id
      WHERE r.id=? AND r.hidden=0 AND t.hidden=0`).bind(answer).first();
    if (!row) throw new IssueError('Reply not found.',404);
    if (row.member_id!==member.id || row.respondent===member.id || row.category_id===ANNOUNCEMENTS_ID)
      throw new IssueError('Only the topic starter can select another member’s reply.',403);
    if (row.locked) throw new IssueError('This discussion is locked.',409);
    if (accepted) {
      db.prepare(`INSERT INTO forum_solutions(topic_id,reply_id) VALUES(?,?)
        ON CONFLICT(topic_id) DO UPDATE SET reply_id=excluded.reply_id`).bind(row.id,answer).run();
    } else {
      db.prepare('DELETE FROM forum_solutions WHERE topic_id=? AND reply_id=?').bind(row.id,answer).run();
    }
    return {solution_id:visibleSolution(db,row.id)};
  });
}

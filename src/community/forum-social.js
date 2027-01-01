import { IssueError, id, memberSelect } from './forum.js';
import { ANNOUNCEMENTS_ID } from './forum-news.js';

const choices = ['like','thanks','haha','agree','celebrate'];

// Return the available badges and the viewer's selection, never the voters' identities.
// Keep liked and like_count for clients with an older copy of the topic renderer.
const reactionFields = `COUNT(*) AS like_count, GROUP_CONCAT(DISTINCT reaction) AS badges,
  MAX(CASE WHEN member_id=? THEN reaction END) AS reaction`;
function summary(row) {
  return {reaction:row?.reaction ?? null, reactions:row?.badges?.split(',') || [],
    liked:!!row?.reaction, like_count:row?.like_count || 0};
}

export function postReactions(db, viewer, topic, replies) {
  const rows = db.prepare(`SELECT kind,post_id,${reactionFields} FROM forum_likes
    WHERE (kind='topic' AND post_id=?) OR (kind='reply' AND post_id IN (${replies.map(()=>'?').join(',') || 'NULL'}))
    GROUP BY kind,post_id`).bind(viewer?.id || '',topic.id,...replies.map(r=>r.id)).all().results;
  return (post,kind) => ({...post,...summary(rows.find(r=>r.kind===kind && r.post_id===post.id))});
}

export function setReaction(db, member, data, memberLikes) {
  const {kind} = data, post = id(data.id);
  if (!['topic','reply'].includes(kind)) throw new IssueError('Invalid post type.');
  if (data.action==='like' && typeof data.liked!=='boolean') throw new IssueError('Invalid like.');
  const choice = data.action==='like' ? (data.liked ? 'like' : null) : data.reaction;
  if (choice!==null && !choices.includes(choice)) throw new IssueError('Choose a valid reaction.');
  return db.transaction(()=>{
    const target = db.prepare(kind==='topic'
      ? 'SELECT member_id FROM forum_topics WHERE id=? AND hidden=0'
      : 'SELECT r.member_id FROM forum_replies r JOIN forum_topics t ON t.id=r.topic_id WHERE r.id=? AND r.hidden=0 AND t.hidden=0')
      .bind(post).first();
    if (!target) throw new IssueError('Post not found.',404);
    if (target.member_id===member.id) throw new IssueError('You cannot react to your own post.',403);
    if (choice===null) {
      db.prepare('DELETE FROM forum_likes WHERE kind=? AND post_id=? AND member_id=?').bind(kind,post,member.id).run();
    } else {
      db.prepare(`INSERT INTO forum_likes(kind,post_id,member_id,reaction) VALUES(?,?,?,?)
        ON CONFLICT(kind,post_id,member_id) DO UPDATE SET reaction=excluded.reaction`)
        .bind(kind,post,member.id,choice).run();
    }
    const row = db.prepare(`SELECT ${reactionFields} FROM forum_likes WHERE kind=? AND post_id=?`).bind(member.id,kind,post).first();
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

import { forumHandle, selfMember, limitForumWrites, IssueError } from './forum.js';
import { MESSAGE_IMAGE_LIMIT, messageImageCount } from './forum-messages.js';
import { readForumJpeg } from './forum-images.js';
import { API_SECURITY_HEADERS } from './security.js';

const prefix = '/api/forum/message-images';
const key = id => 'message-images/' + id;

async function image(db, bucket, owner, id) {
  // Use the same per-reader deletion cutoff as the message thread. Neither a
  // staff role nor a reference in a public post grants access to private media.
  const row = db.prepare(`SELECT i.size FROM forum_message_images i
    JOIN forum_messages m ON m.id=i.message_id
    LEFT JOIN forum_message_options o ON o.member_id=?
      AND o.peer_id=CASE WHEN m.sender_id=? THEN m.recipient_id ELSE m.sender_id END
    WHERE i.id=? AND i.ready=1 AND (m.sender_id=? OR m.recipient_id=?)
      AND m.id>COALESCE(o.deleted_through,0)`).bind(owner,owner,id,owner,owner).first();
  const object = row && await bucket?.get(key(id));
  if (!object) throw new IssueError('Image not found.',404);
  return new Response(object.body,{headers:{
    ...API_SECURITY_HEADERS, 'Content-Type':'image/jpeg', 'Content-Length':String(row.size),
    'Cache-Control':'private, no-store', 'Content-Security-Policy':"default-src 'none'; sandbox"
  }});
}

// Uploads are staged only at send time. Reclaim abandoned sends in small
// batches. Expired drafts cannot be bound to a message while deletion runs.
async function expireDrafts(db, bucket) {
  const cutoff = new Date(Date.now()-86400000).toISOString();
  const old = db.prepare(`SELECT id FROM forum_message_images WHERE message_id IS NULL AND created_at<? LIMIT 12`).bind(cutoff).all().results;
  if(!old.length)return;
  await bucket.delete(old.map(({id})=>key(id)));
  db.batch(old.map(({id})=>db.prepare('DELETE FROM forum_message_images WHERE id=? AND message_id IS NULL').bind(id)));
}

export function messageImageRequest(request, env) {
  const path = new URL(request.url).pathname;
  const upload = request.method==='POST';
  return forumHandle({request,env},upload,async({db,session,reply})=>{
    const member = await selfMember(db,session);
    if(!member || member.banned)throw new IssueError('Sign in with an active account to access messages.',session?403:401);
    if(request.method==='GET' && path.startsWith(prefix+'/')) {
      return image(db,env.UPLOADS,member.id,path.slice(prefix.length+1));
    }
    if(!upload || path!==prefix)throw new IssueError('Not found.',404);
    if(request.headers.get('X-Forum-Member')!==member.id)throw new IssueError('Account changed. Reload your messages.',409);
    const bucket=env.UPLOADS;
    if(!bucket)throw new IssueError('Attachments are temporarily unavailable.',503);
    await limitForumWrites(db,session.id,'message-image',20,600);
    const bytes=await readForumJpeg(request);
    await expireDrafts(db,bucket);
    const id=crypto.randomUUID();
    const result=db.prepare(`INSERT INTO forum_message_images(id,owner_id,size,created_at)
      SELECT ?,?,?,? WHERE (${messageImageCount})<?`)
      .bind(id,member.id,bytes.length,new Date().toISOString(),member.id,MESSAGE_IMAGE_LIMIT).run();
    if(!result.meta.changes)throw new IssueError('Your image upload limit has been reached.',409);
    try {
      await bucket.put(key(id),bytes,{httpMetadata:{contentType:'image/jpeg'}});
    } catch {
      db.prepare('DELETE FROM forum_message_images WHERE id=?').bind(id).run();
      throw new IssueError('The image could not be saved. Try again.',503);
    }
    db.prepare('UPDATE forum_message_images SET ready=1 WHERE id=?').bind(id).run();
    return reply({id},201);
  });
}
